import { describe, expect, it } from "vitest";
import { addDays, dayRange, formatHours, localDate, nextKind, scheduledMinutes, weekStart, workedMinutes } from "../time-clock";
import { bestMatch, distance, parseDescriptors, samplesAreConsistent } from "../face/match";
import { isFrontal, turnDone, yaw } from "../face/liveness";

const t = (hhmm: string) => new Date(`2026-11-30T${hhmm}:00-03:00`);

describe("sequência do ponto", () => {
  it("segue entrada, almoço, volta e saída", () => {
    expect(nextKind([], true)).toBe("IN");
    expect(nextKind(["IN"], true)).toBe("BREAK_START");
    expect(nextKind(["IN", "BREAK_START"], true)).toBe("BREAK_END");
    expect(nextKind(["IN", "BREAK_START", "BREAK_END"], true)).toBe("OUT");
    expect(nextKind(["IN", "BREAK_START", "BREAK_END", "OUT"], true)).toBe("IN");
    expect(nextKind(["IN"], false)).toBe("OUT");
    expect(nextKind(["IN", "OUT", "IN"], false)).toBe("OUT");
    expect(nextKind(["IN", "BREAK_START", "BREAK_END", "OUT", "IN"], true)).toBe("OUT"); // volta depois da saída
    expect(nextKind(["OUT", "IN"], true)).toBe("BREAK_START"); // saída manual antes não atrapalha
  });
  it("soma as horas trabalhadas, descontando o almoço", () => {
    const day = [
      { at: t("08:00"), kind: "IN" as const },
      { at: t("12:00"), kind: "BREAK_START" as const },
      { at: t("13:00"), kind: "BREAK_END" as const },
      { at: t("17:05"), kind: "OUT" as const },
    ];
    expect(workedMinutes(day)).toBe(485);
    expect(formatHours(485)).toBe("8h05");
    expect(workedMinutes(day.slice(0, 1), t("09:30"))).toBe(90);
    expect(workedMinutes(day.slice(0, 1))).toBe(0);
  });
  it("calcula a jornada prevista", () => {
    expect(scheduledMinutes({ startsAt: "08:00", endsAt: "18:00", lunchStart: "12:00", lunchEnd: "13:00" })).toBe(540);
    expect(scheduledMinutes(undefined)).toBe(0);
  });
  it("usa o dia de Brasília", () => {
    expect(localDate(new Date("2026-11-30T02:30:00Z"))).toBe("2026-11-29");
    expect(dayRange("2026-11-30").start.toISOString()).toBe("2026-11-30T03:00:00.000Z");
    expect(weekStart("2026-11-29")).toBe("2026-11-23"); // domingo → segunda anterior
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(addDays("2026-11-30", 6)).toBe("2026-12-06");
  });
});

const vec = (seed: number, scale = 0.08) => Array.from({ length: 128 }, (_, i) => Math.sin(seed * 1000 + i) * scale);
const near = (v: number[], d: number) => v.map((x, i) => (i === 0 ? x + d : x));

describe("reconhecimento facial", () => {
  const ana = vec(1);
  const bia = vec(2);
  it("valida o formato do descritor", () => {
    expect(parseDescriptors(JSON.stringify([ana]))).toHaveLength(1);
    expect(parseDescriptors(JSON.stringify([ana.slice(1)]))).toBeNull();
    expect(parseDescriptors("lixo")).toBeNull();
    expect(parseDescriptors(JSON.stringify([ana, ana]), 3)).toBeNull();
  });
  it("reconhece a pessoa certa e recusa quem não está cadastrado", () => {
    expect(distance(ana, bia)).toBeGreaterThan(0.5);
    const templates = [
      { professionalId: "ana", samples: [ana] },
      { professionalId: "bia", samples: [bia] },
    ];
    expect(bestMatch(near(ana, 0.2), templates)).toMatchObject({ ok: true, professionalId: "ana" });
    expect(bestMatch(vec(3), templates)).toMatchObject({ ok: false, reason: "no-match" });
    expect(bestMatch(ana, [])).toMatchObject({ ok: false, reason: "no-templates" });
  });
  it("recusa quando dois cadastros ficam parecidos demais", () => {
    const templates = [
      { professionalId: "ana", samples: [ana] },
      { professionalId: "gêmea", samples: [near(ana, 0.05)] },
    ];
    expect(bestMatch(near(ana, 0.02), templates)).toMatchObject({ ok: false, reason: "ambiguous" });
  });
  it("exige que as amostras do cadastro sejam da mesma pessoa", () => {
    expect(samplesAreConsistent([ana, near(ana, 0.1)])).toBe(true);
    expect(samplesAreConsistent([ana, bia])).toBe(false);
  });
});

describe("prova de vida", () => {
  const face = (noseX: number) => {
    const p = Array.from({ length: 68 }, () => ({ x: 0, y: 0 }));
    p[36] = { x: 100, y: 100 };
    p[45] = { x: 200, y: 100 };
    p[30] = { x: noseX, y: 150 };
    return p;
  };
  it("mede o giro do rosto pelo nariz", () => {
    expect(isFrontal(yaw(face(150)))).toBe(true);
    expect(turnDone(yaw(face(125)), "right")).toBe(true);
    expect(turnDone(yaw(face(125)), "left")).toBe(false);
    expect(turnDone(yaw(face(175)), "left")).toBe(true);
  });
});
