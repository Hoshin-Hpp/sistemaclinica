"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { at, conflictFor, roomsFor } from "@/lib/agenda/availability";
import { agendaAccess, bookAppointment, dayContext, moveAppointment, serviceInfo, SlotTaken, waitlistFor, whenText } from "@/lib/agenda/server";
import { parseProducts, PERIODS } from "@/lib/agenda/waitlist";
import { notifyClient, type NotifyResult } from "@/lib/whatsapp/notify";
import { canMove, isStatus, STATUS_LABELS } from "@/lib/agenda/status";
import type { FormState } from "@/lib/validation";
import { addDays } from "@/lib/time-clock";
import { createQuickClient } from "@/lib/clients-server";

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
  const r = await createQuickClient(me, formData, "agenda");
  if ("state" in r) return r.state;
  const back = new URLSearchParams(String(formData.get("back") ?? ""));
  back.set("cliente", r.id);
  back.delete("q");
  redirect(`/agenda/novo?${back}`);
}

/** Reserva o horário escolhido (sugerido ou digitado), conferindo conflito no servidor. */
export async function createAppointment(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await desk();
  const f = (k: string) => String(formData.get(k) ?? "").trim();
  const values = { manualTime: f("manualTime"), manualProfessional: f("manualProfessional"), status: f("status"), notes: f("notes"), packageUse: f("packageUse"), repeat: f("repeat"), times: f("times") };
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
  const clientPackageId = f("packageUse") || null;
  const repeat = [1, 2, 3, 4].includes(Number(f("repeat"))) ? Number(f("repeat")) : 0;
  const times = repeat ? Math.min(12, Math.max(2, Number(f("times")) || 2)) : 1;
  const base = {
    clinicId: me.clinic.id,
    clientId: client.id,
    serviceId: f("serviceId"),
    professionalId: f("professionalId"),
    status: (f("status") === "REQUESTED" ? "REQUESTED" : "CONFIRMED") as "REQUESTED" | "CONFIRMED",
    source: "DESK",
    notes: f("notes").slice(0, 1000) || null,
    userId: me.user.id,
    clientPackageId,
  };
  let first: { id: string };
  try {
    first = await bookAppointment({ ...base, roomId, date, start });
  } catch (e) {
    if (e instanceof SlotTaken) return { message: `Horário indisponível: ${e.message}`, values };
    throw e;
  }
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "create", entity: "Appointment", entityId: first.id, metadata: { start: start.toISOString(), clientPackageId, repeat, times } });
  if (f("waitlistId")) {
    await db.waitlistEntry.updateMany({ where: { id: f("waitlistId"), clinicId: me.clinic.id, clientId: client.id }, data: { status: "BOOKED", appointmentId: first.id } });
  }
  // Recorrência: mesmo dia da semana e horário, com o mesmo profissional; troca de sala se a de sempre estiver ocupada.
  const failed: string[] = [];
  let booked = 1;
  for (let k = 1; k < times; k++) {
    const d = addDays(date, 7 * repeat * k);
    const s = at(d, time);
    const label = `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    try {
      const [service, ctx] = await Promise.all([serviceInfo(me.clinic.id, base.serviceId), dayContext(me.clinic.id, d)]);
      if (!service) throw new SlotTaken("Serviço desativado.");
      const rooms = [roomId, ...roomsFor(service, ctx.rooms).map((r) => r.id).filter((r) => r !== roomId)];
      const room = rooms.find((r) => !conflictFor(service, { start: s, professionalId: base.professionalId, roomId: r }, ctx));
      if (!room) throw new SlotTaken(conflictFor(service, { start: s, professionalId: base.professionalId, roomId }, ctx) ?? "Nenhuma sala livre.");
      const appt = await bookAppointment({ ...base, roomId: room, date: d, start: s });
      await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "create", entity: "Appointment", entityId: appt.id, metadata: { start: s.toISOString(), seriesOf: first.id } });
      booked++;
    } catch (e) {
      if (!(e instanceof SlotTaken)) throw e;
      failed.push(`${label} (${e.message})`);
    }
  }
  revalidatePath("/agenda");
  const extra = times > 1 ? `&serie=${booked}-${times}${failed.length ? `&falhas=${encodeURIComponent(failed.join("; ").slice(0, 600))}` : ""}` : "";
  redirect(`/agenda/${first.id}?novo=1${extra}`);
}

export async function changeStatus(formData: FormData) {
  const me = await getCurrentMember();
  if (!me) redirect("/sair");
  const access = await agendaAccess(me);
  if (!access) throw new Error("Sem permissão.");
  const id = String(formData.get("id"));
  const to = String(formData.get("status"));
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300) || null;
  const appt = await db.appointment.findFirst({ where: { id, clinicId: me.clinic.id }, select: { id: true, status: true, professionalId: true, startsAt: true } });
  if (!appt || !isStatus(to) || !isStatus(appt.status)) redirect("/agenda");
  if (access.scope === "own" && appt.professionalId !== access.professionalId) redirect("/agenda");
  if (!canMove(appt.status, to, access.scope)) redirect(`/agenda/${id}?erro=status`);
  await db.appointment.update({
    where: { id },
    data: { status: to, cancelReason: to === "CANCELED" ? reason : undefined, events: { create: { kind: "STATUS", status: to, note: reason, userId: me.user.id } } },
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "status", entity: "Appointment", entityId: id, metadata: { from: appt.status, to } });
  revalidatePath("/agenda");
  let extra = "";
  if ((to === "CANCELED" || to === "NO_SHOW") && appt.startsAt > new Date()) extra = await freedSlot(me.clinic.id, appt.startsAt, appt.professionalId);
  redirect(`/agenda/${id}?status=${encodeURIComponent(STATUS_LABELS[to])}${extra}`);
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

/**
 * Horário que vagou (cancelamento, falta antecipada ou remarcação): procura quem da lista de espera cabe.
 * Com o modelo "horário disponível" aprovado, já avisa o primeiro da fila pelo WhatsApp.
 * Devolve parâmetros de URL para a tela mostrar o resultado.
 */
async function freedSlot(clinicId: string, start: Date, professionalId: string) {
  const fits = await waitlistFor(clinicId, { start, professionalId });
  if (!fits.length) return "";
  const first = fits.find((f) => f.status === "WAITING");
  let notified = "";
  if (first) {
    const clinic = await db.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { name: true } });
    const res = await notifyClient(clinicId, first.client.phone, "horario_disponivel", [first.client.name.split(" ")[0], first.service.name.toLowerCase(), clinic.name, whenText(start)]);
    if (res.sent) {
      await db.waitlistEntry.update({ where: { id: first.id }, data: { status: "NOTIFIED", notifiedAt: new Date() } });
      notified = `&avisado=${encodeURIComponent(first.client.name)}`;
    }
  }
  return `&vaga=${encodeURIComponent(start.toISOString())}&vp=${professionalId}&espera=${fits.length}${notified}`;
}

async function sendReschedule(clinicId: string, updated: { startsAt: Date; client: { name: string; phone: string | null }; service: { name: string } }): Promise<NotifyResult> {
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { name: true } });
  return notifyClient(clinicId, updated.client.phone, "confirmacao_agendamento", [updated.client.name.split(" ")[0], updated.service.name.toLowerCase(), clinic.name, whenText(updated.startsAt)]);
}

/** Remarcação pela tela do agendamento (horário sugerido ou digitado). */
export async function rescheduleAppointment(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await desk();
  const f = (k: string) => String(formData.get(k) ?? "").trim();
  const values = { manualTime: f("manualTime"), manualProfessional: f("manualProfessional") };
  const id = f("id");
  const date = f("date");
  const [slotTime, slotProfessional, slotRoom] = f("slot").split("|");
  const time = values.manualTime || slotTime || "";
  if (!DATE.test(date) || !TIME.test(time)) return { message: "Escolha um horário livre ou digite o novo horário.", values };
  const start = at(date, time);
  if (start.getTime() < Date.now() - 5 * 60000) return { message: "Esse horário já passou.", values };
  let result;
  try {
    result = await moveAppointment({
      clinicId: me.clinic.id,
      id,
      date,
      start,
      professionalId: values.manualTime ? values.manualProfessional : slotProfessional,
      roomId: values.manualTime ? null : slotRoom,
      userId: me.user.id,
    });
  } catch (e) {
    if (e instanceof SlotTaken) return { message: `Horário indisponível: ${e.message}`, values };
    throw e;
  }
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "reschedule", entity: "Appointment", entityId: id, metadata: { from: result.before.start.toISOString(), to: start.toISOString() } });
  const notice = await sendReschedule(me.clinic.id, result.updated);
  const extra = result.before.start > new Date() ? await freedSlot(me.clinic.id, result.before.start, result.before.professionalId) : "";
  revalidatePath("/agenda");
  redirect(`/agenda/${id}?remarcado=1&aviso=${notice.sent ? "enviado" : encodeURIComponent(notice.reason)}${extra}`);
}

/** Remarcação arrastando o cartão na agenda do dia. */
export async function dragMove(id: string, date: string, time: string, professionalId: string): Promise<{ ok: boolean; message: string; link?: string | null; waitlist?: string }> {
  const me = await desk();
  if (!DATE.test(date) || !TIME.test(time)) return { ok: false, message: "Horário inválido." };
  const start = at(date, time);
  if (start.getTime() < Date.now() - 5 * 60000) return { ok: false, message: "Esse horário já passou." };
  let result;
  try {
    result = await moveAppointment({ clinicId: me.clinic.id, id, date, start, professionalId, userId: me.user.id });
  } catch (e) {
    if (e instanceof SlotTaken) return { ok: false, message: `Não deu para mover: ${e.message}` };
    throw e;
  }
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "reschedule", entity: "Appointment", entityId: id, metadata: { from: result.before.start.toISOString(), to: start.toISOString(), via: "drag" } });
  const notice = await sendReschedule(me.clinic.id, result.updated);
  const extra = result.before.start > new Date() ? await freedSlot(me.clinic.id, result.before.start, result.before.professionalId) : "";
  revalidatePath("/agenda");
  const who = result.updated.client.name;
  return {
    ok: true,
    message: `${who} remarcado(a) para ${whenText(start)}. ${notice.sent ? "Cliente avisado(a) pelo WhatsApp." : `Aviso não enviado: ${notice.reason}`}`,
    link: notice.sent ? null : notice.link,
    waitlist: extra ? `/agenda/espera?${extra.slice(1)}` : undefined,
  };
}

/** Registro do atendimento: só quem vê dados sensíveis, e o profissional só nos próprios atendimentos. */
export async function saveAttendance(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "clients:sensitive")) throw new Error("Sem permissão para registrar atendimento.");
  const access = await agendaAccess(me);
  const f = (k: string) => String(formData.get(k) ?? "");
  const values = { procedure: f("procedure"), products: f("products"), notes: f("notes") };
  const appt = await db.appointment.findFirst({ where: { id: f("id"), clinicId: me.clinic.id }, select: { id: true, status: true, professionalId: true } });
  if (!appt || !access || (access.scope === "own" && appt.professionalId !== access.professionalId)) return { message: "Agendamento não encontrado.", values };
  if (appt.status !== "IN_PROGRESS" && appt.status !== "DONE") return { message: "Registre o atendimento depois de iniciá-lo.", values };
  const procedure = values.procedure.trim();
  if (procedure.length < 3) return { errors: { procedure: ["Descreva o procedimento feito."] }, values };
  const data = { procedure: procedure.slice(0, 4000), products: parseProducts(values.products), notes: values.notes.trim().slice(0, 4000) || null, recordedById: me.user.id };
  await db.attendanceRecord.upsert({ where: { appointmentId: appt.id }, update: data, create: { ...data, appointmentId: appt.id } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "save", entity: "AttendanceRecord", entityId: appt.id });
  revalidatePath(`/agenda/${appt.id}`);
  return { ok: true, message: "Registro do atendimento salvo.", values };
}

/** Coloca o cliente na lista de espera. */
export async function addToWaitlist(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await desk();
  const f = (k: string) => String(formData.get(k) ?? "").trim();
  const values = Object.fromEntries(["clientId", "serviceId", "professionalId", "fromDate", "toDate", "period", "notes"].map((k) => [k, f(k)]));
  const errors: Record<string, string[]> = {};
  const [client, service] = await Promise.all([
    db.client.findFirst({ where: { id: values.clientId, clinicId: me.clinic.id }, select: { id: true } }),
    db.service.findFirst({ where: { id: values.serviceId, clinicId: me.clinic.id, active: true }, select: { id: true } }),
  ]);
  if (!client) errors.clientId = ["Escolha o cliente."];
  if (!service) errors.serviceId = ["Escolha o serviço."];
  if (values.professionalId && !(await db.professional.count({ where: { id: values.professionalId, clinicId: me.clinic.id } }))) errors.professionalId = ["Profissional inválido."];
  if (!DATE.test(values.fromDate)) errors.fromDate = ["Informe a partir de quando."];
  if (!DATE.test(values.toDate)) errors.toDate = ["Informe até quando."];
  else if (values.toDate < values.fromDate) errors.toDate = ["O fim precisa ser depois do início."];
  if (!(values.period in PERIODS)) errors.period = ["Escolha o turno."];
  if (Object.keys(errors).length) return { errors, values };
  const entry = await db.waitlistEntry.create({
    data: {
      clinicId: me.clinic.id,
      clientId: values.clientId,
      serviceId: values.serviceId,
      professionalId: values.professionalId || null,
      fromDate: new Date(`${values.fromDate}T00:00:00Z`),
      toDate: new Date(`${values.toDate}T00:00:00Z`),
      period: values.period,
      notes: values.notes.slice(0, 300) || null,
      createdById: me.user.id,
    },
    select: { id: true },
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "create", entity: "WaitlistEntry", entityId: entry.id });
  revalidatePath("/agenda/espera");
  redirect("/agenda/espera?incluido=1");
}

export async function setWaitlistStatus(formData: FormData) {
  const me = await desk();
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  if (!["WAITING", "NOTIFIED", "REMOVED"].includes(status)) return;
  await db.waitlistEntry.updateMany({ where: { id, clinicId: me.clinic.id }, data: { status, notifiedAt: status === "NOTIFIED" ? new Date() : undefined } });
  revalidatePath("/agenda/espera");
}
