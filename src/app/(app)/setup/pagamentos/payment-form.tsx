"use client";

import { useActionState, useState } from "react";
import { savePayments } from "./actions";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { METHOD_LABELS, METHODS, PROVIDER_LABELS, PROVIDERS } from "@/lib/payment-validation";
import { PIX_KEY_LABELS, PIX_KEY_TYPES } from "@/lib/pix";

type Values = Record<string, string | undefined>;
const check = "flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 text-sm has-checked:border-brand-600 has-checked:bg-brand-600/5";

export function PaymentForm({ initial, hasKey }: { initial: Values; hasKey: boolean }) {
  const [state, action, pending] = useActionState(savePayments, undefined);
  const v: Values = state && !state.ok && state.values ? state.values : initial;
  const [provider, setProvider] = useState(v.provider ?? "NONE");
  const [deposit, setDeposit] = useState(v.depositMode ?? "NONE");
  const [credit, setCredit] = useState(v["method-CREDIT"] === "on");
  // O React limpa o formulário depois de cada envio: os campos são recriados com os valores certos.
  const [seen, setSeen] = useState({ state, round: 0 });
  if (state !== seen.state) {
    setSeen({ state, round: seen.round + 1 });
    setProvider(v.provider ?? "NONE");
    setDeposit(v.depositMode ?? "NONE");
    setCredit(v["method-CREDIT"] === "on");
  }
  const e = state?.errors;
  const keyLabel = provider === "ASAAS" ? "Chave de API do Asaas" : "Token de acesso (Access Token) do Mercado Pago";

  return (
    <form key={seen.round} action={action} className="flex flex-col gap-6">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-base font-semibold">Formas aceitas no caixa</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {METHODS.map((m) => (
            <label key={m} className={check}>
              <input
                type="checkbox"
                name={`method-${m}`}
                defaultChecked={v[`method-${m}`] === "on"}
                onChange={m === "CREDIT" ? (ev) => setCredit(ev.target.checked) : undefined}
                className="size-5 accent-brand-600"
              />
              {METHOD_LABELS[m]}
            </label>
          ))}
        </div>
        {e?.acceptedMethods?.map((m) => <p key={m} className="text-xs text-danger">{m}</p>)}
        {credit && (
          <div className="sm:w-1/2">
            <Field label="Parcelamento máximo no crédito" name="maxInstallments" error={e?.maxInstallments}>
              <Input name="maxInstallments" type="number" min={1} max={24} defaultValue={v.maxInstallments ?? "1"} />
            </Field>
          </div>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-base font-semibold">Chave Pix da clínica</legend>
        <p className="text-sm text-ink-soft">Usada para gerar o Pix copia e cola e o QR Code no caixa, mesmo sem provedor.</p>
        <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <Field label="Tipo" name="pixKeyType" error={e?.pixKeyType}>
            <Select name="pixKeyType" defaultValue={v.pixKeyType ?? ""}>
              <option value="">Escolha</option>
              {PIX_KEY_TYPES.map((t) => (
                <option key={t} value={t}>{PIX_KEY_LABELS[t]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Chave" name="pixKey" error={e?.pixKey}>
            <Input name="pixKey" defaultValue={v.pixKey} autoComplete="off" />
          </Field>
          <Field label="Nome no Pix" name="pixMerchantName" error={e?.pixMerchantName} hint="Até 25 letras, sem acento.">
            <Input name="pixMerchantName" defaultValue={v.pixMerchantName} maxLength={25} />
          </Field>
          <Field label="Cidade no Pix" name="pixMerchantCity" error={e?.pixMerchantCity} hint="Até 15 letras.">
            <Input name="pixMerchantCity" defaultValue={v.pixMerchantCity} maxLength={15} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-base font-semibold">Provedor de pagamento</legend>
        <p className="text-sm text-ink-soft">
          Com provedor, o Pix gerado pelo sistema é confirmado sozinho (baixa automática) e dá para cobrar cartão online. Sem provedor, a recepção confere
          o Pix recebido.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Provedor" name="provider" error={e?.provider}>
            <Select name="provider" defaultValue={provider} onChange={(ev) => setProvider(ev.target.value)}>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>{PROVIDER_LABELS[p]}</option>
              ))}
            </Select>
          </Field>
          {provider !== "NONE" && (
            <Field label="Ambiente" name="environment">
              <Select name="environment" defaultValue={v.environment ?? "PRODUCTION"}>
                <option value="PRODUCTION">Produção (cobranças reais)</option>
                <option value="SANDBOX">Testes (sandbox)</option>
              </Select>
            </Field>
          )}
          {provider !== "NONE" && (
            <div className="sm:col-span-2">
              <Field label={keyLabel} name="apiKey" error={e?.apiKey} hint={hasKey ? "Em branco = manter a chave atual." : provider === "ASAAS" ? "No Asaas: Integrações > Chave de API." : "No Mercado Pago: Suas integrações > Credenciais."}>
                <Input name="apiKey" type="password" autoComplete="off" />
              </Field>
            </div>
          )}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-base font-semibold">Sinal no agendamento</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Cobrar sinal" name="depositMode" error={e?.depositMode}>
            <Select name="depositMode" defaultValue={deposit} onChange={(ev) => setDeposit(ev.target.value)}>
              <option value="NONE">Não cobrar</option>
              <option value="PERCENT">Percentual do serviço</option>
              <option value="FIXED">Valor fixo</option>
            </Select>
          </Field>
          {deposit !== "NONE" && (
            <Field label={deposit === "PERCENT" ? "Percentual (%)" : "Valor (R$)"} name="depositValue" error={e?.depositValue}>
              <Input name="depositValue" defaultValue={v.depositValue} inputMode="decimal" placeholder={deposit === "PERCENT" ? "30" : "50,00"} />
            </Field>
          )}
          {deposit !== "NONE" && (
            <Field label="Retém o sinal se cancelar com menos de (horas)" name="depositRefundHours" error={e?.depositRefundHours} hint="Falta também retém o sinal.">
              <Input name="depositRefundHours" type="number" min={0} max={168} defaultValue={v.depositRefundHours ?? "24"} />
            </Field>
          )}
          <Field label="Pedido do WhatsApp segura o horário por (minutos)" name="holdMinutes" error={e?.holdMinutes} hint="Até pagar o sinal ou a recepção confirmar.">
            <Input name="holdMinutes" type="number" min={5} max={1440} defaultValue={v.holdMinutes ?? "15"} />
          </Field>
        </div>
      </fieldset>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Salvando..." : provider !== "NONE" ? "Salvar e testar o provedor" : "Salvar"}
        </Button>
      </div>
    </form>
  );
}
