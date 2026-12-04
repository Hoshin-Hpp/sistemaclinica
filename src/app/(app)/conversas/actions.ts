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
  // A recepção assumiu: o robô fica quieto nesta conversa por 12 h.
  await db.whatsAppConversation.upsert({
    where: { clinicId_contact: { clinicId: me.clinic.id, contact } },
    update: { step: "HANDOFF", handoffAt: new Date() },
    create: { clinicId: me.clinic.id, contact, step: "HANDOFF", handoffAt: new Date() },
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "reply", entity: "WhatsAppMessage", entityId: contact });
  revalidatePath(`/conversas/${contact}`);
  return { ok: true };
}

async function desk() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "agenda:all")) throw new Error("Sem permissão.");
  return me;
}

/** Liga ou desliga o robô de agendamento (gestão). */
export async function toggleBot(formData: FormData) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão.");
  const on = formData.get("on") === "1";
  await db.whatsAppAccount.updateMany({ where: { clinicId: me.clinic.id }, data: { botEnabled: on } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: on ? "bot-on" : "bot-off", entity: "WhatsAppAccount", entityId: me.clinic.id });
  revalidatePath("/conversas");
}

/** Devolve a conversa ao robô antes das 12 h. */
export async function releaseToBot(formData: FormData) {
  const me = await desk();
  const contact = String(formData.get("contact") ?? "").replace(/\D/g, "");
  await db.whatsAppConversation.updateMany({ where: { clinicId: me.clinic.id, contact }, data: { step: "MENU", handoffAt: null } });
  revalidatePath(`/conversas/${contact}`);
}
