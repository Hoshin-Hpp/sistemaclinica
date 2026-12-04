"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { replyText } from "@/lib/whatsapp/notify";
import { GraphError } from "@/lib/whatsapp/graph";
import type { FormState } from "@/lib/validation";

/** Resposta escrita pela recepção, dentro da janela de 24 h aberta pelo cliente. */
export async function sendReply(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "agenda:all")) throw new Error("Sem permissão.");
  const contact = String(formData.get("contact") ?? "").replace(/\D/g, "");
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return { errors: { text: ["Escreva a mensagem."] } };
  if (text.length > 4000) return { errors: { text: ["Mensagem longa demais (máx. 4.000 caracteres)."] }, values: { text } };
  const known = await db.whatsAppMessage.findFirst({ where: { clinicId: me.clinic.id, contact }, select: { id: true } });
  if (!known) return { message: "Conversa não encontrada.", values: { text } };
  try {
    await replyText(me.clinic.id, contact, text, { userId: me.user.id });
  } catch (e) {
    if (e instanceof GraphError) return { message: e.message, values: { text } };
    throw e;
  }
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "reply", entity: "WhatsAppMessage", entityId: contact });
  revalidatePath(`/conversas/${contact}`);
  return { ok: true };
}
