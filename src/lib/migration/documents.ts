// Ligação automática de fichas em Word ao cliente: pelo CPF no texto ou pelo nome no arquivo.
import { isValidCpf, onlyDigits } from "../br";
import { normalizeHeader } from "./fields";

export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export const MAX_DOCS_PER_UPLOAD = 30;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** CPFs válidos que aparecem no texto, sem repetir. */
export function findCpfs(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/(?<!\d)(\d{3}\.?\d{3}\.?\d{3}-?\d{2})(?!\d)/g)) {
    if (isValidCpf(m[1])) found.add(onlyDigits(m[1]));
  }
  return [...found];
}

/** "Ficha - Maria_Aparecida Souza (2023).docx" → "ficha maria aparecida souza 2023" */
export function normalizeName(value: string) {
  return normalizeHeader(value.replace(/\.[a-z0-9]+$/i, "").replace(/[-_()[\],]/g, " "));
}

type Candidate = { id: string; name: string; cpf: string | null };

/**
 * Escolhe o cliente do documento. Primeiro o CPF no texto (só se apontar para um cliente);
 * depois o nome completo do cliente dentro do nome do arquivo, preferindo o nome mais longo.
 * Nomes que aparecem para dois clientes iguais ficam sem ligação.
 */
export function matchClient(fileName: string, text: string, clients: Candidate[]): { clientId: string; by: "CPF" | "NAME" } | null {
  const cpfs = findCpfs(text);
  const byCpf = clients.filter((c) => c.cpf && cpfs.includes(c.cpf));
  if (byCpf.length === 1) return { clientId: byCpf[0].id, by: "CPF" };

  const file = ` ${normalizeName(fileName)} `;
  let best: Candidate[] = [];
  let bestLen = 0;
  for (const c of clients) {
    const n = normalizeName(c.name);
    if (n.split(" ").length < 2 || !file.includes(` ${n} `)) continue;
    if (n.length > bestLen) {
      best = [c];
      bestLen = n.length;
    } else if (n.length === bestLen) best.push(c);
  }
  return best.length === 1 ? { clientId: best[0].id, by: "NAME" } : null;
}
