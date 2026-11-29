"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { addClosedDay, addUnit, saveUnit } from "../actions";
import { Alert, Button, Field, Input } from "@/components/ui";
import { WEEKDAYS } from "@/lib/br";
import type { FormState } from "@/lib/validation";

type Address = { name: string; zipCode: string; street: string; number: string; district: string; city: string; state: string };
type Hours = { weekday: number; opensAt: string; closesAt: string };

function AddressFields({ initial, errors }: { initial?: Partial<Address>; errors?: Record<string, string[] | undefined> }) {
  const f = (key: keyof Address, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} name={key} error={errors?.[key]}>
      <Input name={key} defaultValue={initial?.[key]} {...extra} />
    </Field>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      <div className="sm:col-span-6">{f("name", "Nome da unidade", { required: true })}</div>
      <div className="sm:col-span-2">{f("zipCode", "CEP", { inputMode: "numeric" })}</div>
      <div className="sm:col-span-4">{f("street", "Rua")}</div>
      <div className="sm:col-span-2">{f("number", "Número")}</div>
      <div className="sm:col-span-4">{f("district", "Bairro")}</div>
      <div className="sm:col-span-4">{f("city", "Cidade")}</div>
      <div className="sm:col-span-2">{f("state", "UF", { maxLength: 2 })}</div>
    </div>
  );
}

function Feedback({ state }: { state: FormState }) {
  if (!state?.message) return null;
  return state.ok ? (
    <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
  ) : (
    <Alert>{state.message}</Alert>
  );
}

export function UnitForm({ unitId, initial, hours }: { unitId: string; initial: Address; hours: Hours[] }) {
  const [state, action, pending] = useActionState(saveUnit.bind(null, unitId), undefined);
  const byDay = new Map(hours.map((h) => [h.weekday, h]));
  const [open, setOpen] = useState(() => WEEKDAYS.map((_, d) => byDay.has(d)));

  return (
    <form action={action} className="flex flex-col gap-5">
      <Feedback state={state} />
      <AddressFields initial={state?.values ?? initial} errors={state?.errors} />
      <fieldset>
        <legend className="text-sm font-medium">Horário de funcionamento</legend>
        {state?.errors?.hours?.map((m) => <p key={m} className="mt-1 text-xs text-danger">{m}</p>)}
        <div className="mt-2 divide-y divide-line rounded-lg border border-line">
          {WEEKDAYS.map((day, d) => (
            <div key={day} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <label className="flex min-h-11 w-32 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name={`open-${d}`}
                  checked={open[d]}
                  onChange={(e) => setOpen(open.map((v, i) => (i === d ? e.target.checked : v)))}
                  className="size-5 accent-brand-600"
                />
                {day}
              </label>
              {open[d] ? (
                <span className="flex items-center gap-2 text-sm">
                  <input type="time" name={`opensAt-${d}`} aria-label={`${day}, abre às`} defaultValue={byDay.get(d)?.opensAt ?? "09:00"} required className="min-h-11 rounded-lg border border-line bg-surface px-2" />
                  às
                  <input type="time" name={`closesAt-${d}`} aria-label={`${day}, fecha às`} defaultValue={byDay.get(d)?.closesAt ?? "18:00"} required className="min-h-11 rounded-lg border border-line bg-surface px-2" />
                </span>
              ) : (
                <span className="text-sm text-ink-faint">Fechado</span>
              )}
            </div>
          ))}
        </div>
      </fieldset>
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Salvando..." : "Salvar unidade"}
        </Button>
      </div>
    </form>
  );
}

export function AddUnitForm() {
  const [state, action, pending] = useActionState(addUnit, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-4">
      <Feedback state={state} />
      <AddressFields initial={state?.ok ? undefined : state?.values} errors={state?.errors} />
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={pending}>
          Adicionar unidade
        </Button>
      </div>
    </form>
  );
}

export function ClosedDayForm({ unitId }: { unitId: string }) {
  const [state, action, pending] = useActionState(addClosedDay.bind(null, unitId), undefined);
  return (
    <form action={action} className="mt-3 grid gap-3 sm:grid-cols-[160px_1fr_auto] sm:items-end">
      <Field label="Data" name={`date-${unitId}`} error={state?.errors?.date}>
        <Input id={`date-${unitId}`} name="date" type="date" required defaultValue={state?.ok ? undefined : state?.values?.date} />
      </Field>
      <Field label="Motivo" name={`description-${unitId}`} error={state?.errors?.description}>
        <Input id={`description-${unitId}`} name="description" placeholder="Natal" required defaultValue={state?.ok ? undefined : state?.values?.description} />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>
        Adicionar dia
      </Button>
    </form>
  );
}
