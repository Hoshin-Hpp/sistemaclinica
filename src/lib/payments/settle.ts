import "server-only";
import { db } from "../db";
import { audit } from "../audit";
import { decryptSecret } from "../crypto";
import { reais } from "../cash";
import type { Prisma } from "@/generated/prisma/client";
import { ProviderError } from "./providers";
import { cancelPixCharge, createPixCharge, fetchPixCharge, type ProviderAuth } from "./pix-charge";
import { replyText, waNumber } from "../whatsapp/notify";
import { whenText } from "../agenda/server";

type Tx = Prisma.TransactionClient;

/** Provedor conectado da clínica, ou nulo (sem provedor, sem chave ou conexão não conferida). */
export async function providerAuth(clinicId: string): Promise<ProviderAuth | null> {
  const s = await db.paymentSettings.findUnique({ where: { clinicId }, select: { provider: true, environment: true, apiKeyEnc: true, providerStatus: true } });
  if (!s || s.provider === "NONE" || !s.apiKeyEnc || s.providerStatus !== "CONNECTED") return null;
  return { provider: s.provider, environment: s.environment, apiKey: decryptSecret(s.apiKeyEnc) };
}

export const lockCash = (tx: Tx, clinicId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"caixa:" + clinicId}))`;

/** Próximo número de recibo. Chamar com a trava do caixa da clínica. */
export async function nextReceiptNumber(tx: Tx, clinicId: string) {
  const last = await tx.payment.aggregate({ where: { clinicId }, _max: { number: true } });
  return (last._max.number ?? 0) + 1;
}

/** Registra o pacote comprado, copiando nome, preço, validade e sessões do pacote de hoje. */
export async function grantPackage(tx: Tx, input: { clinicId: string; clientId: string; packageId: string; paymentId: string }) {
  const pkg = await tx.package.findFirst({ where: { id: input.packageId, clinicId: input.clinicId }, include: { items: true } });
  if (!pkg) return null;
  return tx.clientPackage.create({
    data: {
      clinicId: input.clinicId,
      clientId: input.clientId,
      packageId: pkg.id,
      name: pkg.name,
      price: pkg.price,
      expiresAt: new Date(Date.now() + pkg.validityDays * 86400_000),
      paymentId: input.paymentId,
      items: { create: pkg.items.map((i) => ({ serviceId: i.serviceId, sessions: i.sessions })) },
    },
    select: { id: true },
  });
}

export async function startPixCharge(input: {
  clinicId: string;
  purpose: "RECEIVE" | "DEPOSIT";
  clientId: string;
  appointmentId: string | null;
  packageId: string | null;
  cashSessionId: string | null;
  grossCents: number;
  discountCents: number;
  description: string;
  expiresAt: Date;
  userId: string | null;
}) {
  const auth = await providerAuth(input.clinicId);
  if (!auth) throw new ProviderError("Conecte o Asaas ou o Mercado Pago em Setup > Pagamentos para gerar cobranças Pix com baixa automática.");
  const [client, clinic] = await Promise.all([
    db.client.findFirstOrThrow({ where: { id: input.clientId, clinicId: input.clinicId }, select: { id: true, name: true, cpf: true, email: true, phone: true } }),
    db.clinic.findUniqueOrThrow({ where: { id: input.clinicId }, select: { email: true } }),
  ]);
  const amount = input.grossCents - input.discountCents;
  const reference = `pix-${input.clinicId.slice(-6)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const created = await createPixCharge(auth, { amountCents: amount, description: input.description, reference, expiresAt: input.expiresAt, client, fallbackEmail: clinic.email });
  const charge = await db.pixCharge.create({
    data: {
      clinicId: input.clinicId,
      provider: auth.provider,
      providerId: created.providerId,
      purpose: input.purpose,
      amount: reais(amount),
      gross: reais(input.grossCents),
      discount: reais(input.discountCents),
      description: input.description.slice(0, 200),
      copyPaste: created.copyPaste,
      qrImage: created.qrImage,
      // O prazo que vale é o menor: o do provedor (o Asaas vence no fim do dia) ou o pedido (ex.: 15 minutos do WhatsApp).
      expiresAt: new Date(Math.min(created.expiresAt.getTime(), input.expiresAt.getTime())),
      clientId: client.id,
      appointmentId: input.appointmentId,
      packageId: input.packageId,
      cashSessionId: input.cashSessionId,
      createdById: input.userId,
    },
    select: { id: true },
  });
  await audit({ clinicId: input.clinicId, userId: input.userId, action: "create", entity: "PixCharge", entityId: charge.id, metadata: { purpose: input.purpose, amount: reais(amount), provider: auth.provider } });
  return charge;
}

