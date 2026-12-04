"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { rescheduleAppointment } from "../../actions";

type SlotOption = { time: string; professionalId: string; professionalName: string; roomId: string; roomName: string };

export function RescheduleForm({ id, date, slots, professionals }: { id: string; date: string; slots: SlotOption[]; professionals: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(rescheduleAppointment, undefined);
  const v = state?.values;
  const [seen, setSeen] = useState({ state, round: 0 });
  if (state !== seen.state) setSeen({ state, round: seen.round + 1 });
  const byTime = new Map<string, SlotOption[]>();
  for (const s of slots) byTime.set(s.time, [...(byTime.get(s.time) ?? []), s]);
  return (
    <form key={seen.round} action={action} className="flex flex-col gap-5">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="date" value={date} />
      {state?.message && <Alert>{state.message}</Alert>}
      {slots.length ? (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Horários livres</legend>
          <div className="flex flex-col gap-3">
            {[...byTime].map(([time, opts]) => (
              <div key={time} className="flex flex-wrap items-center gap-2">
                <span className="w-12 shrink-0 text-sm font-semibold">{time}</span>
                {opts.map((o) => (
                  <label
                    key={o.professionalId}
                    className="flex min-h-11 cursor-pointer items-center rounded-lg border border-line px-3 text-sm has-checked:border-brand-600 has-checked:bg-brand-600 has-checked:text-white"
                  >
                    <input type="radio" name="slot" value={`${time}|${o.professionalId}|${o.roomId}`} className="sr-only" />
                    {o.professionalName}
                    <span className="ml-1 text-xs opacity-75">({o.roomName})</span>
                  </label>
                ))}
              </div>
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="text-sm text-ink-soft">Nenhum horário livre neste dia. Tente outro dia ou digite o horário abaixo.</p>
      )}
      <details open={!!v?.manualTime || undefined} className="rounded-lg border border-line px-3 py-2">
        <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">Outro horário</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Horário" name="manualTime">
            <Input name="manualTime" type="time" step={300} defaultValue={v?.manualTime} />
          </Field>
          <Field label="Profissional" name="manualProfessional">
            <Select name="manualProfessional" defaultValue={v?.manualProfessional || professionals[0]?.id}>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </details>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Remarcando..." : "Remarcar e avisar o cliente"}
        </Button>
      </div>
    </form>
  );
}
