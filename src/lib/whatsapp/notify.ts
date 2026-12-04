import "server-only";
import { db } from "../db";
import { decryptSecret } from "../crypto";
import { GraphError, sendTemplate } from "./graph";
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

export function waLink(phone: string | null, text: string) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

/**
 * Manda um modelo padrão ao cliente pela conta da clínica. Sem WhatsApp conectado ou com o modelo
 * ainda sem aprovação, devolve o link para a recepção mandar pelo próprio aparelho.
 */
export async function notifyClient(clinicId: string, phone: string | null, template: string, params: string[]): Promise<NotifyResult> {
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
      await db.whatsAppMessage.create({ data: { clinicId, direction: "OUT", waMessageId: id, contact: to, type: "template", body: text, status: "sent", sentAt: new Date() } });
    }
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: e instanceof GraphError ? e.message : "Falha ao enviar pelo WhatsApp.", link };
  }
}
