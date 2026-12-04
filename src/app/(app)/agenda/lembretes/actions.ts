"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { sendReminder } from "@/lib/whatsapp/reminders";

async function desk() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "agenda:all")) throw new Error("Sem permissão.");
  return me;
}

/** Envia o lembrete agora pelo WhatsApp da clínica. */
export async function remindNow(formData: FormData) {
  const me = await desk();
  const id = String(formData.get("id"));
  const back = String(formData.get("back") ?? "");
  const a = await db.appointment.findFirst({ where: { id, clinicId: me.clinic.id }, select: { id: true } });
  if (!a) redirect("/agenda/lembretes");
  const r = await sendReminder(a.id, { userId: me.user.id, force: true });
  revalidatePath("/agenda/lembretes");
  const q = new URLSearchParams(back);
  q.set("aviso", r?.sent ? "enviado" : (r?.reason ?? "Este agendamento não recebe lembrete."));
  q.set("ap", a.id);
  redirect(`/agenda/lembretes?${q}`);
}

/** Lembrete mandado pelo WhatsApp do aparelho: só registra que foi feito. */
export async function markReminded(formData: FormData) {
  const me = await desk();
  const id = String(formData.get("id"));
  const back = String(formData.get("back") ?? "");
  const res = await db.appointment.updateMany({ where: { id, clinicId: me.clinic.id }, data: { reminderSentAt: new Date() } });
  if (res.count) await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "remind", entity: "Appointment", entityId: id, metadata: { via: "aparelho" } });
  revalidatePath("/agenda/lembretes");
  redirect(`/agenda/lembretes?${back}`);
}
