"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { parseMoney } from "@/lib/br";
import { cents, depositCents, depositRefundable, money, parseDiscount, parseParts, reais, sessionTotals } from "@/lib/cash";
import { ProviderError } from "@/lib/payments/providers";
import { cancelPixCharge, refundPixCharge } from "@/lib/payments/pix-charge";
import { grantPackage, lockCash, nextReceiptNumber, providerAuth, startPixCharge, syncPixCharge } from "@/lib/payments/settle";
import { notifyClient } from "@/lib/whatsapp/notify";
import { keepValues, type FormState } from "@/lib/validation";
import { createQuickClient } from "@/lib/clients-server";

async function cashier() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "cash:operate")) throw new Error("Sem permissão para o caixa.");
  return me;
}

export async function openSession(clinicId: string, userId: string) {
  return db.cashSession.findFirst({ where: { clinicId, userId, closedAt: null }, orderBy: { openedAt: "desc" } });
}

async function totalsOf(sessionId: string, opening: number) {
  const [payments, movements] = await Promise.all([
    db.payment.findMany({ where: { cashSessionId: sessionId }, select: { canceledAt: true, parts: { select: { method: true, amount: true } } } }),
    db.cashMovement.findMany({ where: { cashSessionId: sessionId }, select: { kind: true, amount: true } }),
  ]);
  return sessionTotals(
    opening,
    payments.map((p) => ({ canceled: !!p.canceledAt, parts: p.parts.map((x) => ({ method: x.method, amount: cents(x.amount) })) })),
    movements.map((m) => ({ kind: m.kind, amount: cents(m.amount) })),
  );
}

export async function openCash(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await cashier();
  const raw = String(formData.get("openingAmount") ?? "").trim() || "0";
  const value = parseMoney(raw);
  if (value === null) return { errors: { openingAmount: ["Informe o valor do troco inicial (pode ser 0)."] }, values: { openingAmount: raw } };
  if (await openSession(me.clinic.id, me.user.id)) redirect("/caixa");
  const s = await db.cashSession.create({ data: { clinicId: me.clinic.id, userId: me.user.id, openingAmount: value }, select: { id: true } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "open", entity: "CashSession", entityId: s.id, metadata: { openingAmount: value } });
  revalidatePath("/caixa");
  redirect("/caixa");
}

export async function addMovement(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await cashier();
  const values = keepValues(formData);
  const session = await openSession(me.clinic.id, me.user.id);
  if (!session) return { message: "Abra o caixa primeiro.", values };
  const kind = values.kind === "DEPOSIT" ? "DEPOSIT" : "WITHDRAWAL";
  const value = parseMoney(values.amount ?? "");
  const errors: Record<string, string[]> = {};
  if (value === null || value <= 0) errors.amount = ["Informe o valor."];
  if ((values.reason ?? "").trim().length < 3) errors.reason = ["Informe o motivo."];
  if (Object.keys(errors).length) return { errors, values };
  if (kind === "WITHDRAWAL") {
    const t = await totalsOf(session.id, cents(session.openingAmount));
    if (cents(value!) > t.expectedCash) return { errors: { amount: [`Só há ${money(t.expectedCash)} em dinheiro no caixa.`] }, values };
  }
  await db.cashMovement.create({ data: { cashSessionId: session.id, kind, amount: value!, reason: values.reason.trim().slice(0, 120), userId: me.user.id } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: kind === "DEPOSIT" ? "deposit" : "withdrawal", entity: "CashSession", entityId: session.id, metadata: { amount: value } });
  revalidatePath("/caixa");
  return { ok: true, message: `${kind === "DEPOSIT" ? "Suprimento" : "Sangria"} de ${money(cents(value!))} registrado.` };
}

