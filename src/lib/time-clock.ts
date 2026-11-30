// Regras do ponto: sequência das marcações do dia e horas trabalhadas.

export type Kind = "IN" | "BREAK_START" | "BREAK_END" | "OUT";

export const KIND_LABELS: Record<Kind, string> = {
  IN: "Entrada",
  BREAK_START: "Saída para almoço",
  BREAK_END: "Volta do almoço",
  OUT: "Saída",
};

/** Fuso da clínica. Por enquanto fixo em Brasília (sem horário de verão desde 2019). */
export const CLINIC_TZ = "America/Sao_Paulo";
const OFFSET = "-03:00";

/** Intervalo mínimo entre duas marcações da mesma pessoa, para não registrar em dobro. */
export const DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

/** "2026-11-29" do dia em Brasília para um instante. */
export function localDate(at: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: CLINIC_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Começo e fim (exclusivo) de um dia "AAAA-MM-DD" em Brasília. */
export function dayRange(date: string) {
  const start = new Date(`${date}T00:00:00${OFFSET}`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Segunda-feira da semana de um dia. */
export function weekStart(date: string) {
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

export function formatTime(at: Date) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TZ, hour: "2-digit", minute: "2-digit" }).format(at);
}

/**
 * Próxima marcação do dia, a partir da última (assim um lançamento manual no meio não
 * bagunça a sequência). Com almoço na jornada: entrada, saída para almoço, volta, saída.
 * Sem almoço, ou depois do almoço já feito: entrada e saída.
 */
export function nextKind(today: Kind[], hasLunch: boolean): Kind {
  const last = today.at(-1);
  if (!last || last === "OUT") return "IN";
  if (last === "BREAK_START") return "BREAK_END";
  if (last === "BREAK_END") return "OUT";
  return hasLunch && !today.includes("BREAK_START") ? "BREAK_START" : "OUT";
}

const OPENS: Kind[] = ["IN", "BREAK_END"];

/**
 * Minutos trabalhados num dia: soma os trechos entre uma marcação que abre (entrada, volta)
 * e a seguinte que fecha (saída, saída para almoço). Um trecho aberto conta até `now`, se informado.
 */
export function workedMinutes(entries: { at: Date; kind: Kind }[], now?: Date) {
  const sorted = [...entries].sort((a, b) => a.at.getTime() - b.at.getTime());
  let total = 0;
  let openedAt: Date | null = null;
  for (const e of sorted) {
    if (OPENS.includes(e.kind)) openedAt ??= e.at;
    else if (openedAt) {
      total += e.at.getTime() - openedAt.getTime();
      openedAt = null;
    }
  }
  if (openedAt && now && now > openedAt) total += now.getTime() - openedAt.getTime();
  return Math.round(total / 60000);
}

/** 485 → "8h05" */
export function formatHours(min: number) {
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
}

/** Minutos previstos na jornada de um dia ("08:00"-"18:00" menos o almoço). */
export function scheduledMinutes(s: { startsAt: string; endsAt: string; lunchStart: string | null; lunchEnd: string | null } | undefined) {
  if (!s) return 0;
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const lunch = s.lunchStart && s.lunchEnd ? m(s.lunchEnd) - m(s.lunchStart) : 0;
  return m(s.endsAt) - m(s.startsAt) - lunch;
}
