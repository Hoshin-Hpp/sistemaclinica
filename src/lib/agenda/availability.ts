// Horários livres e conflitos da agenda (RF-AGE-02 e RF-AGE-03). Sem dependências de servidor.
// Cruza horário da unidade, feriados, jornada do profissional (com almoço), bloqueios,
// capacidade da sala e quantidade de equipamento na sala.

export const OFFSET = "-03:00";
export const SLOT_STEP_MIN = 15;

/** Status que ocupam a agenda. Cancelado e falta liberam o horário. */
export const BLOCKING_STATUSES = ["REQUESTED", "CONFIRMED", "ARRIVED", "IN_PROGRESS", "DONE"] as const;

export type Interval = { start: Date; end: Date };
export type DaySchedule = { startsAt: string; endsAt: string; lunchStart: string | null; lunchEnd: string | null };

export type ServiceInfo = {
  id: string;
  durationMin: number;
  prepMin: number;
  /** Salas que comportam o serviço; vazio = qualquer sala. */
  roomIds: string[];
  equipmentIds: string[];
  /** Profissionais habilitados. */
  professionalIds: string[];
};

export type ProfessionalInfo = { id: string; name: string; schedule: DaySchedule | null };
export type RoomInfo = { id: string; name: string; unitId: string; capacity: number; equipment: Record<string, number> };

export type BusyAppointment = {
  id: string;
  professionalId: string;
  roomId: string;
  start: Date;
  /** Fim já com o preparo da sala. */
  busyUntil: Date;
  equipmentIds: string[];
};
export type Block = { professionalId: string | null; roomId: string | null; start: Date; end: Date };

export type DayContext = {
  date: string;
  /** Horário de cada unidade nesse dia da semana (sem a unidade = fechada). */
  unitHours: Record<string, { opensAt: string; closesAt: string }>;
  /** Unidades fechadas nesse dia (feriado ou dia fechado). */
  closedUnits: string[];
  professionals: ProfessionalInfo[];
  rooms: RoomInfo[];
  appointments: BusyAppointment[];
  blocks: Block[];
};

export function at(date: string, hhmm: string) {
  return new Date(`${date}T${hhmm}:00${OFFSET}`);
}

export function weekday(date: string) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;
const inside = (a: Interval, outer: Interval) => a.start >= outer.start && a.end <= outer.end;
const addMin = (d: Date, min: number) => new Date(d.getTime() + min * 60000);

