"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { parseMoney } from "@/lib/br";
import { cents, money, parseDiscount } from "@/lib/cash";
import { METHOD_LABELS, type Method } from "@/lib/payment-validation";
import type { FormState } from "@/lib/validation";
import { addMovement, closeCash, openCash, quickClientCash, receive } from "./actions";

/** O React limpa o formulário depois do envio: a cada resposta, recria os campos com o que foi digitado. */
function useRound(state: FormState) {
  const [seen, setSeen] = useState({ state, round: 0 });
  if (state !== seen.state) setSeen({ state, round: seen.round + 1 });
  return seen.round;
}

function Ok({ state }: { state: FormState }) {
  if (!state?.ok || !state.message) return null;
  return (
    <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">
      {state.message}
    </p>
  );
}

export function OpenCashForm() {
  const [state, action, pending] = useActionState(openCash, undefined);
  const round = useRound(state);
  return (
    <form key={round} action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="sm:w-64">
        <Field label="Troco inicial na gaveta" name="openingAmount" error={state?.errors?.openingAmount} hint="Pode ser 0.">
          <Input name="openingAmount" inputMode="decimal" placeholder="0,00" defaultValue={state?.values?.openingAmount} />
        </Field>
      </div>
      <Button type="submit" disabled={pending} className="sm:mb-[1.4rem]">
        Abrir caixa
      </Button>
    </form>
  );
}

export function MovementForm() {
  const [state, action, pending] = useActionState(addMovement, undefined);
  const round = useRound(state);
  const v = state?.ok ? undefined : state?.values;
  return (
    <form key={round} action={action} className="flex flex-col gap-3">
      {state?.message && !state.ok && <Alert>{state.message}</Alert>}
      <Ok state={state} />
      <div className="grid gap-3 sm:grid-cols-[180px_160px_1fr]">
        <Field label="Tipo" name="kind">
          <Select name="kind" defaultValue={v?.kind || "WITHDRAWAL"}>
            <option value="WITHDRAWAL">Sangria (retirada)</option>
            <option value="DEPOSIT">Suprimento (reforço)</option>
          </Select>
        </Field>
        <Field label="Valor" name="amount" error={state?.errors?.amount}>
          <Input name="amount" inputMode="decimal" placeholder="0,00" defaultValue={v?.amount} />
        </Field>
        <Field label="Motivo" name="reason" error={state?.errors?.reason}>
          <Input name="reason" maxLength={120} placeholder="Ex.: depósito no banco, troco" defaultValue={v?.reason} />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={pending} className="w-full sm:w-auto">
          Registrar
        </Button>
      </div>
    </form>
  );
}

export function CloseCashForm({ expected }: { expected: number }) {
  const [state, action, pending] = useActionState(closeCash, undefined);
  const round = useRound(state);
  const v = state?.values;
  const [counted, setCounted] = useState(v?.countedCash ?? "");
  const c = parseMoney(counted);
  const diff = c === null ? null : cents(c) - expected;
  return (
    <form key={round} action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
        <Field label="Dinheiro contado na gaveta" name="countedCash" error={state?.errors?.countedCash}>
          <Input name="countedCash" inputMode="decimal" placeholder="0,00" defaultValue={v?.countedCash} onChange={(e) => setCounted(e.target.value)} />
        </Field>
        <Field label="Observações do fechamento" name="closingNotes" error={state?.errors?.closingNotes} hint="Obrigatório se houver diferença.">
          <Input name="closingNotes" maxLength={300} defaultValue={v?.closingNotes} />
        </Field>
      </div>
      {diff !== null && (
        <p aria-live="polite" className={`text-sm ${diff === 0 ? "text-ok" : "text-danger"}`}>
          {diff === 0 ? "Bate com o esperado." : diff > 0 ? `Sobra de ${money(diff)}.` : `Falta de ${money(-diff)}.`}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          Fechar caixa
        </Button>
      </div>
    </form>
  );
}

type Row = { method: Method | ""; amount: string; installments: string; received: string; reference: string };

function rowsFrom(v: Record<string, string> | undefined, accepted: Method[], total: number): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < 6; i++) {
    const method = v?.[`part-${i}-method`] as Method | undefined;
    const amount = v?.[`part-${i}-amount`];
    if (!method && !amount) continue;
    rows.push({ method: method ?? "", amount: amount ?? "", installments: v?.[`part-${i}-installments`] ?? "1", received: v?.[`part-${i}-received`] ?? "", reference: v?.[`part-${i}-reference`] ?? "" });
  }
  if (rows.length) return rows;
  return [{ method: accepted[0] ?? "", amount: total > 0 ? (total / 100).toFixed(2).replace(".", ",") : "", installments: "1", received: "", reference: "" }];
}