/**
 * Dá baixa numa cobrança paga: gera o recibo (no caixa de quem cobrou, se ainda estiver aberto; senão fora do caixa),
 * o pacote vendido e, no sinal, confirma o agendamento solicitado. Pode ser chamada mais de uma vez (webhook e consulta da tela).
 */
export async function settlePixCharge(chargeId: string) {
  const result = await db.$transaction(async (tx) => {
    const c0 = await tx.pixCharge.findUnique({ where: { id: chargeId }, select: { clinicId: true } });
    if (!c0) return null;
    await lockCash(tx, c0.clinicId);
    const c = await tx.pixCharge.findUniqueOrThrow({ where: { id: chargeId } });
    if (c.paymentId) return { paymentId: c.paymentId, fresh: false, c };
    const session = c.cashSessionId ? await tx.cashSession.findFirst({ where: { id: c.cashSessionId, closedAt: null }, select: { id: true } }) : null;
    const payment = await tx.payment.create({
      data: {
        clinicId: c.clinicId,
        number: await nextReceiptNumber(tx, c.clinicId),
        clientId: c.clientId,
        appointmentId: c.appointmentId,
        cashSessionId: session?.id ?? null,
        kind: c.purpose === "DEPOSIT" ? "DEPOSIT" : "SALE",
        description: c.description,
        gross: c.gross,
        discount: c.discount,
        total: c.amount,
        receivedById: c.createdById,
        parts: { create: [{ method: "PIX", amount: c.amount, reference: `${c.provider === "ASAAS" ? "Asaas" : "Mercado Pago"} ${c.providerId}`.slice(0, 60) }] },
      },
      select: { id: true, number: true },
    });
    await tx.pixCharge.update({ where: { id: c.id }, data: { status: "PAID", paidAt: new Date(), paymentId: payment.id } });
    if (c.packageId) await grantPackage(tx, { clinicId: c.clinicId, clientId: c.clientId, packageId: c.packageId, paymentId: payment.id });
    if (c.purpose === "DEPOSIT" && c.appointmentId) {
      const a = await tx.appointment.findUnique({ where: { id: c.appointmentId }, select: { status: true } });
      if (a?.status === "REQUESTED")
        await tx.appointment.update({ where: { id: c.appointmentId }, data: { status: "CONFIRMED", events: { create: { kind: "STATUS", status: "CONFIRMED", note: "Sinal pago por Pix" } } } });
    }
    return { paymentId: payment.id, fresh: true, c, number: payment.number };
  });
  if (result?.fresh && result.c.purpose === "DEPOSIT" && result.c.appointmentId) await tellClient(result.c.appointmentId, "paid");
  if (result?.fresh) {
    await audit({ clinicId: result.c.clinicId, userId: null, action: "settle", entity: "PixCharge", entityId: result.c.id, metadata: { paymentId: result.paymentId, number: result.number ?? null } });
  }
  return result?.paymentId ?? null;
}

/** Consulta a cobrança no provedor e atualiza: baixa se paga, marca vencida ou cancelada. */
export async function syncPixCharge(chargeId: string) {
  const c = await db.pixCharge.findUnique({ where: { id: chargeId }, select: { id: true, clinicId: true, providerId: true, status: true, paymentId: true, expiresAt: true } });
  if (!c) return null;
  if (c.status !== "PENDING") return c.status;
  const auth = await providerAuth(c.clinicId);
  if (!auth) return c.status;
  const status = await fetchPixCharge(auth, c.providerId);
  if (status === "PAID") {
    await settlePixCharge(c.id);
    return "PAID";
  }
  if (status === "CANCELED" || status === "EXPIRED" || (status === "PENDING" && c.expiresAt.getTime() < Date.now())) {
    const next = status === "CANCELED" ? "CANCELED" : "EXPIRED";
    const changed = await db.pixCharge.updateMany({ where: { id: c.id, status: "PENDING" }, data: { status: next } });
    // Vencida no nosso prazo mas ainda aberta no provedor: cancela lá para o cliente não pagar depois.
    if (changed.count && status === "PENDING") await cancelPixCharge(auth, c.providerId).catch(() => null);
    if (changed.count) await releaseHold(c.id);
    return next;
  }
  return "PENDING";
}

