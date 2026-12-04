"use client";

import { useActionState } from "react";
import { Alert, Button, Field } from "@/components/ui";
import { saveAttendance } from "../actions";

const area = "min-h-24 w-full rounded-lg border border-line bg-surface px-3 py-2 text-base text-ink focus:border-brand-600 focus:outline-2 focus:outline-brand-600/20 sm:text-sm";

export function AttendanceForm({ id, initial }: { id: string; initial: { procedure: string; products: string; notes: string } }) {
  const [state, action, pending] = useActionState(saveAttendance, undefined);
  const v = state?.values ?? initial;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={id} />
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <Field label="Procedimento feito" name="procedure" error={state?.errors?.procedure}>
        <textarea id="procedure" name="procedure" defaultValue={v.procedure} className={area} maxLength={4000} />
      </Field>
      <Field label="Produtos usados" name="products" hint="Um por linha, com a quantidade depois do traço. Ex.: Máscara calmante - 1">
        <textarea id="products" name="products" defaultValue={v.products} className={area} />
      </Field>
      <Field label="Observações" name="notes">
        <textarea id="notes" name="notes" defaultValue={v.notes} className={area} maxLength={4000} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          Salvar registro
        </Button>
      </div>
    </form>
  );
}
