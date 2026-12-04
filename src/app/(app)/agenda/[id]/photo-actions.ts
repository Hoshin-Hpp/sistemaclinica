"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { agendaAccess } from "@/lib/agenda/server";
import { deleteFile, putFile, StorageError } from "@/lib/storage";
import { MAX_PHOTO_BYTES, MAX_PHOTOS_PER_SEND, PHOTO_KINDS, photoKey, sniffImage, type PhotoKind } from "@/lib/photo-validation";
import type { FormState } from "@/lib/validation";

/** Quem registra o atendimento (dados sensíveis; o profissional só nos próprios). */
async function clinical(appointmentId: string) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "clients:sensitive")) throw new Error("Sem permissão para fotos do atendimento.");
  const access = await agendaAccess(me);
  const appt = await db.appointment.findFirst({ where: { id: appointmentId, clinicId: me.clinic.id }, select: { id: true, status: true, clientId: true, professionalId: true } });
  if (!appt || !access || (access.scope === "own" && appt.professionalId !== access.professionalId)) return { me, appt: null };
  return { me, appt };
}

export async function uploadPhotos(_state: FormState, formData: FormData): Promise<FormState> {
  const { me, appt } = await clinical(String(formData.get("id") ?? ""));
  if (!appt) return { message: "Agendamento não encontrado." };
  if (!["ARRIVED", "IN_PROGRESS", "DONE"].includes(appt.status)) return { message: "As fotos entram a partir da chegada do cliente." };
  const kind = String(formData.get("kind")) as PhotoKind;
  if (!PHOTO_KINDS.includes(kind)) return { errors: { kind: ["Escolha antes ou depois."] } };
  if (formData.get("consent") !== "on") return { errors: { consent: ["Confirme que o cliente autorizou as fotos."] } };
  const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { errors: { photos: ["Escolha ao menos uma foto."] } };
  if (files.length > MAX_PHOTOS_PER_SEND) return { errors: { photos: [`Envie até ${MAX_PHOTOS_PER_SEND} fotos por vez.`] } };
  const caption = String(formData.get("caption") ?? "").trim().slice(0, 200) || null;
  const ready: { bytes: Uint8Array; type: string; size: number }[] = [];
  for (const f of files) {
    if (f.size > MAX_PHOTO_BYTES) return { errors: { photos: [`"${f.name}" passa de 8 MB.`] } };
    const bytes = new Uint8Array(await f.arrayBuffer());
    const type = sniffImage(bytes);
    if (!type) return { errors: { photos: [`"${f.name}" não é uma foto JPEG, PNG ou WebP.`] } };
    ready.push({ bytes, type, size: f.size });
  }
  const now = new Date();
  let saved = 0;
  try {
    for (const r of ready) {
      const id = randomUUID().replace(/-/g, "");
      const storageKey = photoKey(me.clinic.id, appt.clientId, appt.id, id, r.type);
      await putFile(storageKey, r.bytes, r.type);
      await db.attendancePhoto.create({
        data: { id, clinicId: me.clinic.id, appointmentId: appt.id, clientId: appt.clientId, kind, storageKey, contentType: r.type, size: r.size, caption, consentAt: now, createdById: me.user.id },
      });
      saved++;
    }
  } catch (e) {
    if (!(e instanceof StorageError)) throw e;
    if (!saved) return { message: e.message };
  }
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "upload", entity: "AttendancePhoto", entityId: appt.id, metadata: { kind, count: saved } });
  revalidatePath(`/agenda/${appt.id}`);
  return { ok: true, message: saved === ready.length ? `${saved} foto(s) salva(s).` : `${saved} de ${ready.length} fotos salvas; tente as outras de novo.` };
}

export async function deletePhoto(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const me0 = await getCurrentMember();
  if (!me0) throw new Error("Sem permissão.");
  const photo = await db.attendancePhoto.findFirst({ where: { id, clinicId: me0.clinic.id, deletedAt: null }, select: { id: true, appointmentId: true, storageKey: true } });
  if (!photo) return;
  const { me, appt } = await clinical(photo.appointmentId);
  if (!appt) return;
  await db.attendancePhoto.update({ where: { id: photo.id }, data: { deletedAt: new Date(), deletedById: me.user.id } });
  await deleteFile(photo.storageKey).catch(() => null);
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "delete", entity: "AttendancePhoto", entityId: photo.id });
  revalidatePath(`/agenda/${appt.id}`);
}
