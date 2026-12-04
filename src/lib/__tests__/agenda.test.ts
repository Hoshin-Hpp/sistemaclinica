import { describe, expect, it } from "vitest";
import { at, conflictFor, freeSlots, weekday, type DayContext, type ServiceInfo } from "../agenda/availability";
import { actionLabel, canMove, nextStatuses } from "../agenda/status";

const D = "2026-12-07"; // segunda-feira
const svc: ServiceInfo = { id: "s1", durationMin: 60, prepMin: 15, roomIds: [], equipmentIds: [], professionalIds: ["p1", "p2"] };
const base = (): DayContext => ({
  date: D,
  unitHours: { u1: { opensAt: "09:00", closesAt: "18:00" } },
  closedUnits: [],
  professionals: [
    { id: "p1", name: "Dani", schedule: { startsAt: "09:00", endsAt: "17:00", lunchStart: "12:00", lunchEnd: "13:00" } },
    { id: "p2", name: "Bia", schedule: { startsAt: "13:00", endsAt: "18:00", lunchStart: null, lunchEnd: null } },
  ],
  rooms: [
    { id: "r1", name: "Sala 1", unitId: "u1", capacity: 1, equipment: { laser: 1 } },
    { id: "r2", name: "Sala 2", unitId: "u1", capacity: 2, equipment: {} },
  ],
  appointments: [],
  blocks: [],
});
const c = (hhmm: string, professionalId = "p1", roomId = "r1") => ({ start: at(D, hhmm), professionalId, roomId });

describe("conflitos", () => {
  it("dia da semana e horário em Brasília", () => {
    expect(weekday(D)).toBe(1);
    expect(at(D, "09:00").toISOString()).toBe("2026-12-07T12:00:00.000Z");
  });
  it("horário livre não tem conflito", () => {
    expect(conflictFor(svc, c("09:00"), base())).toBeNull();
  });
  it("respeita horário da clínica, jornada e almoço", () => {
    expect(conflictFor(svc, c("08:00"), base())).toMatch(/horário da clínica/);
    expect(conflictFor(svc, c("16:30"), base())).toMatch(/jornada de Dani/);
    expect(conflictFor(svc, c("11:30"), base())).toMatch(/almoço/);
    expect(conflictFor(svc, c("10:00", "p2"), base())).toMatch(/jornada de Bia/);
  });
  it("feriado e dia sem horário", () => {
    expect(conflictFor(svc, c("09:00"), { ...base(), closedUnits: ["u1"] })).toMatch(/fechada/);
    expect(conflictFor(svc, c("09:00"), { ...base(), unitHours: {} })).toMatch(/não abre/);
  });
  it("profissional e sala habilitados", () => {
    expect(conflictFor({ ...svc, professionalIds: ["p2"] }, c("13:00"), base())).toMatch(/não faz/);
    expect(conflictFor({ ...svc, roomIds: ["r2"] }, c("09:00"), base())).toMatch(/não comporta/);
    expect(conflictFor({ ...svc, equipmentIds: ["laser"] }, c("09:00", "p1", "r2"), base())).toMatch(/equipamento/);
  });
  it("preparo da sala ocupa o profissional e a sala depois do atendimento", () => {
    const ctx = base();
    ctx.appointments = [{ id: "a1", professionalId: "p1", roomId: "r1", start: at(D, "09:00"), busyUntil: at(D, "10:15"), equipmentIds: [] }];
    expect(conflictFor(svc, c("10:00"), ctx)).toMatch(/Dani já tem/);
    expect(conflictFor(svc, c("10:00", "p2", "r1"), { ...ctx, professionals: [ctx.professionals[0], { ...ctx.professionals[1], schedule: { startsAt: "09:00", endsAt: "18:00", lunchStart: null, lunchEnd: null } }] })).toMatch(/Sala 1 está ocupada/);
    expect(conflictFor(svc, c("10:15"), ctx)).toBeNull();
    expect(conflictFor(svc, { ...c("10:00"), ignoreAppointmentId: "a1" }, ctx)).toBeNull();
  });
  it("sala com capacidade 2 aceita dois ao mesmo tempo, não três", () => {
    const ctx = base();
    const all = { startsAt: "09:00", endsAt: "18:00", lunchStart: null, lunchEnd: null };
    ctx.professionals = [{ id: "p1", name: "Dani", schedule: all }, { id: "p2", name: "Bia", schedule: all }, { id: "p3", name: "Lia", schedule: all }];
    const s = { ...svc, professionalIds: ["p1", "p2", "p3"] };
    ctx.appointments = [{ id: "a1", professionalId: "p1", roomId: "r2", start: at(D, "09:00"), busyUntil: at(D, "10:00"), equipmentIds: [] }];
    expect(conflictFor(s, c("09:30", "p2", "r2"), ctx)).toBeNull();
    ctx.appointments.push({ id: "a2", professionalId: "p2", roomId: "r2", start: at(D, "09:30"), busyUntil: at(D, "10:30"), equipmentIds: [] });
    expect(conflictFor(s, c("09:45", "p3", "r2"), ctx)).toMatch(/ocupada/);
    expect(conflictFor(s, c("10:00", "p3", "r2"), ctx)).toBeNull();
  });
  it("bloqueios de profissional e de sala", () => {
    const ctx = base();
    ctx.blocks = [{ professionalId: "p1", roomId: null, start: at(D, "14:00"), end: at(D, "16:00") }, { professionalId: null, roomId: "r1", start: at(D, "09:00"), end: at(D, "10:00") }];
    expect(conflictFor(svc, c("14:30", "p1", "r2"), ctx)).toMatch(/bloqueada/);
    expect(conflictFor(svc, c("09:00", "p1", "r1"), ctx)).toMatch(/Sala 1 está bloqueada/);
    expect(conflictFor(svc, c("09:00", "p1", "r2"), ctx)).toBeNull();
  });
});

