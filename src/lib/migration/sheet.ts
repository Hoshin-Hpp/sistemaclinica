import "server-only";
import ExcelJS from "exceljs";
import { cleanRows, decodeText, isEmptyRow, parseCsv } from "./csv";
import { FIELDS, type ImportKind } from "./fields";

export const MAX_ROWS = 5000;
export const MAX_SHEET_BYTES = 5 * 1024 * 1024;

export class SheetError extends Error {}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    // O Excel guarda datas sem fuso: lê como UTC para não voltar um dia.
    const d = value;
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
  }
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((r) => r.text).join("");
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if ("text" in value) return String(value.text);
    if ("error" in value) return "";
    return "";
  }
  return String(value);
}

export type Sheet = { rows: string[][]; headerLine: number; total: number };

/** Lê a primeira aba de um .xlsx ou um .csv. rows tem o cabeçalho na primeira posição. */
export async function readSheet(fileName: string, bytes: Uint8Array): Promise<Sheet> {
  const ext = fileName.toLowerCase().split(".").pop();
  let rows: string[][];
  if (ext === "csv" || ext === "txt") {
    rows = parseCsv(decodeText(bytes));
  } else if (ext === "xlsx") {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    } catch {
      throw new SheetError("Não foi possível abrir a planilha. Confira se o arquivo é um .xlsx válido.");
    }
    const ws = wb.worksheets.find((w) => w.state === "visible" && w.actualRowCount > 0);
    if (!ws) throw new SheetError("A planilha está vazia.");
    rows = [];
    const read: string[][] = [];
    // Posição pelo número da linha, para o relatório bater com o Excel mesmo com linhas vazias.
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const values = row.values as ExcelJS.CellValue[];
      read[n - 1] = values.slice(1).map(cellText);
    });
    rows = Array.from(read, (r) => r ?? []);
  } else if (ext === "xls") {
    throw new SheetError("Arquivos .xls (Excel antigo) não são lidos. Abra no Excel e use Salvar como > Pasta de Trabalho do Excel (.xlsx).");
  } else {
    throw new SheetError("Envie um arquivo .xlsx ou .csv.");
  }
  const clean = cleanRows(rows);
  const total = clean.rows.slice(1).filter((r) => !isEmptyRow(r)).length;
  if (!total) throw new SheetError("A planilha precisa ter o cabeçalho e pelo menos uma linha de dados.");
  if (total > MAX_ROWS) throw new SheetError(`A planilha tem ${total} linhas. Divida em arquivos de até ${MAX_ROWS} linhas.`);
  return { ...clean, total };
}

/** Modelo para baixar: cabeçalho, uma linha de exemplo e uma aba de instruções. */
export async function templateWorkbook(kind: ImportKind): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const fields = FIELDS[kind];
  const ws = wb.addWorksheet("Dados", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = fields.map((f) => ({ header: f.label, key: f.key, width: Math.max(14, f.example.length + 4) }));
  ws.addRow(Object.fromEntries(fields.map((f) => [f.key, f.example])));
  ws.getRow(1).font = { bold: true };
  // Tudo como texto, para o Excel não comer zeros do CPF nem trocar datas.
  fields.forEach((_, i) => (ws.getColumn(i + 1).numFmt = "@"));
  const help = wb.addWorksheet("Como preencher");
  help.columns = [{ header: "Coluna", width: 24 }, { header: "Obrigatória", width: 12 }, { header: "Exemplo", width: 36 }];
  help.getRow(1).font = { bold: true };
  for (const f of fields) help.addRow([f.label, f.required ? "Sim" : "Não", f.example]);
  help.addRow([]);
  help.addRow(["Apague a linha de exemplo da aba Dados antes de importar. Datas em dd/mm/aaaa."]);
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