export type ReceiveProps = {
  appointment: { id: string; label: string; gross: number; clientName: string; amountLabel: string } | null;
  kind: "SALE" | "DEPOSIT";
  pkg: { id: string; name: string; gross: number; detail: string } | null;
  pixCharge: boolean;
  clients: { id: string; name: string }[];
  accepted: Method[];
  maxInstallments: number;
};

export function ReceiveForm(props: ReceiveProps) {
  const [state, action, pending] = useActionState(receive, undefined);
  const round = useRound(state);
  return (
    <form action={action} className="flex flex-col gap-5">
      {state?.message && <Alert>{state.message}</Alert>}
      <input type="hidden" name="kind" value={props.kind} />
      <ReceiveFields key={round} {...props} state={state} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {props.pixCharge && (
          <Button type="submit" name="mode" value="pixcharge" variant="secondary" disabled={pending}>
            Gerar QR Code Pix (baixa automática)
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          Confirmar recebimento
        </Button>
      </div>
      {props.pixCharge && <p className="text-xs text-ink-soft sm:text-right">Para o QR Code, as formas de pagamento abaixo são ignoradas: o total inteiro vai no Pix.</p>}
    </form>
  );
}

function ReceiveFields({ appointment, pkg, clients, accepted, maxInstallments, state }: ReceiveProps & { state: FormState }) {
  const v = state?.values;
  const [grossRaw, setGrossRaw] = useState(v?.gross ?? "");
  const [discountRaw, setDiscountRaw] = useState(v?.discount ?? "");
  const fixed = appointment?.gross ?? pkg?.gross ?? null;
  const gross = fixed ?? cents(parseMoney(grossRaw) ?? 0);
  const discount = parseDiscount(discountRaw, gross);
  const total = gross - ("cents" in discount ? discount.cents : 0);
  const [rows, setRows] = useState<Row[]>(() => rowsFrom(v, accepted, fixed ?? 0));
  const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const paid = rows.reduce((s, r) => s + cents(parseMoney(r.amount) ?? 0), 0);
  const left = total - paid;
  const fillLast = (i: number) => set(i, { amount: ((cents(parseMoney(rows[i].amount) ?? 0) + left) / 100).toFixed(2).replace(".", ",") });

  return (
    <>
      {appointment ? (
        <div className="rounded-lg border border-line bg-subtle px-4 py-3 text-sm">
          <input type="hidden" name="appointmentId" value={appointment.id} />
          <p className="font-medium">{appointment.clientName}</p>
          <p className="text-ink-soft">{appointment.label}</p>
          <p className="mt-1">
            {appointment.amountLabel}: {money(appointment.gross)}
          </p>
        </div>
      ) : pkg ? (
        <div className="flex flex-col gap-3">
          <input type="hidden" name="packageId" value={pkg.id} />
          <div className="rounded-lg border border-line bg-subtle px-4 py-3 text-sm">
            <p className="font-medium">Pacote {pkg.name}</p>
            <p className="text-ink-soft">{pkg.detail}</p>
            <p className="mt-1">Valor: {money(pkg.gross)}</p>
          </div>
          <Field label="Cliente" name="clientId" error={state?.errors?.clientId}>
            <Select name="clientId" defaultValue={v?.clientId ?? (clients.length === 1 ? clients[0].id : "")}>
              <option value="">Escolha…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cliente" name="clientId" error={state?.errors?.clientId}>
            <Select name="clientId" defaultValue={v?.clientId ?? (clients.length === 1 ? clients[0].id : "")}>
              <option value="">Escolha…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Valor" name="gross" error={state?.errors?.gross}>
            <Input name="gross" inputMode="decimal" placeholder="0,00" value={grossRaw} onChange={(e) => setGrossRaw(e.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Descrição" name="description" error={state?.errors?.description}>
              <Input name="description" maxLength={200} placeholder="Ex.: produto home care, avaliação" defaultValue={v?.description} />
            </Field>
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-[200px_1fr] sm:items-end">
        <Field label="Desconto (opcional)" name="discount" error={state?.errors?.discount ?? ("error" in discount ? [discount.error] : undefined)} hint='Em reais ou percentual, ex.: "10%".'>
          <Input name="discount" placeholder="0,00 ou 10%" value={discountRaw} onChange={(e) => setDiscountRaw(e.target.value)} />
        </Field>
        <p className="text-lg font-semibold sm:mb-[1.4rem] sm:text-right">
          Total: <span data-testid="total">{money(Math.max(total, 0))}</span>
        </p>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">Formas de pagamento</legend>
        {rows.map((r, i) => {
          const amount = cents(parseMoney(r.amount) ?? 0);
          const received = parseMoney(r.received);
          const troco = r.method === "CASH" && received !== null ? cents(received) - amount : null;
          return (
            <div key={i} className="flex flex-col gap-3 rounded-lg border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_150px_auto]">
                <Field label={`Forma ${i + 1}`} name={`part-${i}-method`}>
                  <Select name={`part-${i}-method`} value={r.method} onChange={(e) => set(i, { method: e.target.value as Method })}>
                    <option value="">Escolha…</option>
                    {accepted.map((m) => (
                      <option key={m} value={m}>
                        {METHOD_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Valor" name={`part-${i}-amount`}>
                  <Input name={`part-${i}-amount`} inputMode="decimal" placeholder="0,00" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} />
                </Field>
                <div className="flex items-end gap-2">
                  {left !== 0 && (
                    <Button type="button" variant="ghost" onClick={() => fillLast(i)} className="flex-1 sm:flex-none">
                      Completar
                    </Button>
                  )}
                  {rows.length > 1 && (
                    <Button type="button" variant="ghost" className="flex-1 text-danger sm:flex-none" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label={`Remover forma ${i + 1}`}>
                      Remover
                    </Button>
                  )}
                </div>
              </div>
              {r.method === "CASH" && (
                <div className="grid gap-3 sm:grid-cols-[200px_1fr] sm:items-end">
                  <Field label="Valor entregue (opcional)" name={`part-${i}-received`}>
                    <Input name={`part-${i}-received`} inputMode="decimal" placeholder="0,00" value={r.received} onChange={(e) => set(i, { received: e.target.value })} />
                  </Field>
                  {troco !== null && <p className={`text-sm sm:mb-3 ${troco < 0 ? "text-danger" : "font-medium"}`}>{troco < 0 ? "Valor entregue menor que o valor em dinheiro." : `Troco: ${money(troco)}`}</p>}
                </div>
              )}
              {r.method === "CREDIT" && (
                <Field label="Parcelas" name={`part-${i}-installments`}>
                  <Select name={`part-${i}-installments`} value={r.installments} onChange={(e) => set(i, { installments: e.target.value })} className="sm:w-40">
                    {Array.from({ length: Math.max(1, maxInstallments) }, (_, k) => k + 1).map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? "À vista" : `${n}x de ${money(Math.round(amount / n))}`}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {(r.method === "PIX" || r.method === "DEBIT" || r.method === "CREDIT") && (
                <Field label="Autorização / identificador (opcional)" name={`part-${i}-reference`}>
                  <Input name={`part-${i}-reference`} maxLength={60} value={r.reference} onChange={(e) => set(i, { reference: e.target.value })} />
                </Field>
              )}
            </div>
          );
        })}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {rows.length < 6 && (
            <Button type="button" variant="secondary" onClick={() => setRows((x) => [...x, { method: "", amount: left > 0 ? (left / 100).toFixed(2).replace(".", ",") : "", installments: "1", received: "", reference: "" }])}>
              Dividir em outra forma
            </Button>
          )}
          <p aria-live="polite" data-testid="restante" className={`text-sm ${left === 0 ? "text-ok" : "text-danger"}`}>
            {left === 0 ? "Formas fecham o total." : left > 0 ? `Faltam ${money(left)}.` : `Passou ${money(-left)} do total.`}
          </p>
        </div>
      </fieldset>
    </>
  );
}

export function QuickClientCashForm({ pacote }: { pacote: string }) {
  const [state, action, pending] = useActionState(quickClientCash, undefined);
  const round = useRound(state);
  const v = state?.values;
  return (
    <form key={round} action={action} className="flex flex-col gap-3">
      <input type="hidden" name="pacote" value={pacote} />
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