export async function closeCash(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await cashier();
  const values = keepValues(formData);
  const session = await openSession(me.clinic.id, me.user.id);
  if (!session) redirect("/caixa");
  const counted = parseMoney(values.countedCash ?? "");
  if (counted === null) return { errors: { countedCash: ["Conte o dinheiro da gaveta e informe o valor."] }, values };
  const t = await totalsOf(session.id, cents(session.openingAmount));
  const diff = cents(counted) - t.expectedCash;
  if (diff !== 0 && (values.closingNotes ?? "").trim().length < 3) {
    return { errors: { closingNotes: [`Há ${diff > 0 ? "sobra" : "falta"} de ${money(Math.abs(diff))}. Explique antes de fechar.`] }, values };
  }
  await db.cashSession.update({
    where: { id: session.id },
    data: { closedAt: new Date(), closedById: me.user.id, expectedCash: reais(t.expectedCash), countedCash: counted, closingNotes: values.closingNotes?.trim().slice(0, 300) || null },
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "close", entity: "CashSession", entityId: session.id, metadata: { expected: reais(t.expectedCash), counted, total: reais(t.total) } });
  revalidatePath("/caixa");
  redirect(`/caixa?fechado=${session.id}`);
}

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

/** Pagamentos que valem (não cancelados nem devolvidos) de um agendamento. */
async function activePayments(appointmentId: string) {
  return db.payment.findMany({ where: { appointmentId, canceledAt: null, refundedAt: null }, select: { kind: true, total: true } });
}

/**
 * Recebe pelo atendimento (valor cheio, saldo depois do sinal, ou o próprio sinal), um pacote ou avulso,
 * com uma ou mais formas de pagamento; ou gera uma cobrança Pix no provedor, com baixa automática.
 */
