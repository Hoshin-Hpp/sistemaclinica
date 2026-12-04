"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { isValidCpf, onlyDigits } from "@/lib/br";
import { parsePhone } from "@/lib/migration/fields";
import { at, conflictFor, roomsFor } from "@/lib/agenda/availability";
import { agendaAccess, bookAppointment, dayContext, serviceInfo, SlotTaken } from "@/lib/agenda/server";
import { canMove, isStatus, STATUS_LABELS } from "@/lib/agenda/status";
import type { FormState } from "@/lib/validation";

async function desk() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "agenda:all")) throw new Error("Sem permissão para agendar.");
  return me;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Cadastro rápido de cliente na hora de agendar: nome e telefone, CPF opcional. */
export async function quickClient(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await desk();
  const values = { name: String(formData.get("name") ?? ""), phone: String(formData.get("phone") ?? ""), cpf: String(formData.get("cpf") ?? "") };
  const errors: Record<string, string[]> = {};
  const name = values.name.replace(/\s+/g, " ").trim();
  if (name.length < 3) errors.name = ["Informe o nome completo."];
  const phone = parsePhone(values.phone);
  if (!phone) errors.phone = ["Informe o telefone com DDD."];
  const cpf = values.cpf.trim() ? onlyDigits(values.cpf) : null;
  if (cpf && !isValidCpf(cpf)) errors.cpf = ["CPF inválido."];
  if (Object.keys(errors).length) return { errors, values };
  const dup = await db.client.findFirst({ where: { clinicId: me.clinic.id, OR: [{ phone: phone! }, ...(cpf ? [{ cpf }] : [])] }, select: { id: true, name: true } });
  if (dup) return { values, message: `Já existe cliente com esse telefone ou CPF: ${dup.name}. Busque pelo nome para escolher.` };
  const client = await db.client.create({ data: { clinicId: me.clinic.id, name, phone, cpf }, select: { id: true } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "create", entity: "Client", entityId: client.id, metadata: { via: "agenda" } });
  const back = new URLSearchParams(String(formData.get("back") ?? ""));
  back.set("cliente", client.id);
  back.delete("q");
  redirect(`/agenda/novo?${back}`);
}

/** Reserva o horário escolhido (sugerido ou digitado), conferindo conflito no servidor. */
export async function createAppointment(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await desk();
  const f = (k: string) => String(formData.get(k) ?? "").trim();
  const values = { manualTime: f("manualTime"), manualProfessional: f("manualProfessional"), status: f("status"), notes: f("notes") };
  const date = f("date");
  // Encaixe digitado tem prioridade sobre o horário sugerido marcado.
  const [slotTime, slotProfessional, slotRoom] = f("slot").split("|");
  const manual = f("manualTime");
  const time = manual || slotTime || "";
  formData.set("professionalId", manual ? f("manualProfessional") : (slotProfessional ?? ""));
  formData.set("roomId", manual ? "" : (slotRoom ?? ""));
  if (!DATE.test(date) || !TIME.test(time)) return { message: "Escolha um horário livre ou digite o encaixe.", values };
  const client = await db.client.findFirst({ where: { id: f("clientId"), clinicId: me.clinic.id }, select: { id: true, name: true } });
  if (!client) return { message: "Escolha o cliente.", values };
  const start = at(date, time);
  if (start.getTime() < Date.now() - 5 * 60000) return { message: "Esse horário já passou.", values };
  let roomId = f("roomId");
  if (!roomId) {
    // Horário digitado sem sala: usa a primeira sala livre que comporta o serviço.
    const [service, ctx] = await Promise.all([serviceInfo(me.clinic.id, f("serviceId")), dayContext(me.clinic.id, date)]);
    if (!service) return { message: "Escolha o serviço.", values };
    const free = roomsFor(service, ctx.rooms).find((r) => !conflictFor(service, { start, professionalId: f("professionalId"), roomId: r.id }, ctx));
    if (!free) {
      const first = roomsFor(service, ctx.rooms)[0];
      const reason = first ? conflictFor(service, { start, professionalId: f("professionalId"), roomId: first.id }, ctx) : "Nenhuma sala comporta este serviço.";
      return { message: `Horário indisponível: ${reason}`, values };
    }
    roomId = free.id;
  }
  try {
    const appt = await bookAppointment({
      clinicId: me.clinic.id,
      clientId: client.id,
      serviceId: f("serviceId"),
      professionalId: f("professionalId"),
      roomId,
      date,
      start,
      status: f("status") === "REQUESTED" ? "REQUESTED" : "CONFIRMED",
      source: "DESK",
      notes: f("notes").slice(0, 1000) || null,
      userId: me.user.id,
    });
    await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "create", entity: "Appointment", entityId: appt.id, metadata: { start: start.toISOString() } });
    revalidatePath("/agenda");
    redirect(`/agenda/${appt.id}?novo=1`);
  } catch (e) {
    if (e instanceof SlotTaken) return { message: `Horário indisponível: ${e.message}`, values };
    throw e;
  }
}

