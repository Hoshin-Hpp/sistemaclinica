import "server-only";
import { db } from "../db";
import { can, type Role } from "../permissions";
import type { Prisma } from "@/generated/prisma/client";
import { at, BLOCKING_STATUSES, conflictFor, weekday, type DayContext, type ServiceInfo } from "./availability";

type Tx = Prisma.TransactionClient;

export async function serviceInfo(clinicId: string, serviceId: string, client: Tx = db): Promise<(ServiceInfo & { name: string; price: number }) | null> {
  const s = await client.service.findFirst({
    where: { id: serviceId, clinicId, active: true },
    select: {
      id: true,
      name: true,
      price: true,
      durationMin: true,
      prepMin: true,
      rooms: { select: { roomId: true } },
      equipment: { select: { equipmentId: true } },
      professionals: { where: { professional: { active: true } }, select: { professionalId: true, price: true } },
    },
  });
  if (!s) return null;
  return {
    id: s.id,
    name: s.name,
    price: Number(s.price),
    durationMin: s.durationMin,
    prepMin: s.prepMin,
    roomIds: s.rooms.map((r) => r.roomId),
    equipmentIds: s.equipment.map((e) => e.equipmentId),
    professionalIds: s.professionals.map((p) => p.professionalId),
  };
}

/** Preço do serviço para o profissional (preço próprio, se houver). */
export async function priceFor(serviceId: string, professionalId: string, client: Tx = db) {
  const link = await client.serviceProfessional.findUnique({ where: { serviceId_professionalId: { serviceId, professionalId } }, select: { price: true, service: { select: { price: true } } } });
  return link ? Number(link.price ?? link.service.price) : null;
}

/** Tudo o que o cálculo de horários precisa para um dia. */
export async function dayContext(clinicId: string, date: string, client: Tx = db): Promise<DayContext> {
  const wd = weekday(date);
  const start = at(date, "00:00");
  const end = new Date(start.getTime() + 86400000);
  const [hours, closed, professionals, rooms, appointments, blocks] = await Promise.all([
    client.businessHours.findMany({ where: { clinicId, weekday: wd, unit: { active: true } }, select: { unitId: true, opensAt: true, closesAt: true } }),
    client.closedDay.findMany({ where: { clinicId, date: new Date(`${date}T00:00:00Z`) }, select: { unitId: true } }),
    client.professional.findMany({
      where: { clinicId, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, schedules: { where: { weekday: wd }, select: { startsAt: true, endsAt: true, lunchStart: true, lunchEnd: true } } },
    }),
    client.room.findMany({
      where: { clinicId, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, unitId: true, capacity: true, equipment: { select: { equipmentId: true, quantity: true } } },
    }),
    client.appointment.findMany({
      where: { clinicId, status: { in: [...BLOCKING_STATUSES] }, startsAt: { lt: end }, busyUntil: { gt: start } },
      select: { id: true, professionalId: true, roomId: true, startsAt: true, busyUntil: true, service: { select: { equipment: { select: { equipmentId: true } } } } },
    }),
    client.agendaBlock.findMany({ where: { clinicId, startsAt: { lt: end }, endsAt: { gt: start } }, select: { professionalId: true, roomId: true, startsAt: true, endsAt: true } }),
  ]);
  return {
    date,
    unitHours: Object.fromEntries(hours.map((h) => [h.unitId, { opensAt: h.opensAt, closesAt: h.closesAt }])),
    closedUnits: closed.map((c) => c.unitId),
    professionals: professionals.map((p) => ({ id: p.id, name: p.name, schedule: p.schedules[0] ?? null })),
    rooms: rooms.map((r) => ({ id: r.id, name: r.name, unitId: r.unitId, capacity: r.capacity, equipment: Object.fromEntries(r.equipment.map((e) => [e.equipmentId, e.quantity])) })),
    appointments: appointments.map((a) => ({
      id: a.id,
      professionalId: a.professionalId,
      roomId: a.roomId,
      start: a.startsAt,
      busyUntil: a.busyUntil,
      equipmentIds: a.service.equipment.map((e) => e.equipmentId),
    })),
    blocks: blocks.map((b) => ({ professionalId: b.professionalId, roomId: b.roomId, start: b.startsAt, end: b.endsAt })),
  };
}

export class SlotTaken extends Error {}

/**
 * Grava o agendamento conferindo o conflito dentro de uma transação travada por clínica,
 * para dois atendentes não reservarem o mesmo horário ao mesmo tempo.
 */
export async function bookAppointment(input: {
  clinicId: string;
  clientId: string;
  serviceId: string;
  professionalId: string;
  roomId: string;
  date: string;
  start: Date;
  status: "REQUESTED" | "CONFIRMED";
  source: string;
  notes: string | null;
  userId: string | null;
}) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"agenda:" + input.clinicId}))`;
    const service = await serviceInfo(input.clinicId, input.serviceId, tx);
    if (!service) throw new SlotTaken("Serviço não encontrado.");
    const ctx = await dayContext(input.clinicId, input.date, tx);
    const conflict = conflictFor(service, { start: input.start, professionalId: input.professionalId, roomId: input.roomId }, ctx);
    if (conflict) throw new SlotTaken(conflict);
    const price = (await priceFor(input.serviceId, input.professionalId, tx)) ?? service.price;
    const endsAt = new Date(input.start.getTime() + service.durationMin * 60000);
    return tx.appointment.create({
      data: {
        clinicId: input.clinicId,
        clientId: input.clientId,
        serviceId: input.serviceId,
        professionalId: input.professionalId,
        roomId: input.roomId,
        startsAt: input.start,
        endsAt,
        busyUntil: new Date(endsAt.getTime() + service.prepMin * 60000),
        status: input.status,
        price,
        source: input.source,
        notes: input.notes,
        createdById: input.userId,
        events: { create: { kind: "CREATED", status: input.status, userId: input.userId } },
      },
      select: { id: true },
    });
  });
}

/** O profissional ligado ao usuário (para quem só vê a própria agenda). */
export async function ownProfessionalId(clinicId: string, userId: string) {
  const p = await db.professional.findFirst({ where: { clinicId, membership: { userId } }, select: { id: true } });
  return p?.id ?? null;
}

export type AgendaAccess = { scope: "all" | "own"; professionalId: string | null };

/** Quem vê a agenda de todos (recepção, gerente, dono) ou só a própria (profissional). */
export async function agendaAccess(member: { role: Role; clinic: { id: string }; user: { id: string } }): Promise<AgendaAccess | null> {
  if (can(member.role, "agenda:all")) return { scope: "all", professionalId: null };
  if (can(member.role, "agenda:own")) return { scope: "own", professionalId: await ownProfessionalId(member.clinic.id, member.user.id) };
  return null;
}