/** Quantos agendamentos se sobrepõem a algum instante do intervalo, no pior momento. */
function peakOverlap(list: Interval[], span: Interval) {
  const events: [number, number][] = [];
  for (const i of list) {
    if (!overlaps(i, span)) continue;
    events.push([Math.max(i.start.getTime(), span.start.getTime()), 1], [Math.min(i.end.getTime(), span.end.getTime()), -1]);
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0;
  let peak = 0;
  for (const [, d] of events) {
    cur += d;
    peak = Math.max(peak, cur);
  }
  return peak;
}

export type Candidate = { start: Date; professionalId: string; roomId: string; ignoreAppointmentId?: string };

/**
 * Motivo para o horário não servir, ou null se estiver livre.
 * O intervalo ocupado vai do início até o fim do serviço mais o preparo da sala.
 */
export function conflictFor(service: ServiceInfo, c: Candidate, ctx: DayContext): string | null {
  const work: Interval = { start: c.start, end: addMin(c.start, service.durationMin) };
  const busy: Interval = { start: c.start, end: addMin(work.end, service.prepMin) };
  const prof = ctx.professionals.find((p) => p.id === c.professionalId);
  const room = ctx.rooms.find((r) => r.id === c.roomId);
  if (!prof) return "Profissional não encontrado.";
  if (!room) return "Sala não encontrada.";
  if (!service.professionalIds.includes(prof.id)) return `${prof.name} não faz este serviço.`;
  if (service.roomIds.length && !service.roomIds.includes(room.id)) return `A sala ${room.name} não comporta este serviço.`;
  const missingEq = service.equipmentIds.filter((e) => !(room.equipment[e] > 0));
  if (missingEq.length) return `A sala ${room.name} não tem o equipamento do serviço.`;

  if (ctx.closedUnits.includes(room.unitId)) return "A clínica está fechada neste dia.";
  const hours = ctx.unitHours[room.unitId];
  if (!hours) return "A clínica não abre neste dia da semana.";
  if (!inside(work, { start: at(ctx.date, hours.opensAt), end: at(ctx.date, hours.closesAt) })) return `Fora do horário da clínica (${hours.opensAt} às ${hours.closesAt}).`;

  if (!prof.schedule) return `${prof.name} não trabalha neste dia.`;
  const s = prof.schedule;
  if (!inside(work, { start: at(ctx.date, s.startsAt), end: at(ctx.date, s.endsAt) })) return `Fora da jornada de ${prof.name} (${s.startsAt} às ${s.endsAt}).`;
  if (s.lunchStart && s.lunchEnd && overlaps(work, { start: at(ctx.date, s.lunchStart), end: at(ctx.date, s.lunchEnd) })) return `Cai no almoço de ${prof.name}.`;

  for (const b of ctx.blocks) {
    if (!overlaps(busy, b)) continue;
    if (b.professionalId === prof.id) return `${prof.name} está com a agenda bloqueada neste horário.`;
    if (b.roomId === room.id) return `A sala ${room.name} está bloqueada neste horário.`;
  }

  const others = ctx.appointments.filter((a) => a.id !== c.ignoreAppointmentId);
  if (others.some((a) => a.professionalId === prof.id && overlaps(busy, { start: a.start, end: a.busyUntil }))) return `${prof.name} já tem atendimento neste horário.`;
  const inRoom = others.filter((a) => a.roomId === room.id).map((a) => ({ ...a, end: a.busyUntil }));
  if (peakOverlap(inRoom, busy) >= room.capacity) return `A sala ${room.name} está ocupada neste horário.`;
  for (const e of service.equipmentIds) {
    const using = inRoom.filter((a) => a.equipmentIds.includes(e));
    if (peakOverlap(using, busy) >= room.equipment[e]) return `O equipamento da sala ${room.name} já está em uso neste horário.`;
  }
  return null;
}

/** Salas onde o serviço pode acontecer, na ordem de preferência (as indicadas no serviço primeiro). */
export function roomsFor(service: ServiceInfo, rooms: RoomInfo[]) {
  return rooms.filter((r) => (!service.roomIds.length || service.roomIds.includes(r.id)) && service.equipmentIds.every((e) => r.equipment[e] > 0));
}

export type Slot = { start: Date; options: { professionalId: string; roomId: string }[] };

/**
 * Horários livres do dia, de 15 em 15 minutos. Para cada horário, os profissionais livres
 * (cada um com a primeira sala livre). `professionalId` limita a um profissional.
 */
export function freeSlots(service: ServiceInfo, ctx: DayContext, opts: { professionalId?: string; notBefore?: Date } = {}): Slot[] {
  const pros = ctx.professionals.filter((p) => service.professionalIds.includes(p.id) && p.schedule && (!opts.professionalId || p.id === opts.professionalId));
  const rooms = roomsFor(service, ctx.rooms);
  if (!pros.length || !rooms.length) return [];
  const opens = Object.values(ctx.unitHours).map((h) => h.opensAt).sort()[0];
  const closes = Object.values(ctx.unitHours).map((h) => h.closesAt).sort().at(-1);
  if (!opens || !closes) return [];
  const slots: Slot[] = [];
  for (let t = at(ctx.date, opens); addMin(t, service.durationMin) <= at(ctx.date, closes); t = addMin(t, SLOT_STEP_MIN)) {
    if (opts.notBefore && t < opts.notBefore) continue;
    const options: Slot["options"] = [];
    for (const p of pros) {
      const room = rooms.find((r) => !conflictFor(service, { start: t, professionalId: p.id, roomId: r.id }, ctx));
      if (room) options.push({ professionalId: p.id, roomId: room.id });
    }
    if (options.length) slots.push({ start: t, options });
  }
  return slots;
}
