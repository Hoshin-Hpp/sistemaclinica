import "server-only";
import { db } from "../db";
import { audit } from "../audit";
import { notifyClient, replyText, waNumber } from "./notify";
import type { Incoming } from "./webhook";
import { REMINDABLE, reminderParams, replyKind } from "./reminder-text";

export { REMINDABLE, REPLY_LABELS } from "./reminder-text";

// Lembrete 24 h antes (modelo "lembrete_agendamento", com os botões Confirmar, Remarcar e Cancelar)
// e o que acontece quando o cliente toca num botão.

/** Envia um lembrete agora. Marca antes de enviar para duas rotinas ao mesmo tempo não mandarem duas vezes. */
export async function sendReminder(appointmentId: string, opts: { userId?: string | null; force?: boolean } = {}) {
  const a = await db.appointment.findUnique({
    where: { id: appointmentId },
    select: { id: true, clinicId: true, status: true, startsAt: true, reminderSentAt: true, client: { select: { name: true, phone: true } }, service: { select: { name: true } }, clinic: { select: { name: true } } },
  });
  if (!a || !REMINDABLE.includes(a.status)) return null;
  const claimed = await db.appointment.updateMany({ where: { id: a.id, ...(opts.force ? {} : { reminderSentAt: null }) }, data: { reminderSentAt: new Date() } });
  if (!claimed.count) return null;
  const res = await notifyClient(a.clinicId, a.client.phone, "lembrete_agendamento", reminderParams(a, a.clinic.name), { appointmentId: a.id });
  if (!res.sent) await db.appointment.update({ where: { id: a.id }, data: { reminderSentAt: a.reminderSentAt } });
  else await audit({ clinicId: a.clinicId, userId: opts.userId ?? null, action: "remind", entity: "Appointment", entityId: a.id, metadata: { via: opts.userId ? "manual" : "auto" } });
  return res;
}

/**
 * Rotina de hora em hora: lembra quem tem horário daqui a 23 a 25 horas, nas clínicas com WhatsApp conectado
 * e o modelo de lembrete aprovado.
 */
export async function sendDueReminders(now = new Date()) {
  const clinics = await db.whatsAppTemplate.findMany({
    where: { name: "lembrete_agendamento", status: "APPROVED", clinic: { whatsappAccount: { status: "CONNECTED" } } },
    select: { clinicId: true },
  });
  let sent = 0;
  let failed = 0;
  for (const { clinicId } of clinics) {
    const due = await db.appointment.findMany({
      where: { clinicId, status: { in: REMINDABLE }, reminderSentAt: null, startsAt: { gte: new Date(now.getTime() + 23 * 3600_000), lt: new Date(now.getTime() + 25 * 3600_000) } },
      select: { id: true },
    });
    for (const a of due) {
      const r = await sendReminder(a.id);
      if (r?.sent) sent++;
      else if (r) failed++;
    }
  }
  return { clinics: clinics.length, sent, failed };
}

const ANSWERS: Record<string, string> = {
  CONFIRMED: "Presença confirmada. Obrigado e até lá!",
  RESCHEDULE: "Certo! A recepção vai falar com você por aqui para escolher um novo horário.",
  CANCELED: "Seu horário foi cancelado. Se quiser marcar outro dia, é só responder esta mensagem.",
};

/** Resposta do cliente ao lembrete: confirma, cancela ou avisa a recepção, e responde ao cliente. */
export async function handleReminderReply(clinicId: string, m: Incoming) {
  const kind = replyKind(m.body);
  // Botões e listas do robô (respostas interativas) não são resposta ao lembrete.
  if (!kind || m.replyId) return null;
  // Pelo botão, a Meta informa a mensagem respondida; sem ela, vale o último lembrete enviado ao número nas últimas 48 h.
  const origin = m.contextId
    ? await db.whatsAppMessage.findFirst({ where: { clinicId, waMessageId: m.contextId, direction: "OUT", type: "template" }, select: { appointmentId: true } })
    : await db.whatsAppMessage.findFirst({
        where: { clinicId, contact: m.from, direction: "OUT", type: "template", appointmentId: { not: null }, sentAt: { gte: new Date(Date.now() - 48 * 3600_000) } },
        orderBy: { sentAt: "desc" },
        select: { appointmentId: true },
      });
  if (!origin?.appointmentId) return null;
  const a = await db.appointment.findFirst({ where: { id: origin.appointmentId, clinicId }, select: { id: true, status: true, client: { select: { phone: true } } } });
  if (!a || waNumber(a.client.phone) !== m.from) return null;
  await db.whatsAppMessage.updateMany({ where: { clinicId, waMessageId: m.waMessageId }, data: { appointmentId: a.id } });
  if (!REMINDABLE.includes(a.status)) return { appointmentId: a.id, kind, applied: false };

  if (kind === "CONFIRMED") {
    await db.appointment.update({
      where: { id: a.id },
      data: { reminderReply: kind, ...(a.status === "REQUESTED" ? { status: "CONFIRMED" } : {}), events: { create: { kind: "STATUS", status: "CONFIRMED", note: "Confirmado pelo cliente no WhatsApp" } } },
    });
  } else if (kind === "CANCELED") {
    await db.appointment.update({
      where: { id: a.id },
      data: { reminderReply: kind, status: "CANCELED", cancelReason: "Cancelado pelo cliente no WhatsApp", events: { create: { kind: "STATUS", status: "CANCELED", note: "Cancelado pelo cliente no WhatsApp" } } },
    });
  } else {
    await db.appointment.update({ where: { id: a.id }, data: { reminderReply: kind, events: { create: { kind: "NOTE", status: a.status, note: "Cliente pediu para remarcar pelo WhatsApp" } } } });
  }
  await audit({ clinicId, userId: null, action: "whatsapp-reply", entity: "Appointment", entityId: a.id, metadata: { kind } });
  await replyText(clinicId, m.from, ANSWERS[kind], { appointmentId: a.id }).catch(() => null);
  return { appointmentId: a.id, kind, applied: true };
}
