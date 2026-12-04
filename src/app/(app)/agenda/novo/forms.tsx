"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { createAppointment, quickClient } from "../actions";

export function QuickClientForm({ back }: { back: string }) {
  const [state, action, pending] = useActionState(quickClient, undefined);
  const v = state?.values;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="back" value={back} />
      {state?.message && <Alert>{state.message}</Alert>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Nome completo" name="name" error={state?.errors?.name}>
          <Input name="name" defaultValue={v?.name} autoComplete="off" />
        </Field>
        <Field label="Telefone / WhatsApp" name="phone" error={state?.errors?.phone}>
          <Input name="phone" type="tel" inputMode="tel" defaultValue={v?.phone} placeholder="(11) 98765-4321" />
        </Field>
        <Field label="CPF (opcional)" name="cpf" error={state?.errors?.cpf}>
          <Input name="cpf" inputMode="numeric" defaultValue={v?.cpf} />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={pending} className="w-full sm:w-auto">
          Cadastrar e escolher
        </Button>
      </div>
    </form>
  );
}

type SlotOption = { time: string; professionalId: string; professionalName: string; roomId: string; roomName: string };

export function BookingForm({
  clientId,
  serviceId,
  date,
  slots,
  professionals,
  waitlistId = "",
  packages = [],
}: {
  waitlistId?: string;
  packages?: { id: string; label: string }[];
  clientId: string | null;
  serviceId: string;
  date: string;
  slots: SlotOption[];
  professionals: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(createAppointment, undefined);
  const v = state?.values;
  // O React limpa o formulário depois do envio: recria os campos com o que foi digitado.
  const [seen, setSeen] = useState({ state, round: 0 });
  if (state !== seen.state) setSeen({ state, round: seen.round + 1 });
  const [repeat, setRepeat] = useState(v?.repeat ?? (packages.length ? "1" : "0"));
  const byTime = new Map<string, SlotOption[]>();
  for (const s of slots) byTime.set(s.time, [...(byTime.get(s.time) ?? []), s]);
  const many = professionals.length > 1;
  return (
    <form key={seen.round} action={action} className="flex flex-col gap-5">
      <input type="hidden" name="clientId" value={clientId ?? ""} />
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="waitlistId" value={waitlistId} />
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
                    {many ? o.professionalName : "Livre"}
                    <span className="ml-1 text-xs opacity-75">({o.roomName})</span>
                  </label>
                ))}
              </div>
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="text-sm text-ink-soft">Nenhum horário livre neste dia. Tente outro dia ou use o encaixe abaixo.</p>
      )}

      <details open={!!v?.manualTime || undefined} className="rounded-lg border border-line px-3 py-2">
        <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">Encaixe em outro horário</summary>
        <p className="text-xs text-ink-soft">O sistema confere jornada, sala e equipamento antes de gravar.</p>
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

      {packages.length > 0 && (
        <Field label="Pagamento" name="packageUse" hint="A sessão do pacote sai sem custo e desconta do saldo.">
          <Select name="packageUse" defaultValue={v?.packageUse ?? packages[0].id}>
            {packages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            <option value="">Cobrar normalmente (sem usar o pacote)</option>
          </Select>
        </Field>
      )}

      <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
        <Field label="Repetir" name="repeat">
          <Select name="repeat" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            <option value="0">Não repetir</option>
            <option value="1">Toda semana, mesmo horário</option>
            <option value="2">A cada 2 semanas</option>
            <option value="3">A cada 3 semanas</option>
            <option value="4">A cada 4 semanas</option>
          </Select>
        </Field>
        {repeat !== "0" && (
          <Field label="Quantas sessões" name="times">
            <Input name="times" type="number" min={2} max={12} defaultValue={v?.times || "4"} />
          </Field>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
        <Field label="Situação" name="status">
          <Select name="status" defaultValue={v?.status || "CONFIRMED"}>
            <option value="CONFIRMED">Confirmado</option>
            <option value="REQUESTED">Solicitado (a confirmar)</option>
          </Select>
        </Field>
        <Field label="Observações (opcional)" name="notes">
          <Input name="notes" maxLength={1000} defaultValue={v?.notes} />
        </Field>
      </div>
      <div className="flex flex-col items-stretch gap-1 sm:items-end">
        <Button type="submit" disabled={pending || !clientId} className="w-full sm:w-auto">
          {pending ? "Agendando..." : "Agendar"}
        </Button>
        {!clientId && <p className="text-xs text-ink-soft">Escolha o cliente para agendar.</p>}
      </div>
    </form>
  );
}
