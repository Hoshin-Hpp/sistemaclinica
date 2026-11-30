import "server-only";
import { db } from "../db";
import { isEmptyRow } from "./csv";
import { parseClientRow, parseProfessionalRow, parseServiceRow, pick, type ImportKind } from "./fields";

export type RowError = { line: number; message: string };
export type ImportResult = { created: number; updated: number; failed: number; errors: RowError[] };

const key = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Campos preenchidos na planilha; os vazios não apagam o que já está no cadastro. */
function filled<T extends Record<string, unknown>>(data: T): Partial<T> {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && !v.length))) as Partial<T>;
}

/**
 * Importa as linhas (a primeira é o cabeçalho). Linhas já cadastradas são atualizadas:
 * clientes e profissionais pelo CPF, telefone ou e-mail (profissional também pelo nome); serviços pelo nome.
 */
export async function runImport(
  clinicId: string,
  kind: ImportKind,
  rows: string[][],
  mapping: Record<string, number>,
  headerLine = 1,
): Promise<ImportResult> {
  const result: ImportResult = { created: 0, updated: 0, failed: 0, errors: [] };
  const fail = (line: number, message: string) => {
    result.failed++;
    result.errors.push({ line, message });
  };
  // Número da linha no Excel; linhas vazias são puladas sem erro.
  const body = rows
    .slice(1)
    .map((row, i) => ({ row, line: headerLine + 1 + i }))
    .filter(({ row }) => !isEmptyRow(row));

  if (kind === "CLIENTS") {
    const existing = await db.client.findMany({ where: { clinicId }, select: { id: true, cpf: true, phone: true, email: true } });
    const byCpf = new Map<string, string>();
    const byPhone = new Map<string, string>();
    const byEmail = new Map<string, string>();
    const index = (c: { id: string; cpf: string | null; phone: string | null; email: string | null }) => {
      if (c.cpf) byCpf.set(c.cpf, c.id);
      if (c.phone) byPhone.set(c.phone, c.id);
      if (c.email) byEmail.set(c.email, c.id);
    };
    existing.forEach(index);
    for (const { row, line } of body) {
      const r = parseClientRow(pick(row, mapping));
      if (!r.data) {
        fail(line, r.errors.join(" "));
        continue;
      }
      const d = r.data;
      const id = (d.cpf && byCpf.get(d.cpf)) || (!d.cpf && d.phone && byPhone.get(d.phone)) || (!d.cpf && d.email && byEmail.get(d.email)) || null;
      if (id) {
        await db.client.update({ where: { id }, data: filled(d) });
        index({ id, cpf: d.cpf, phone: d.phone, email: d.email });
        result.updated++;
      } else {
        const c = await db.client.create({ data: { ...d, clinicId }, select: { id: true } });
        index({ id: c.id, cpf: d.cpf, phone: d.phone, email: d.email });
        result.created++;
      }
    }
  } else if (kind === "SERVICES") {
    const existing = await db.service.findMany({ where: { clinicId }, select: { id: true, name: true } });
    const byName = new Map(existing.map((s) => [key(s.name), s.id]));
    for (const { row, line } of body) {
      const r = parseServiceRow(pick(row, mapping));
      if (!r.data) {
        fail(line, r.errors.join(" "));
        continue;
      }
      const id = byName.get(key(r.data.name));
      if (id) {
        // O nome fica como já está cadastrado (a comparação ignora acentos e maiúsculas).
        const { category, durationMin, price, prepMin, description } = r.data;
        await db.service.update({ where: { id }, data: filled({ category, durationMin, price, prepMin, description }) });
        result.updated++;
      } else {
        const s = await db.service.create({ data: { ...r.data, clinicId }, select: { id: true } });
        byName.set(key(r.data.name), s.id);
        result.created++;
      }
    }
  } else {
    const existing = await db.professional.findMany({ where: { clinicId }, select: { id: true, name: true, cpf: true, email: true } });
    const byCpf = new Map<string, string>();
    const byEmail = new Map<string, string>();
    const byName = new Map<string, string>();
    const index = (p: { id: string; name: string; cpf: string | null; email: string | null }) => {
      if (p.cpf) byCpf.set(p.cpf, p.id);
      if (p.email) byEmail.set(p.email.toLowerCase(), p.id);
      byName.set(key(p.name), p.id);
    };
    existing.forEach(index);
    for (const { row, line } of body) {
      const r = parseProfessionalRow(pick(row, mapping));
      if (!r.data) {
        fail(line, r.errors.join(" "));
        continue;
      }
      const d = r.data;
      const id = (d.cpf && byCpf.get(d.cpf)) || (d.email && byEmail.get(d.email)) || byName.get(key(d.name)) || null;
      if (id) {
        await db.professional.update({ where: { id }, data: filled(d) });
        index({ id, name: d.name, cpf: d.cpf, email: d.email });
        result.updated++;
      } else {
        const p = await db.professional.create({ data: { ...d, clinicId }, select: { id: true } });
        index({ id: p.id, name: d.name, cpf: d.cpf, email: d.email });
        result.created++;
      }
    }
  }
  return result;
}
