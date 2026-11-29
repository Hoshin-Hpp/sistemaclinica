import "server-only";
import { db } from "./db";
import { dayRange, DUPLICATE_WINDOW_MS, localDate, nextKind, type Kind } from "./time-clock";
import type { TimeEntrySource } from "@/generated/prisma/client";

/** Registra a próxima marcação do dia para o profissional, evitando marcação em dobro. */
export async function punch(input: {
  clinicId: string;
  professionalId: string;
  source: TimeEntrySource;
  faceDistance?: number;
  latitude?: number;
  longitude?: number;
  accuracyM?: number;
  createdById?: string;
}) {
  const now = new Date();
  const { start, end } = dayRange(localDate(now));
  const [today, schedule] = await Promise.all([
    db.timeEntry.findMany({ where: { professionalId: input.professionalId, at: { gte: start, lt: end } }, orderBy: { at: "asc" }, select: { at: true, kind: true } }),
    db.workSchedule.findFirst({
      where: { professionalId: input.professionalId, weekday: new Date(`${localDate(now)}T12:00:00Z`).getUTCDay() },
      select: { lunchStart: true },
    }),
  ]);
  const last = today.at(-1);
  if (last && now.getTime() - last.at.getTime() < DUPLICATE_WINDOW_MS) {
    return { duplicate: true as const, entry: last };
  }
  const kind: Kind = nextKind(
    today.map((e) => e.kind),
    !!schedule?.lunchStart,
  );
  const entry = await db.timeEntry.create({
    data: { ...input, at: now, kind },
    select: { at: true, kind: true, id: true },
  });
  return { duplicate: false as const, entry };
}

/** O cadastro de profissional ligado ao usuário logado, se houver. */
export function ownProfessional(clinicId: string, userId: string) {
  return db.professional.findFirst({
    where: { clinicId, active: true, membership: { userId, active: true } },
    select: { id: true, name: true, faceConsentAt: true, face: { select: { updatedAt: true } } },
  });
}
