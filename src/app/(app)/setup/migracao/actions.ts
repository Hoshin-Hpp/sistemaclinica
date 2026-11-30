"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import mammoth from "mammoth";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import type { FormState } from "@/lib/validation";
import { FIELDS, IMPORT_KINDS, type ImportKind } from "@/lib/migration/fields";
import { MAX_SHEET_BYTES, readSheet, SheetError } from "@/lib/migration/sheet";
import { runImport } from "@/lib/migration/run";
import { DOCX_MIME, matchClient, MAX_DOC_BYTES, MAX_DOCS_PER_UPLOAD, MAX_UPLOAD_BYTES } from "@/lib/migration/documents";

async function owner() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão para o setup.");
  return me;
}

/** Recebe a planilha, lê as linhas e abre a tela de ligação das colunas. */
export async function uploadSheet(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const kind = String(formData.get("kind") ?? "");
  const values = { kind };
  if (!(IMPORT_KINDS as readonly string[]).includes(kind)) return { values, errors: { kind: ["Escolha o que a planilha contém."] } };
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) return { values, errors: { file: ["Escolha o arquivo da planilha."] } };
  if (file.size > MAX_SHEET_BYTES) return { values, errors: { file: ["A planilha passa de 5 MB. Divida em arquivos menores."] } };
  let sheet: Awaited<ReturnType<typeof readSheet>>;
  try {
    sheet = await readSheet(file.name, new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    return { values, errors: { file: [e instanceof SheetError ? e.message : "Não foi possível ler o arquivo."] } };
  }
  const run = await db.importRun.create({
    data: { clinicId: me.clinic.id, kind, fileName: file.name.slice(0, 200), rows: sheet.rows, headerLine: sheet.headerLine, total: sheet.total, createdById: me.user.id },
    select: { id: true },
  });
  redirect(`/setup/migracao?importacao=${run.id}`);
}

/** Importa com as colunas escolhidas e guarda o relatório. O conteúdo da planilha é apagado em seguida. */
export async function confirmImport(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const run = await db.importRun.findFirst({ where: { id: String(formData.get("runId")), clinicId: me.clinic.id, status: "MAPPING" } });
  if (!run || !Array.isArray(run.rows)) return { message: "Essa importação já rodou ou foi cancelada. Envie a planilha de novo." };
  const kind = run.kind as ImportKind;
  const rows = run.rows as string[][];
  const width = rows[0].length;
  const mapping: Record<string, number> = {};
  const values: Record<string, string> = {};
  const errors: Record<string, string[]> = {};
  const used = new Map<number, string>();
  for (const field of FIELDS[kind]) {
    const raw = String(formData.get(`map-${field.key}`) ?? "");
    values[`map-${field.key}`] = raw;
    if (raw === "") {
      if (field.required) errors[`map-${field.key}`] = [`Escolha a coluna de ${field.label.toLowerCase()}.`];
      continue;
    }
    const idx = Number(raw);
    if (!Number.isInteger(idx) || idx < 0 || idx >= width) continue;
    if (used.has(idx)) {
      errors[`map-${field.key}`] = [`A mesma coluna já foi usada em ${used.get(idx)}.`];
      continue;
    }
    used.set(idx, field.label);
    mapping[field.key] = idx;
  }
  if (Object.keys(errors).length) return { errors, values, message: "Revise a ligação das colunas." };

  const result = await runImport(me.clinic.id, kind, rows, mapping, run.headerLine);
  await db.importRun.update({
    where: { id: run.id },
    // Apaga as linhas guardadas (dados pessoais) assim que a importação termina.
    data: { status: "DONE", rows: Prisma.DbNull, mapping, created: result.created, updated: result.updated, failed: result.failed, errors: result.errors, finishedAt: new Date() },
  });
  await audit({
    clinicId: me.clinic.id,
    userId: me.user.id,
    action: "import",
    entity: "ImportRun",
    entityId: run.id,
    metadata: { kind, fileName: run.fileName, total: run.total, created: result.created, updated: result.updated, failed: result.failed },
  });
  revalidatePath("/setup/migracao");
  redirect(`/setup/migracao?importacao=${run.id}`);
}

