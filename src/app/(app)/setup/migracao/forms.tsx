"use client";

import { useActionState } from "react";
import { Alert, Button, Field, Select } from "@/components/ui";
import { IMPORT_KINDS, KIND_LABELS, type FieldDef } from "@/lib/migration/fields";
import { confirmImport, uploadDocuments, uploadSheet } from "./actions";

const fileClass =
  "block w-full min-w-0 rounded-lg border border-line bg-surface text-sm text-ink file:mr-3 file:min-h-11 file:border-0 file:border-r file:border-line file:bg-subtle file:px-4 file:text-sm file:font-medium";

export function SheetUploadForm() {
  const [state, action, pending] = useActionState(uploadSheet, undefined);
  const e = state?.errors;
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="O que a planilha contém" name="kind" error={e?.kind}>
          <Select name="kind" defaultValue={state?.values?.kind ?? "CLIENTS"}>
            {IMPORT_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Arquivo (.xlsx ou .csv, até 5 MB)" name="file" error={e?.file}>
          <input id="file" name="file" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className={fileClass} />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Lendo a planilha..." : "Enviar e ligar as colunas"}
        </Button>
      </div>
    </form>
  );
}

export function MappingForm({ runId, fields, headers, guess }: { runId: string; fields: FieldDef[]; headers: string[]; guess: Record<string, number> }) {
  const [state, action, pending] = useActionState(confirmImport, undefined);
  const v = state?.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="runId" value={runId} />
      {state?.message && <Alert>{state.message}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map((f) => {
          const name = `map-${f.key}`;
          return (
            <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} name={name} error={state?.errors?.[name]}>
              <Select name={name} defaultValue={v?.[name] ?? (f.key in guess ? String(guess[f.key]) : "")}>
                <option value="">{f.required ? "Escolha a coluna" : "Não importar"}</option>
                {headers.map((h, i) => (
                  <option key={i} value={i}>
                    {h || `Coluna ${i + 1} (sem título)`}
                  </option>
                ))}
              </Select>
            </Field>
          );
        })}
      </div>
      <p className="text-xs text-ink-soft">* Obrigatório. Campos vazios na planilha não apagam o que já está cadastrado.</p>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Importando..." : "Importar"}
        </Button>
      </div>
    </form>
  );
}

export function DocumentUploadForm() {
  const [state, action, pending] = useActionState(uploadDocuments, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.message && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">
          {state.message}
        </p>
      )}
      <Field label="Fichas em Word (.docx), até 30 por vez" name="files" error={state?.errors?.files}>
        <input
          id="files"
          name="files"
          type="file"
          multiple
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className={fileClass}
        />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Lendo as fichas..." : "Enviar fichas"}
        </Button>
      </div>
    </form>
  );
}
