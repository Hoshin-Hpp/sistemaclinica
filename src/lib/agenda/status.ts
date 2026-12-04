// Status do agendamento (RF-AGE-04) e as mudanças permitidas.

export const STATUSES = ["REQUESTED", "CONFIRMED", "ARRIVED", "IN_PROGRESS", "DONE", "NO_SHOW", "CANCELED"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  REQUESTED: "Solicitado",
  CONFIRMED: "Confirmado",
  ARRIVED: "Cliente chegou",
  IN_PROGRESS: "Em atendimento",
  DONE: "Concluído",
  NO_SHOW: "Faltou",
  CANCELED: "Cancelado",
};

/** Texto do botão que leva a cada status. */
export const STATUS_ACTIONS: Record<Status, string> = {
  REQUESTED: "Voltar para solicitado",
  CONFIRMED: "Confirmar",
  ARRIVED: "Cliente chegou",
  IN_PROGRESS: "Iniciar atendimento",
  DONE: "Concluir",
  NO_SHOW: "Marcar falta",
  CANCELED: "Cancelar",
};

/** Texto do botão, conforme de onde sai: voltar um passo tem nome próprio. */
export function actionLabel(from: Status, to: Status) {
  if (from === "DONE" && to === "IN_PROGRESS") return "Reabrir atendimento";
  if (from === "IN_PROGRESS" && to === "ARRIVED") return "Voltar para aguardando";
  if (from === "ARRIVED" && to === "CONFIRMED") return "Desfazer chegada";
  if (from === "NO_SHOW" && to === "CONFIRMED") return "Desfazer falta";
  return STATUS_ACTIONS[to];
}

/** Classes de cor do cartão na agenda. */
export const STATUS_STYLES: Record<Status, string> = {
  REQUESTED: "border-dashed border-brand-600 bg-surface",
  CONFIRMED: "border-brand-600 bg-brand-50 dark:bg-brand-700/20",
  ARRIVED: "border-ok bg-ok/10",
  IN_PROGRESS: "border-ok bg-ok/20",
  DONE: "border-line bg-subtle",
  NO_SHOW: "border-danger bg-danger/10",
  CANCELED: "border-line bg-subtle line-through opacity-70",
};

const NEXT: Record<Status, Status[]> = {
  REQUESTED: ["CONFIRMED", "CANCELED"],
  CONFIRMED: ["ARRIVED", "NO_SHOW", "CANCELED"],
  ARRIVED: ["IN_PROGRESS", "CONFIRMED", "CANCELED"],
  IN_PROGRESS: ["DONE", "ARRIVED"],
  DONE: ["IN_PROGRESS"],
  NO_SHOW: ["CONFIRMED"],
  CANCELED: [],
};

const OWN: Status[] = ["ARRIVED", "IN_PROGRESS", "DONE"];

/** Status que o perfil pode escolher a partir do atual. O profissional só conduz o atendimento (chegada, início, fim). */
export function nextStatuses(current: Status, scope: "all" | "own"): Status[] {
  const next = NEXT[current];
  return scope === "all" ? next : next.filter((s) => OWN.includes(s));
}

export function canMove(from: Status, to: Status, scope: "all" | "own") {
  return nextStatuses(from, scope).includes(to);
}

export function isStatus(v: string): v is Status {
  return (STATUSES as readonly string[]).includes(v);
}