export async function changeStatus(formData: FormData) {
  const me = await getCurrentMember();
  if (!me) redirect("/sair");
  const access = await agendaAccess(me);
  if (!access) throw new Error("Sem permissão.");
  const id = String(formData.get("id"));
  const to = String(formData.get("status"));
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300) || null;
  const appt = await db.appointment.findFirst({ where: { id, clinicId: me.clinic.id }, select: { id: true, status: true, professionalId: true } });
  if (!appt || !isStatus(to) || !isStatus(appt.status)) redirect("/agenda");
  if (access.scope === "own" && appt.professionalId !== access.professionalId) redirect("/agenda");
  if (!canMove(appt.status, to, access.scope)) redirect(`/agenda/${id}?erro=status`);
  await db.appointment.update({
    where: { id },
    data: { status: to, cancelReason: to === "CANCELED" ? reason : undefined, events: { create: { kind: "STATUS", status: to, note: reason, userId: me.user.id } } },
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "status", entity: "Appointment", entityId: id, metadata: { from: appt.status, to } });
  revalidatePath("/agenda");
  redirect(`/agenda/${id}?status=${encodeURIComponent(STATUS_LABELS[to])}`);
}

export async function createBlock(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await desk();
  const f = (k: string) => String(formData.get(k) ?? "").trim();
  const values = Object.fromEntries(["target", "startDate", "startTime", "endDate", "endTime", "reason"].map((k) => [k, f(k)]));
  const errors: Record<string, string[]> = {};
  const [kind, targetId] = values.target.split(":");
  if (!targetId || (kind !== "p" && kind !== "r")) errors.target = ["Escolha o profissional ou a sala."];
  if (!DATE.test(values.startDate)) errors.startDate = ["Informe o dia de início."];
  if (!DATE.test(values.endDate)) errors.endDate = ["Informe o dia do fim."];
  const startTime = values.startTime || "00:00";
  const endTime = values.endTime || "23:59";
  if (!TIME.test(startTime)) errors.startTime = ["Hora inválida."];
  if (!TIME.test(endTime)) errors.endTime = ["Hora inválida."];
  if (values.reason.length < 3) errors.reason = ["Informe o motivo (férias, curso, manutenção...)."];
  if (Object.keys(errors).length) return { errors, values };
  const startsAt = at(values.startDate, startTime);
  const endsAt = at(values.endDate, endTime);
  if (endsAt <= startsAt) return { errors: { endDate: ["O fim precisa ser depois do início."] }, values };
  const ok =
    kind === "p"
      ? await db.professional.count({ where: { id: targetId, clinicId: me.clinic.id } })
      : await db.room.count({ where: { id: targetId, clinicId: me.clinic.id } });
  if (!ok) return { errors: { target: ["Escolha o profissional ou a sala."] }, values };
  const clash = await db.appointment.count({
    where: { clinicId: me.clinic.id, status: { in: ["REQUESTED", "CONFIRMED", "ARRIVED", "IN_PROGRESS"] }, startsAt: { lt: endsAt }, busyUntil: { gt: startsAt }, ...(kind === "p" ? { professionalId: targetId } : { roomId: targetId }) },
  });
  const block = await db.agendaBlock.create({
    data: { clinicId: me.clinic.id, professionalId: kind === "p" ? targetId : null, roomId: kind === "r" ? targetId : null, startsAt, endsAt, reason: values.reason.slice(0, 120), createdById: me.user.id },
    select: { id: true },
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "create", entity: "AgendaBlock", entityId: block.id });
  revalidatePath("/agenda");
  return {
    ok: true,
    message: clash
      ? `Bloqueio salvo. Atenção: ${clash} agendamento(s) já marcado(s) nesse período continuam na agenda; remarque ou cancele.`
      : "Bloqueio salvo.",
  };
}

export async function deleteBlock(formData: FormData) {
  const me = await desk();
  const id = String(formData.get("id"));
  const res = await db.agendaBlock.deleteMany({ where: { id, clinicId: me.clinic.id } });
  if (res.count) await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "delete", entity: "AgendaBlock", entityId: id });
  revalidatePath("/agenda");
}
