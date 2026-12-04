"use client";

import { useActionState } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { createBlock } from "../actions";

export function BlockForm({ professionals, rooms, today }: { professionals: { id: string; name: string }[]; rooms: { id: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState(createBlock, undefined);
  const v = state && !state.ok ? state.values : undefined;
  const e = state?.errors;
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Quem ou o quê" name="target" error={e?.target}>
          <Select name="target" defaultValue={v?.target ?? ""}>
            <option value="">Escolha</option>
            <optgroup label="Profissionais">
              {professionals.map((p) => (
                <option key={p.id} value={`p:${p.id}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Salas">
              {rooms.map((r) => (
                <option key={r.id} value={`r:${r.id}`}>
                  {r.name}
                </option>
              ))}
            </optgroup>
          </Select>
        </Field>
        <Field label="Motivo" name="reason" error={e?.reason}>
          <Input name="reason" defaultValue={v?.reason} placeholder="Férias, curso, manutenção..." maxLength={120} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Início (dia)" name="startDate" error={e?.startDate}>
          <Input name="startDate" type="date" min={today} defaultValue={v?.startDate ?? today} />
        </Field>
        <Field label="Hora" name="startTime" error={e?.startTime} hint="Vazio = dia todo">
          <Input name="startTime" type="time" defaultValue={v?.startTime} />
        </Field>
        <Field label="Fim (dia)" name="endDate" error={e?.endDate}>
          <Input name="endDate" type="date" min={today} defaultValue={v?.endDate ?? today} />
        </Field>
        <Field label="Hora" name="endTime" error={e?.endTime} hint="Vazio = dia todo">
          <Input name="endTime" type="time" defaultValue={v?.endTime} />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          Bloquear agenda
        </Button>
      </div>
    </form>
  );
}