export async function receive(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await cashier();
  const values = keepValues(formData);
  const session = await openSession(me.clinic.id, me.user.id);
  if (!session) return { message: "Abra o caixa antes de receber.", values };
  const settings = await db.paymentSettings.findUnique({
    where: { clinicId: me.clinic.id },
    select: { acceptedMethods: true, maxInstallments: true, depositMode: true, depositValue: true },
  });
  const kind = values.kind === "DEPOSIT" ? "DEPOSIT" : "SALE";

  let clientId = values.clientId;
  let description = (values.description ?? "").trim();
  let gross: number;
  let appointmentId: string | null = null;
  let packageId: string | null = null;
  if (values.appointmentId) {
    const a = await db.appointment.findFirst({
      where: { id: values.appointmentId, clinicId: me.clinic.id },
      select: { id: true, clientId: true, price: true, status: true, startsAt: true, clientPackageId: true, service: { select: { name: true } }, professional: { select: { name: true } } },
    });
    if (!a) return { message: "Agendamento não encontrado.", values };
    if (a.status === "CANCELED") return { message: "Agendamento cancelado não pode ser recebido.", values };
    if (a.clientPackageId) return { message: "Este atendimento é uma sessão de pacote, já pago na compra do pacote.", values };
    appointmentId = a.id;
    clientId = a.clientId;
    const paidDeposit = (await activePayments(a.id)).filter((p) => p.kind === "DEPOSIT").reduce((s, p) => s + cents(p.total), 0);
    if (kind === "DEPOSIT") {
      if (paidDeposit > 0) return { message: "O sinal deste agendamento já foi pago.", values };
      gross = depositCents(settings?.depositMode ?? "NONE", settings?.depositValue === null || settings?.depositValue === undefined ? null : Number(settings.depositValue), cents(a.price));
      if (gross <= 0) return { message: "A clínica não cobra sinal (ajuste em Setup > Pagamentos).", values };
      description ||= `Sinal: ${a.service.name} com ${a.professional.name} em ${when.format(a.startsAt)}`;
    } else {
      gross = cents(a.price) - paidDeposit;
      if (gross <= 0) return { message: "O sinal já cobre o valor deste atendimento.", values };
      description ||= `${a.service.name} com ${a.professional.name}${paidDeposit ? ` (já descontado o sinal de ${money(paidDeposit)})` : ""}`;
    }
  } else if (values.packageId) {
    const pkg = await db.package.findFirst({ where: { id: values.packageId, clinicId: me.clinic.id, active: true }, select: { id: true, name: true, price: true } });
    if (!pkg) return { message: "Pacote não encontrado ou inativo.", values };
    packageId = pkg.id;
    gross = cents(pkg.price);
    description ||= `Pacote ${pkg.name}`;
  } else {
    const g = parseMoney(values.gross ?? "");
    if (g === null || g <= 0) return { errors: { gross: ["Informe o valor."] }, values };
    if (description.length < 3) return { errors: { description: ["Descreva o que está sendo pago."] }, values };
    gross = cents(g);
  }
  const client = await db.client.findFirst({ where: { id: clientId, clinicId: me.clinic.id }, select: { id: true } });
  if (!client) return { message: "Escolha o cliente.", values };
  const discount = parseDiscount(values.discount ?? "", gross);
  if ("error" in discount) return { errors: { discount: [discount.error] }, values };
  const total = gross - discount.cents;
  if (total <= 0) return { errors: { discount: ["O total ficou zerado."] }, values };

  if (appointmentId && (await db.pixCharge.count({ where: { appointmentId, status: "PENDING", purpose: kind === "DEPOSIT" ? "DEPOSIT" : "RECEIVE" } }))) {
    return { message: "Há uma cobrança Pix esperando pagamento para este agendamento. Cancele a cobrança antes de receber de outro jeito.", values };
  }

  if (values.mode === "pixcharge") {
    let chargeId: string;
    try {
      const charge = await startPixCharge({
        clinicId: me.clinic.id,
        purpose: kind === "DEPOSIT" ? "DEPOSIT" : "RECEIVE",
        clientId: client.id,
        appointmentId,
        packageId,
        cashSessionId: session.id,
        grossCents: gross,
        discountCents: discount.cents,
        description,
        expiresAt: new Date(Date.now() + 30 * 60_000),
        userId: me.user.id,
      });
      chargeId = charge.id;
    } catch (e) {
      if (e instanceof ProviderError) return { message: e.message, values };
      throw e;
    }
    redirect(`/caixa/pix/${chargeId}`);
  }

  const { parts, errors } = parseParts(values, { totalCents: total, accepted: settings?.acceptedMethods ?? [], maxInstallments: settings?.maxInstallments ?? 1 });
  if (!parts) return { message: errors.join(" "), values };

  const payment = await db.$transaction(async (tx) => {
    await lockCash(tx, me.clinic.id);
    if (appointmentId && (await tx.payment.count({ where: { appointmentId, kind, canceledAt: null, refundedAt: null } }))) return null;
    const created = await tx.payment.create({
      data: {
        clinicId: me.clinic.id,
        number: await nextReceiptNumber(tx, me.clinic.id),
        clientId: client.id,
        appointmentId,
        cashSessionId: session.id,
        kind,
        description: description.slice(0, 200),
        gross: reais(gross),
        discount: reais(discount.cents),
        total: reais(total),
        receivedById: me.user.id,
        parts: { create: parts.map((p) => ({ method: p.method, amount: reais(p.amount), installments: p.installments, received: p.received === null ? null : reais(p.received), reference: p.reference })) },
      },
      select: { id: true, number: true },
    });
    if (packageId) await grantPackage(tx, { clinicId: me.clinic.id, clientId: client.id, packageId, paymentId: created.id });
    if (kind === "DEPOSIT" && appointmentId) {
      const a = await tx.appointment.findUnique({ where: { id: appointmentId }, select: { status: true } });
      if (a?.status === "REQUESTED") await tx.appointment.update({ where: { id: appointmentId }, data: { status: "CONFIRMED", events: { create: { kind: "STATUS", status: "CONFIRMED", note: "Sinal pago", userId: me.user.id } } } });
    }
    return created;
  });
  if (!payment) return { message: kind === "DEPOSIT" ? "O sinal deste agendamento já foi pago." : "Este atendimento já foi recebido.", values };
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "receive", entity: "Payment", entityId: payment.id, metadata: { number: payment.number, kind, total: reais(total), methods: parts.map((p) => p.method), packageId } });
  revalidatePath("/caixa");
  redirect(`/caixa/recibo/${payment.id}?novo=1`);
}

/** Consulta a cobrança Pix no provedor (a tela do QR Code chama a cada poucos segundos). */
export async function checkPixCharge(id: string): Promise<{ status: string; paymentId: string | null; error?: string }> {
  const me = await cashier();
  const c = await db.pixCharge.findFirst({ where: { id, clinicId: me.clinic.id }, select: { id: true } });
  if (!c) return { status: "NOT_FOUND", paymentId: null };
  let error: string | undefined;
  try {
    await syncPixCharge(c.id);
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    error = e.message;
  }
  const after = await db.pixCharge.findUniqueOrThrow({ where: { id: c.id }, select: { status: true, paymentId: true } });
  return { status: after.status, paymentId: after.paymentId, error };
}

