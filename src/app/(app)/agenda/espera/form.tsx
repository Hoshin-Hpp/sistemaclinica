"use client";

import { useActionState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { PERIODS } from "@/lib/agenda/waitlist";
import { addToWaitlist } from "../actions";

export function WaitlistForm({
  clientId,
  services,
  professionals,
  today,
  until,
}: {
  clientId: string;
  services: { id: string; name: string }[];
  professionals: { id: string; name: string }[];
  today: string;
  until: string;
}) {
  const [state, action, pending] = useActionState(addToWaitlist, undefined);
  const v = state?.values;
  const e = state?.errors;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="clientId" value={clientId} />
      {e?.clientId && <p className="text-sm text-danger">{e.clientId[0]}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Serviço" name="serviceId" error={e?.serviceId}>
          <Select name="serviceId" defaultValue={v?.serviceId ?? ""}>
            <option value="">Escolha</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Profissional" name="professionalId" error={e?.professionalId}>
          <Select name="professionalId" defaultValue={v?.professionalId ?? ""}>
            <option value="">Qualquer profissional</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="A partir de" name="fromDate" error={e?.fromDate}>
          <Input name="fromDate" type="date" min={today} defaultValue={v?.fromDate ?? today} />
        </Field>
        <Field label="Até" name="toDate" error={e?.toDate}>
          <Input name="toDate" type="date" min={today} defaultValue={v?.toDate ?? until} />
        </Field>
        <div className="col-span-2 sm:col-span-1">
          <Field label="Turno" name="period" error={e?.period}>
            <Select name="period" defaultValue={v?.period ?? "ANY"}>
              {Object.entries(PERIODS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
      <Field label="Observações (opcional)" name="notes">
        <Input name="notes" defaultValue={v?.notes} maxLength={300} placeholder="Ex.: só às quintas" />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          Colocar na lista de espera
        </Button>
      </div>
    </form>
  );
}
