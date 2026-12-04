"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { parseMoney } from "@/lib/br";
import { cents, money, parseDiscount, parseParts, reais, sessionTotals } from "@/lib/cash";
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

/** Recebe pelo atendimento (ou avulso), com uma ou mais formas de pagamento. */
export async function receive(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await cashier();
  const values = keepValues(formData);
  const session = await openSession(me.clinic.id, me.user.id);
  if (!session) return { message: "Abra o caixa antes de receber.", values };
  const settings = await db.paymentSettings.findUnique({ where: { clinicId: me.clinic.id }, select: { acceptedMethods: true, maxInstallments: true } });

  let clientId = values.clientId;
  let description = (values.description ?? "").trim();
  let gross: number;
  let appointmentId: string | null = null;
  if (values.appointmentId) {
    const a = await db.appointment.findFirst({
      where: { id: values.appointmentId, clinicId: me.clinic.id },
      select: { id: true, clientId: true, price: true, status: true, service: { select: { name: true } }, professional: { select: { name: true } } },
    });
    if (!a) return { message: "Agendamento não encontrado.", values };
    if (a.status === "CANCELED") return { message: "Agendamento cancelado não pode ser recebido.", values };
    appointmentId = a.id;
    clientId = a.clientId;
    gross = cents(a.price);
    description ||= `${a.service.name} com ${a.professional.name}`;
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
  const { parts, errors } = parseParts(values, { totalCents: total, accepted: settings?.acceptedMethods ?? [], maxInstallments: settings?.maxInstallments ?? 1 });
  if (!parts) return { message: errors.join(" "), values };

  const payment = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"caixa:" + me.clinic.id}))`;
    if (appointmentId && (await tx.payment.count({ where: { appointmentId, canceledAt: null } }))) return null;
    const last = await tx.payment.aggregate({ where: { clinicId: me.clinic.id }, _max: { number: true } });
    return tx.payment.create({
      data: {
        clinicId: me.clinic.id,
        number: (last._max.number ?? 0) + 1,
        clientId: client.id,
        appointmentId,
        cashSessionId: session.id,
        description: description.slice(0, 200),
        gross: reais(gross),
        discount: reais(discount.cents),
        total: reais(total),
        receivedById: me.user.id,
        parts: { create: parts.map((p) => ({ method: p.method, amount: reais(p.amount), installments: p.installments, received: p.received === null ? null : reais(p.received), reference: p.reference })) },
      },
      select: { id: true, number: true },
    });
  });
  if (!payment) return { message: "Este atendimento já foi recebido.", values };
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "receive", entity: "Payment", entityId: payment.id, metadata: { number: payment.number, total: reais(total), methods: parts.map((p) => p.method) } });
  revalidatePath("/caixa");
  redirect(`/caixa/recibo/${payment.id}?novo=1`);
}

export async function cancelPayment(formData: FormData) {
  const me = await cashier();
  const id = String(formData.get("id"));
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200);
  const p = await db.payment.findFirst({ where: { id, clinicId: me.clinic.id, canceledAt: null }, select: { id: true, number: true, cashSession: { select: { closedAt: true } } } });
  if (!p) redirect(`/caixa/recibo/${id}`);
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
  redirect(`/caixa/receber?cliente=${r.id}`);
}
