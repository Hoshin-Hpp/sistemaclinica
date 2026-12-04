// Leitura de CSV exportado pelo Excel brasileiro (ponto e vírgula, acentos em Windows-1252).

/** Bytes → texto: UTF-8 quando válido, senão Windows-1252 (padrão do Excel no Brasil). */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Separa linhas e colunas, com aspas e quebras de linha dentro das aspas. */
export function parseCsv(input: string): string[][] {
  const firstLine = input.slice(0, input.search(/\r?\n|$/));
  const delimiter = [";", ",", "\t"].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ";");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * Acha o cabeçalho: a primeira linha com duas ou mais colunas preenchidas (pula títulos como
 * "Lista de preços 2026" no topo). As linhas vazias do meio ficam, para o número da linha no
 * relatório ser o mesmo do Excel; as do fim saem. headerLine é a linha do cabeçalho (contando de 1).
 */
export function cleanRows(rows: string[][]): { rows: string[][]; headerLine: number } {
  const trimmed = rows.map((r) => r.map((c) => c.trim()));
  const isFilled = (r: string[]) => r.some((c) => c !== "");
  let end = trimmed.length;
  while (end > 0 && !isFilled(trimmed[end - 1])) end--;
  const firstFilled = trimmed.findIndex(isFilled);
  if (firstFilled < 0) return { rows: [], headerLine: 1 };
  let header = firstFilled;
  for (let i = firstFilled, seen = 0; i < end && seen < 10; i++) {
    if (!isFilled(trimmed[i])) continue;
    seen++;
    if (trimmed[i].filter((c) => c !== "").length >= 2) {
      header = i;
      break;
    }
  }
  const kept = trimmed.slice(header, end);
  const width = Math.max(...kept.map((r) => r.length));
  return { rows: kept.map((r) => [...r, ...Array(width - r.length).fill("")]), headerLine: header + 1 };
}

export const isEmptyRow = (r: string[]) => r.every((c) => c === "");
