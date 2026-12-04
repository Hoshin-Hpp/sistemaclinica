// Partes do robô de agendamento sem acesso ao banco (testáveis).

/** Normaliza o que o cliente escreveu: minúsculas, sem acento e sem pontuação nas pontas. */
export function norm(text: string | null) {
  return (text ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

const GREETINGS = ["oi", "ola", "bom dia", "boa tarde", "boa noite", "menu", "inicio", "comecar", "voltar ao menu"];

/** Palavras que (re)abrem o menu, mesmo no meio de outra etapa. */
export function isMenuWord(text: string | null) {
  return GREETINGS.includes(norm(text));
}

/** Pedido de atendimento humano escrito pelo cliente. */
export function wantsHuman(text: string | null) {
  const t = norm(text);
  return t === "atendente" || t === "recepcao" || t === "falar com a recepcao" || t === "humano" || t === "pessoa";
}

/** Atalhos escritos que equivalem aos botões do menu. */
export function menuChoice(text: string | null): "agendar" | "horarios" | "recepcao" | null {
  const t = norm(text);
  if (t === "1" || t === "agendar" || t === "agendar horario" || t === "marcar" || t === "quero agendar") return "agendar";
  if (t === "2" || t === "meus horarios" || t === "horarios") return "horarios";
  if (t === "3" || wantsHuman(text)) return "recepcao";
  return null;
}

/** Nome completo aceitável: duas palavras ou mais, só letras. */
export function validName(text: string | null) {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length >= 5 && t.length <= 80 && t.split(" ").length >= 2 && /^[\p{L} '.-]+$/u.test(t) ? t : null;
}

/** Limites da Meta: título de botão até 20 caracteres, linha de lista até 24 e descrição até 72. */
export function cut(text: string, max: number) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Horário escolhido na lista: "slot:2026-12-07|09:00|<profissional>|<sala>". */
export function parseSlotId(id: string) {
  const m = /^slot:(\d{4}-\d{2}-\d{2})\|(\d{2}:\d{2})\|([a-z0-9]+)\|([a-z0-9]+)$/.exec(id);
  return m ? { date: m[1], time: m[2], professionalId: m[3], roomId: m[4] } : null;
}
