import { formatTime } from "../time-clock";

// Partes do lembrete sem acesso ao banco (testáveis).

const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
export const REMINDABLE = ["REQUESTED", "CONFIRMED"];
export const REPLY_LABELS: Record<string, string> = { CONFIRMED: "Confirmou", RESCHEDULE: "Pediu para remarcar", CANCELED: "Cancelou" };

export function reminderParams(a: { startsAt: Date; client: { name: string }; service: { name: string } }, clinicName: string) {
  return [a.client.name.split(" ")[0], `${dayMonth.format(a.startsAt)} às ${formatTime(a.startsAt)}`, a.service.name.toLowerCase(), clinicName];
}

/** Resposta do botão (ou texto equivalente) para a ação na agenda. */
export function replyKind(body: string | null): "CONFIRMED" | "RESCHEDULE" | "CANCELED" | null {
  const t = (body ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (t === "confirmar" || t === "confirmo" || t === "sim") return "CONFIRMED";
  if (t === "remarcar") return "RESCHEDULE";
  if (t === "cancelar") return "CANCELED";
  return null;
}

