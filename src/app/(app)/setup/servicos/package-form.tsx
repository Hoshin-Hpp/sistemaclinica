"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { savePackage } from "./actions";
import { Alert, Button, Field, Input } from "@/components/ui";
import { formatMoney, parseMoney } from "@/lib/br";

type Values = Record<string, string | undefined>;
export type PackageService = { id: string; name: string; price: number };

const area = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-base focus:border-brand-600 focus:outline-2 focus:outline-brand-600/20 sm:text-sm";

/** Soma das sessões a preço avulso, para mostrar a economia do pacote. */
function summary(form: HTMLFormElement | null, services: PackageService[]) {
  if (!form) return null;
  const data = new FormData(form);
  const full = services.reduce((sum, s) => sum + (Number(data.get(`sess-${s.id}`)) || 0) * s.price, 0);
  const price = parseMoney(String(data.get("price") ?? ""));
  if (!full) return null;
  const off = price !== null && price < full ? Math.round((1 - price / full) * 100) : 0;
  return { full, off };
}

export function PackageForm({ packageId, initial, services }: { packageId: string | null; initial: Values; services: PackageService[] }) {
  const [state, action, pending] = useActionState(savePackage.bind(null, packageId), undefined);
  const ref = useRef<HTMLFormElement>(null);
  const [calc, setCalc] = useState<ReturnType<typeof summary>>(null);
  const isNew = packageId === null;
  useEffect(() => {
    if (state?.ok && isNew) ref.current?.reset();
    setCalc(summary(ref.current, services));
  }, [state, isNew, services]);

  const v: Values = state && !state.ok && state.values ? state.values : initial;
  const id = (name: string) => `pacote-${name}-${packageId ?? "novo"}`;
  const e = state?.errors;

  return (
    <form ref={ref} action={action} onInput={() => setCalc(summary(ref.current, services))} className="flex flex-col gap-4">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Nome do pacote" name={id("name")} error={e?.name}>
          <Input id={id("name")} name="name" defaultValue={v.name} required placeholder="10 sessões de laser" />
        </Field>
        <Field label="Preço do pacote (R$)" name={id("price")} error={e?.price}>
          <Input id={id("price")} name="price" defaultValue={v.price} inputMode="decimal" required placeholder="1.200,00" />
        </Field>
        <Field label="Validade (dias)" name={id("validityDays")} error={e?.validityDays} hint="Contada a partir da compra.">
          <Input id={id("validityDays")} name="validityDays" type="number" min={1} max={1095} defaultValue={v.validityDays ?? "180"} required />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Sessões incluídas</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {services.map((s) => (
            <label key={s.id} className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 text-sm">
              <input
                name={`sess-${s.id}`}
                type="number"
                min={0}
                max={100}
                defaultValue={v[`sess-${s.id}`] ?? ""}
                placeholder="0"
                aria-label={`Sessões de ${s.name}`}
                className="min-h-9 w-16 rounded-md border border-line bg-surface px-2 text-base sm:text-sm"
              />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="shrink-0 text-xs text-ink-soft">{formatMoney(s.price)}</span>
            </label>
          ))}
        </div>
        {e?.items?.map((m) => (
          <p key={m} className="text-xs text-danger">{m}</p>
        ))}
        {calc && (
          <p className="text-sm text-ink-soft" aria-live="polite">
            Avulso sairia por {formatMoney(calc.full)}
            {calc.off > 0 ? `: o pacote dá ${calc.off}% de desconto.` : "."}
          </p>
        )}
      </fieldset>
      <Field label="Descrição" name={id("description")} error={e?.description}>
        <textarea id={id("description")} name="description" rows={2} defaultValue={v.description} className={area} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant={isNew ? "primary" : "secondary"} disabled={pending} className="w-full sm:w-auto">
          {pending ? "Salvando..." : isNew ? "Adicionar pacote" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}
