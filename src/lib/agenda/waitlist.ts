// Lista de espera (RF-AGE-05): quem pode querer um horário que vagou. Sem dependências de servidor.

export const PERIODS = { ANY: "Qualquer horário", MORNING: "Manhã (até 12h)", AFTERNOON: "Tarde (12h às 18h)", EVENING: "Noite (depois das 18h)" } as const;
export type Period = keyof typeof PERIODS;

export function periodOf(hhmm: string): Exclude<Period, "ANY"> {
  const h = Number(hhmm.slice(0, 2));
  return h < 12 ? "MORNING" : h < 18 ? "AFTERNOON" : "EVENING";
}

export type WaitEntry = { id: string; serviceId: string; professionalId: string | null; fromDate: string; toDate: string; period: string; createdAt: Date };

/**
 * Entradas que combinam com um horário vago: dia dentro do período pedido, turno certo e
 * profissional (ou qualquer um). Ordem de chegada na fila. A conferência fina (duração,
 * sala, equipamento) é feita depois com o cálculo de conflitos.
 */
export function candidates<T extends WaitEntry>(entries: T[], freed: { date: string; time: string; professionalId: string }): T[] {
  const period = periodOf(freed.time);
  return entries
    .filter((e) => e.fromDate <= freed.date && e.toDate >= freed.date && (e.period === "ANY" || e.period === period) && (!e.professionalId || e.professionalId === freed.professionalId))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** "Botox - 2\nLuvas" → [{ name: "Botox", quantity: "2" }, { name: "Luvas", quantity: "" }] */
export function parseProducts(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 30)
    .map((l) => {
      const m = l.match(/^(.*?)\s*[-–:x]\s*(\d+(?:[.,]\d+)?\s*\w{0,6})$/i);
      return m ? { name: m[1].slice(0, 80), quantity: m[2] } : { name: l.slice(0, 80), quantity: "" };
    });
}
