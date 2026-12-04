import "server-only";
import { db } from "../db";
import { decryptSecret } from "../crypto";
import { GraphError, sendInteractive, sendTemplate, sendText, type Interactive } from "./graph";
import { renderTemplate } from "./templates";

export type NotifyResult =
  | { sent: true }
  /** Não foi pelo sistema: o link abre o WhatsApp com o texto pronto para a recepção enviar. */
  | { sent: false; reason: string; link: string | null };

/** Telefone do cadastro (só dígitos, com DDD) para o formato da Meta, com DDI 55. */
export function waNumber(phone: string | null) {
  if (!phone) return null;
  const d = phone.replace(/\D/g, "");
  return d.length === 10 || d.length === 11 ? `55${d}` : d.length >= 12 ? d : null;
}

/** "5511987654321" (formato da Meta) → telefone do cadastro "11987654321". */
export function localPhone(contact: string) {
  return contact.startsWith("55") && contact.length >= 12 ? contact.slice(2) : contact;
}

export function waLink(phone: string | null, text: string) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

/**
 * Manda um modelo padrão ao cliente pela conta da clínica. Sem WhatsApp conectado ou com o modelo
 * ainda sem aprovação, devolve o link para a recepção mandar pelo próprio aparelho.
 */
export async function notifyClient(clinicId: string, phone: string | null, template: string, params: string[], opts: { appointmentId?: string } = {}): Promise<NotifyResult> {
  const text = renderTemplate(template, params);
  const link = waLink(phone, text);
  const to = waNumber(phone);
  if (!to) return { sent: false, reason: "O cliente não tem telefone válido no cadastro.", link: null };
  const [acc, tpl] = await Promise.all([
    db.whatsAppAccount.findUnique({ where: { clinicId }, select: { status: true, phoneNumberId: true, accessTokenEnc: true } }),
    db.whatsAppTemplate.findFirst({ where: { clinicId, name: template }, select: { status: true, language: true } }),
  ]);
  if (acc?.status !== "CONNECTED") return { sent: false, reason: "WhatsApp da clínica não conectado.", link };
  if (tpl?.status !== "APPROVED") return { sent: false, reason: "O modelo de mensagem ainda não foi aprovado pela Meta.", link };
  try {
    const res = await sendTemplate(decryptSecret(acc.accessTokenEnc), acc.phoneNumberId, to, template, params, tpl.language);
    const id = res.messages?.[0]?.id;
    if (id) {
      await db.whatsAppMessage.create({ data: { clinicId, direction: "OUT", waMessageId: id, contact: to, type: "template", body: text, status: "sent", sentAt: new Date(), appointmentId: opts.appointmentId ?? null } });
    }
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: e instanceof GraphError ? e.message : "Falha ao enviar pelo WhatsApp.", link };
  }
}

/** Janela de atendimento: a Meta só aceita texto livre até 24 h depois da última mensagem do cliente. */
export const WINDOW_MS = 24 * 3600_000;

export async function lastIncoming(clinicId: string, contact: string) {
  const m = await db.whatsAppMessage.findFirst({ where: { clinicId, contact, direction: "IN" }, orderBy: { sentAt: "desc" }, select: { sentAt: true } });
  return m?.sentAt ?? null;
}

/** Texto livre ao cliente (resposta da recepção ou resposta automática), dentro da janela de 24 h. */
export async function replyText(clinicId: string, contact: string, text: string, opts: { userId?: string | null; appointmentId?: string | null } = {}) {
  const acc = await db.whatsAppAccount.findUnique({ where: { clinicId }, select: { status: true, phoneNumberId: true, accessTokenEnc: true } });
  if (acc?.status !== "CONNECTED") throw new GraphError("WhatsApp da clínica não conectado.", 0);
  const last = await lastIncoming(clinicId, contact);
  if (!last || Date.now() - last.getTime() > WINDOW_MS) throw new GraphError("Passaram mais de 24 h desde a última mensagem do cliente: a Meta só deixa enviar modelos aprovados.", 0);
  const res = await sendText(decryptSecret(acc.accessTokenEnc), acc.phoneNumberId, contact, text);
  const id = res.messages?.[0]?.id;
  if (id) {
    await db.whatsAppMessage.create({
      data: { clinicId, direction: "OUT", waMessageId: id, contact, type: "text", body: text, status: "sent", sentAt: new Date(), userId: opts.userId ?? null, appointmentId: opts.appointmentId ?? null },
    });
  }
}

/** Botões ou lista ao cliente (robô), dentro da janela de 24 h; guarda o texto e as opções na conversa. */
export async function replyInteractive(clinicId: string, contact: string, interactive: Interactive) {
  const acc = await db.whatsAppAccount.findUnique({ where: { clinicId }, select: { status: true, phoneNumberId: true, accessTokenEnc: true } });
  if (acc?.status !== "CONNECTED") throw new GraphError("WhatsApp da clínica não conectado.", 0);
  const res = await sendInteractive(decryptSecret(acc.accessTokenEnc), acc.phoneNumberId, contact, interactive);
  const id = res.messages?.[0]?.id;
  const options = interactive.type === "button" ? interactive.action.buttons.map((b) => b.reply.title) : interactive.action.sections.flatMap((s) => s.rows.map((r) => r.title));
  if (id) {
    await db.whatsAppMessage.create({
      data: { clinicId, direction: "OUT", waMessageId: id, contact, type: "interactive", body: `${interactive.body.text}\n[${options.join(" · ")}]`, status: "sent", sentAt: new Date() },
    });
  }
}
