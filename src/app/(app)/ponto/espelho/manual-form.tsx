"use client";

import { useActionState } from "react";
import { addManualEntry } from "../actions";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { KIND_LABELS } from "@/lib/time-clock";

export function ManualForm({ professionals, today }: { professionals: { id: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState(addManualEntry, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Profissional" name="manual-professional">
          <Select id="manual-professional" name="professionalId" required defaultValue="">
            <option value="" disabled>Escolha</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Marcação" name="manual-kind">
          <Select id="manual-kind" name="kind" required defaultValue="IN">
            {Object.entries(KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Data" name="manual-date">
          <Input id="manual-date" name="date" type="date" max={today} defaultValue={today} required />
        </Field>
        <Field label="Hora" name="manual-time">
          <Input id="manual-time" name="time" type="time" required />
        </Field>
      </div>
      <Field label="Motivo" name="manual-reason" hint="Fica registrado no espelho e na auditoria.">
        <Input id="manual-reason" name="reason" required minLength={5} maxLength={300} placeholder="Esqueceu de bater a saída; confirmado pela gerência" />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Lançando..." : "Lançar marcação"}
        </Button>
      </div>
    </form>
  );
}