export async function cancelCharge(formData: FormData) {
  const me = await cashier();
  const id = String(formData.get("id"));
  const c = await db.pixCharge.findFirst({ where: { id, clinicId: me.clinic.id, status: "PENDING" }, select: { id: true, providerId: true, appointmentId: true } });
  if (!c) redirect(`/caixa/pix/${id}`);
  // Confere antes: se o cliente acabou de pagar, dá baixa em vez de cancelar.
  if ((await syncPixCharge(c.id).catch(() => "PENDING")) === "PAID") redirect(`/caixa/pix/${id}`);
  const auth = await providerAuth(me.clinic.id);
  if (auth) await cancelPixCharge(auth, c.providerId).catch(() => null);
  await db.pixCharge.updateMany({ where: { id: c.id, status: "PENDING" }, data: { status: "CANCELED" } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "cancel", entity: "PixCharge", entityId: c.id });
  redirect(c.appointmentId ? `/agenda/${c.appointmentId}` : "/caixa");
}

/** Gera a cobrança Pix do sinal na tela do agendamento (não precisa de caixa aberto: o dinheiro cai direto no provedor). */
export async function chargeDeposit(formData: FormData) {
  const me = await cashier();
  const id = String(formData.get("id"));
  const a = await db.appointment.findFirst({
    where: { id, clinicId: me.clinic.id },
    select: { id: true, clientId: true, price: true, status: true, startsAt: true, clientPackageId: true, service: { select: { name: true } }, professional: { select: { name: true } } },
  });
  if (!a) redirect("/agenda");
  const back = (erro: string) => redirect(`/agenda/${a.id}?erro=${encodeURIComponent(erro)}`);
  if (a.status !== "REQUESTED" && a.status !== "CONFIRMED") back("O sinal só é cobrado de agendamentos solicitados ou confirmados.");
  if (a.clientPackageId) back("Sessão de pacote não tem sinal.");
  if ((await activePayments(a.id)).some((p) => p.kind === "DEPOSIT")) back("O sinal já foi pago.");
  const pending = await db.pixCharge.findFirst({ where: { appointmentId: a.id, purpose: "DEPOSIT", status: "PENDING" }, select: { id: true } });
  if (pending) redirect(`/caixa/pix/${pending.id}`);
  const settings = await db.paymentSettings.findUnique({ where: { clinicId: me.clinic.id }, select: { depositMode: true, depositValue: true } });
  const amount = depositCents(settings?.depositMode ?? "NONE", settings?.depositValue === null || settings?.depositValue === undefined ? null : Number(settings.depositValue), cents(a.price));
  if (amount <= 0) back("A clínica não cobra sinal (ajuste em Setup > Pagamentos).");
  // Vale por 24 horas, mas nunca depois do horário marcado (com folga mínima de 30 minutos).
  const expiresAt = new Date(Math.max(Date.now() + 30 * 60_000, Math.min(Date.now() + 24 * 3600_000, a.startsAt.getTime())));
  let chargeId = "";
  try {
    const session = await openSession(me.clinic.id, me.user.id);
    const charge = await startPixCharge({
      clinicId: me.clinic.id,
      purpose: "DEPOSIT",
      clientId: a.clientId,
      appointmentId: a.id,
      packageId: null,
      cashSessionId: session?.id ?? null,
      grossCents: amount,
      discountCents: 0,
      description: `Sinal: ${a.service.name} com ${a.professional.name} em ${when.format(a.startsAt)}`,
      expiresAt,
      userId: me.user.id,
    });
    chargeId = charge.id;
  } catch (e) {
    if (e instanceof ProviderError) back(e.message);
    throw e;
  }
  redirect(`/caixa/pix/${chargeId}`);
}