/** Avisa pelo WhatsApp o cliente que reservou pelo robô (dentro da janela de 24 h). */
async function tellClient(appointmentId: string, what: "paid" | "released") {
  const a = await db.appointment.findUnique({ where: { id: appointmentId }, select: { clinicId: true, source: true, startsAt: true, client: { select: { phone: true } }, service: { select: { name: true } } } });
  const to = waNumber(a?.client.phone ?? null);
  if (!a || a.source !== "WHATSAPP" || !to) return;
  const text =
    what === "paid"
      ? `Sinal recebido! Seu horário de ${a.service.name}, ${whenText(a.startsAt)}, está confirmado. Você vai receber um lembrete um dia antes.`
      : `O prazo para pagar o sinal acabou e o horário de ${a.service.name}, ${whenText(a.startsAt)}, foi liberado. Se ainda quiser, é só escrever "agendar".`;
  await replyText(a.clinicId, to, text, { appointmentId }).catch(() => null);
}

/** Pedido do WhatsApp sem sinal pago no prazo: cancela o agendamento e libera o horário. */
export async function releaseHold(chargeId: string) {
  const c = await db.pixCharge.findUnique({ where: { id: chargeId }, select: { purpose: true, appointmentId: true } });
  if (c?.purpose !== "DEPOSIT" || !c.appointmentId) return false;
  return cancelUnpaidRequest(c.appointmentId);
}

export async function cancelUnpaidRequest(appointmentId: string) {
  const a = await db.appointment.findUnique({ where: { id: appointmentId }, select: { id: true, clinicId: true, status: true, source: true, payments: { where: { kind: "DEPOSIT", canceledAt: null }, select: { id: true } } } });
  if (!a || a.source !== "WHATSAPP" || a.status !== "REQUESTED" || a.payments.length) return false;
  const res = await db.appointment.updateMany({ where: { id: a.id, status: "REQUESTED" }, data: { status: "CANCELED", cancelReason: "Sinal não pago no prazo" } });
  if (!res.count) return false;
  await db.appointmentEvent.create({ data: { appointmentId: a.id, kind: "STATUS", status: "CANCELED", note: "Sinal não pago no prazo; horário liberado" } });
  await audit({ clinicId: a.clinicId, userId: null, action: "release", entity: "Appointment", entityId: a.id });
  await tellClient(a.id, "released");
  return true;
}

/** Rotina de 15 em 15 minutos: confere cobranças vencidas e libera pedidos do WhatsApp sem sinal no prazo. */
export async function processHolds(now = new Date()) {
  const expired = await db.pixCharge.findMany({ where: { status: "PENDING", expiresAt: { lt: now } }, select: { id: true } });
  let checked = 0;
  for (const c of expired) {
    await syncPixCharge(c.id).catch(() => null);
    checked++;
  }
  // Pedidos sem cobrança Pix (clínica sem provedor): valem até o prazo do setup para a recepção confirmar.
  const settings = await db.paymentSettings.findMany({ where: { depositMode: { not: "NONE" } }, select: { clinicId: true, holdMinutes: true } });
  let released = 0;
  for (const s of settings) {
    const stale = await db.appointment.findMany({
      where: { clinicId: s.clinicId, source: "WHATSAPP", status: "REQUESTED", createdAt: { lt: new Date(now.getTime() - s.holdMinutes * 60_000) }, pixCharges: { none: { status: "PENDING" } } },
      select: { id: true },
    });
    for (const a of stale) if (await cancelUnpaidRequest(a.id)) released++;
  }
  return { checked, released };
}