describe("horários livres", () => {
  it("cruza as jornadas e escolhe uma sala livre", () => {
    const ctx = base();
    ctx.appointments = [{ id: "a1", professionalId: "p1", roomId: "r1", start: at(D, "09:00"), busyUntil: at(D, "10:15"), equipmentIds: [] }];
    const slots = freeSlots(svc, ctx);
    const hm = (d: Date) => d.toISOString().slice(11, 16);
    expect(hm(slots[0].start)).toBe("13:15"); // 10:15 UTC-3 = 13:15Z
    expect(slots[0].options).toEqual([{ professionalId: "p1", roomId: "r1" }]);
    const noon = slots.find((s) => s.start.getTime() === at(D, "13:00").getTime());
    expect(noon?.options.map((o) => o.professionalId)).toEqual(["p1", "p2"]);
    expect(slots.some((s) => s.start.getTime() === at(D, "11:30").getTime())).toBe(false);
    expect(slots.at(-1)?.start.getTime()).toBe(at(D, "17:00").getTime());
  });
  it("filtra por profissional e não oferece horário que já passou", () => {
    const slots = freeSlots(svc, base(), { professionalId: "p2", notBefore: at(D, "15:00") });
    expect(slots.every((s) => s.options.every((o) => o.professionalId === "p2"))).toBe(true);
    expect(slots[0].start.getTime()).toBe(at(D, "15:00").getTime());
  });
  it("sem profissional habilitado não há horários", () => {
    expect(freeSlots({ ...svc, professionalIds: [] }, base())).toEqual([]);
  });
});

describe("status", () => {
  it("recepção conduz tudo; profissional só chegada, início e fim", () => {
    expect(nextStatuses("CONFIRMED", "all")).toEqual(["ARRIVED", "NO_SHOW", "CANCELED"]);
    expect(nextStatuses("CONFIRMED", "own")).toEqual(["ARRIVED"]);
    expect(canMove("ARRIVED", "IN_PROGRESS", "own")).toBe(true);
    expect(canMove("CONFIRMED", "CANCELED", "own")).toBe(false);
    expect(nextStatuses("CANCELED", "all")).toEqual([]);
    expect(actionLabel("DONE", "IN_PROGRESS")).toBe("Reabrir atendimento");
    expect(actionLabel("ARRIVED", "IN_PROGRESS")).toBe("Iniciar atendimento");
  });
});

import { candidates, parseProducts, periodOf } from "../agenda/waitlist";

describe("lista de espera", () => {
  const e = (id: string, patch: Partial<Parameters<typeof candidates>[0][number]> = {}) => ({
    id,
    serviceId: "s1",
    professionalId: null,
    fromDate: "2026-12-01",
    toDate: "2026-12-10",
    period: "ANY",
    createdAt: new Date(`2026-11-0${id.length}T10:00:00Z`),
    ...patch,
  });
  it("turno pela hora", () => {
    expect([periodOf("09:00"), periodOf("12:00"), periodOf("18:30")]).toEqual(["MORNING", "AFTERNOON", "EVENING"]);
  });
  it("filtra por dia, turno e profissional, em ordem de chegada", () => {
    const list = [e("bb"), e("a"), e("ccc", { period: "AFTERNOON" }), e("dddd", { professionalId: "p2" }), e("eeeee", { toDate: "2026-12-05" })];
    expect(candidates(list, { date: "2026-12-07", time: "09:00", professionalId: "p1" }).map((x) => x.id)).toEqual(["a", "bb"]);
    expect(candidates(list, { date: "2026-12-07", time: "14:00", professionalId: "p2" }).map((x) => x.id)).toEqual(["a", "bb", "ccc", "dddd"]);
  });
  it("produtos usados, um por linha", () => {
    expect(parseProducts("Ácido hialurônico - 1 ml\nLuvas x 2\n\nMáscara calmante")).toEqual([
      { name: "Ácido hialurônico", quantity: "1 ml" },
      { name: "Luvas", quantity: "2" },
      { name: "Máscara calmante", quantity: "" },
    ]);
  });
});