/** Devolve o sinal de um agendamento cancelado com antecedência (pelo provedor, ou registra a devolução feita à mão). */
export async function refundDeposit(formData: FormData) {
  const me = await cashier();
  const id = String(formData.get("id"));
  const note = String(formData.get("note") ?? "").trim().slice(0, 200);
  const p = await db.payment.findFirst({
    where: { id, clinicId: me.clinic.id, kind: "DEPOSIT", canceledAt: null, refundedAt: null },
    select: { id: true, number: true, appointmentId: true, pixCharge: { select: { provider: true, providerId: true } } },
  });
  if (!p?.appointmentId) redirect(`/caixa/recibo/${id}`);
  const back = (q: string) => redirect(`/agenda/${p.appointmentId}?${q}`);
  const a = await db.appointment.findUniqueOrThrow({
    where: { id: p.appointmentId },
    select: { status: true, startsAt: true, events: { where: { kind: "STATUS", status: "CANCELED" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } } },
  });
  const settings = await db.paymentSettings.findUnique({ where: { clinicId: me.clinic.id }, select: { depositRefundHours: true } });
  if (!depositRefundable(a.status, a.startsAt, a.events[0]?.createdAt ?? null, settings?.depositRefundHours ?? 24)) back(`erro=${encodeURIComponent("Pela regra da clínica, este sinal fica retido.")}`);
  if (p.pixCharge) {
    const auth = await providerAuth(me.clinic.id);
    if (!auth || auth.provider !== p.pixCharge.provider) back(`erro=${encodeURIComponent("O provedor que recebeu este sinal não está mais conectado. Devolva pelo painel do provedor.")}`);
    try {
      await refundPixCharge(auth!, p.pixCharge.providerId, p.id);
    } catch (e) {
      if (e instanceof ProviderError) back(`erro=${encodeURIComponent(e.message)}`);
      throw e;
    }
  } else if (note.length < 3) {
    back(`erro=${encodeURIComponent("Conte como o sinal foi devolvido (ex.: Pix para a cliente, dinheiro do caixa).")}`);
  }
  await db.payment.update({ where: { id: p.id }, data: { refundedAt: new Date(), refundedById: me.user.id, refundNote: p.pixCharge ? "Devolvido pelo provedor" : note } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "refund", entity: "Payment", entityId: p.id, metadata: { number: p.number, via: p.pixCharge ? "provider" : "manual", note } });
  revalidatePath("/caixa");
  back("sinal=devolvido");
}

export async function cancelPayment(formData: FormData) {
  const me = await cashier();
  const id = String(formData.get("id"));
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200);
  const p = await db.payment.findFirst({ where: { id, clinicId: me.clinic.id, canceledAt: null }, select: { id: true, number: true, cashSession: { select: { closedAt: true } } } });
  if (!p) redirect(`/caixa/recibo/${id}`);
  if (!p.cashSession) redirect(`/caixa/recibo/${id}?erro=online`);
  if (p.cashSession.closedAt) redirect(`/caixa/recibo/${id}?erro=fechado`);
  if (reason.length < 3) redirect(`/caixa/recibo/${id}?erro=motivo`);
  await db.payment.update({ where: { id }, data: { canceledAt: new Date(), cancelReason: reason, canceledById: me.user.id } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "cancel", entity: "Payment", entityId: id, metadata: { number: p.number, reason } });
  revalidatePath("/caixa");
  redirect(`/caixa/recibo/${id}?cancelado=1`);
}

/** Envia o recibo ao cliente pelo modelo "recibo_atendimento" do WhatsApp. */
export async function sendReceipt(formData: FormData) {
  const me = await cashier();
  const id = String(formData.get("id"));
  const p = await db.payment.findFirst({ where: { id, clinicId: me.clinic.id }, select: { id: true, total: true, description: true, createdAt: true, client: { select: { name: true, phone: true } } } });
  if (!p) redirect("/caixa");
  const day = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(p.createdAt);
  const res = await notifyClient(me.clinic.id, p.client.phone, "recibo_atendimento", [p.client.name.split(" ")[0], money(cents(p.total)), p.description, day]);
  if (res.sent) {
    await db.payment.update({ where: { id }, data: { sentAt: new Date() } });
    await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "send", entity: "Payment", entityId: id });
  }
  redirect(`/caixa/recibo/${id}?aviso=${res.sent ? "enviado" : encodeURIComponent(res.reason)}`);
}

/** Cadastro rápido de cliente na hora de receber avulso. */
export async function quickClientCash(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await cashier();
  const r = await createQuickClient(me, formData, "caixa");
  if ("state" in r) return r.state;
  const pacote = String(formData.get("pacote") ?? "");
  redirect(`/caixa/receber?cliente=${r.id}${pacote ? `&pacote=${encodeURIComponent(pacote)}` : ""}`);
}
