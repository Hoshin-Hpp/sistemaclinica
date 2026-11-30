"use client";

import { useActionState, useState } from "react";
import { saveRule } from "./actions";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { MODE_LABELS, MODES, type Mode } from "@/lib/commission";

type Values = Partial<Record<"mode" | "percent" | "fixedAmount" | "deductSupplies" | "serviceId", string>>;

export function RuleForm({
  professionalId,
  formId,
  initial,
  services,
  submitLabel,
}: {
  professionalId: string;
  /** Prefixo único dos campos (há vários formulários na página). */
  formId: string;
  initial: Values;
  /** Com lista de serviços = formulário de exceção por serviço. */
  services?: { id: string; name: string }[];
  submitLabel: string;
}) {
  const [state, action, pending] = useActionState(saveRule.bind(null, professionalId), undefined);
  const v: Values = state && !state.ok && state.values ? state.values : initial;
  const [mode, setMode] = useState<Mode>((v.mode as Mode) ?? "PERCENT");
  // O React limpa o formulário depois de cada envio; o seletor de modelo é recriado com o valor
  // certo a cada resposta, para a tela e o que é enviado não ficarem diferentes.
  const [seen, setSeen] = useState({ state, round: 0 });
  if (state !== seen.state) {
    setSeen({ state, round: seen.round + 1 });
    setMode((v.mode as Mode) ?? "PERCENT");
  }
  const id = (n: string) => `${formId}-${n}`;
  const e = state?.errors;
  const pct = mode === "PERCENT" || mode === "MIXED";
  const fixed = mode === "FIXED" || mode === "MIXED";

  return (
    <form action={action} className="flex flex-col gap-3">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <input type="hidden" name="scope" value={services ? "service" : "default"} />
      <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
        {services && (
          <Field label="Serviço" name={id("serviceId")} error={e?.serviceId}>
            <Select id={id("serviceId")} name="serviceId" defaultValue={v.serviceId ?? ""} required>
              <option value="" disabled>Escolha</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Modelo" name={id("mode")} error={e?.mode}>
          <Select key={seen.round} id={id("mode")} name="mode" defaultValue={mode} onChange={(ev) => setMode(ev.target.value as Mode)}>
            {MODES.map((m) => (
              <option key={m} value={m}>{MODE_LABELS[m]}</option>
            ))}
          </Select>
        </Field>
        {fixed && (
          <Field label="Valor fixo (R$)" name={id("fixedAmount")} error={e?.fixedAmount}>
            <Input id={id("fixedAmount")} name="fixedAmount" defaultValue={v.fixedAmount} inputMode="decimal" placeholder="30,00" required />
          </Field>
        )}
        {pct && (
          <Field label="Percentual (%)" name={id("percent")} error={e?.percent}>
            <Input id={id("percent")} name="percent" defaultValue={v.percent} inputMode="decimal" placeholder="40" required />
          </Field>
        )}
      </div>
      {pct && (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="deductSupplies" defaultChecked={v.deductSupplies === "on"} className="size-5 accent-brand-600" />
          Descontar o custo dos insumos antes de aplicar o percentual
        </label>
      )}
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Salvando..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}