export async function cancelImport(formData: FormData) {
  const me = await owner();
  await db.importRun.deleteMany({ where: { id: String(formData.get("runId")), clinicId: me.clinic.id, status: "MAPPING" } });
  redirect("/setup/migracao");
}

/** Recebe fichas em Word, extrai o texto e tenta ligar cada uma a um cliente. */
export async function uploadDocuments(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { errors: { files: ["Escolha um ou mais arquivos .docx."] } };
  if (files.length > MAX_DOCS_PER_UPLOAD) return { errors: { files: [`Envie até ${MAX_DOCS_PER_UPLOAD} arquivos por vez.`] } };
  if (files.reduce((s, f) => s + f.size, 0) > MAX_UPLOAD_BYTES) return { errors: { files: ["Os arquivos juntos passam de 25 MB. Envie em partes."] } };

  const clients = await db.client.findMany({ where: { clinicId: me.clinic.id, active: true }, select: { id: true, name: true, cpf: true } });
  const skipped: string[] = [];
  let byCpf = 0;
  let byName = 0;
  let unmatched = 0;
  for (const file of files) {
    const name = file.name.slice(0, 200);
    const lower = name.toLowerCase();
    if (lower.endsWith(".doc")) {
      skipped.push(`${name}: formato .doc antigo. Abra no Word e use Salvar como > Documento do Word (.docx).`);
      continue;
    }
    if (!lower.endsWith(".docx")) {
      skipped.push(`${name}: só arquivos .docx.`);
      continue;
    }
    if (file.size > MAX_DOC_BYTES) {
      skipped.push(`${name}: passa de 10 MB.`);
      continue;
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    let text: string;
    try {
      text = (await mammoth.extractRawText({ buffer: bytes })).value.replace(/\n{3,}/g, "\n\n").trim();
    } catch {
      skipped.push(`${name}: o arquivo está corrompido ou não é um .docx.`);
      continue;
    }
    const match = matchClient(name, text, clients);
    if (match?.by === "CPF") byCpf++;
    else if (match) byName++;
    else unmatched++;
    await db.clientDocument.create({
      data: {
        clinicId: me.clinic.id,
        clientId: match?.clientId ?? null,
        matchedBy: match?.by ?? null,
        fileName: name,
        mimeType: DOCX_MIME,
        size: file.size,
        data: bytes,
        text: text.slice(0, 200_000),
        uploadedById: me.user.id,
      },
    });
  }
  const saved = byCpf + byName + unmatched;
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "upload", entity: "ClientDocument", metadata: { saved, byCpf, byName, unmatched, skipped: skipped.length } });
  revalidatePath("/setup/migracao");
  const parts = [`${saved} ficha(s) guardada(s)`];
  if (byCpf) parts.push(`${byCpf} ligada(s) pelo CPF`);
  if (byName) parts.push(`${byName} pelo nome do arquivo`);
  if (unmatched) parts.push(`${unmatched} sem cliente, para ligar abaixo`);
  return { ok: saved > 0, message: `${parts.join(", ")}.`, errors: skipped.length ? { files: skipped } : undefined };
}

export async function deleteDocument(formData: FormData) {
  const me = await owner();
  const doc = await db.clientDocument.findFirst({ where: { id: String(formData.get("documentId")), clinicId: me.clinic.id }, select: { id: true, fileName: true } });
  if (!doc) return;
  await db.clientDocument.delete({ where: { id: doc.id } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "delete", entity: "ClientDocument", entityId: doc.id, metadata: { fileName: doc.fileName } });
  revalidatePath("/setup/migracao");
}

/** Etapa opcional: pode concluir sem importar nada. */
export async function finishMigration() {
  const me = await owner();
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { setupStep: true } });
  if (clinic.setupStep !== null && clinic.setupStep <= 9) await db.clinic.update({ where: { id: me.clinic.id }, data: { setupStep: 10 } });
  await db.importRun.deleteMany({ where: { clinicId: me.clinic.id, status: "MAPPING" } });
  revalidatePath("/", "layout");
  redirect("/setup/migracao?ok=1");
}
