"use client";

import { useActionState } from "react";
import { connectWhatsApp } from "./actions";
import { Alert, Button, Field, Input } from "@/components/ui";

type Values = Partial<Record<"wabaId" | "phoneNumberId", string>>;

export function ConnectForm({ initial, hasSecrets }: { initial: Values; hasSecrets: boolean }) {
  const [state, action, pending] = useActionState(connectWhatsApp, undefined);
  const v: Values = state?.values ?? initial;
  const e = state?.errors;
  const keep = hasSecrets ? "Em branco = manter o atual." : undefined;
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="ID da conta do WhatsApp Business" name="wabaId" error={e?.wabaId}>
          <Input name="wabaId" defaultValue={v.wabaId} inputMode="numeric" autoComplete="off" required placeholder="102938475610293" />
        </Field>
        <Field label="ID do número de telefone" name="phoneNumberId" error={e?.phoneNumberId}>
          <Input name="phoneNumberId" defaultValue={v.phoneNumberId} inputMode="numeric" autoComplete="off" required placeholder="109876543210987" />
        </Field>
        <Field label="Token de acesso permanente" name="accessToken" error={e?.accessToken} hint={keep ?? "Do usuário do sistema, com as permissões de WhatsApp."}>
          <Input name="accessToken" type="password" autoComplete="off" required={!hasSecrets} />
        </Field>
        <Field label="Chave secreta do app" name="appSecret" error={e?.appSecret} hint={keep ?? "Em Configurações > Básico do app na Meta."}>
          <Input name="appSecret" type="password" autoComplete="off" required={!hasSecrets} />
        </Field>
      </div>
      <p className="text-xs text-ink-soft">Token e chave ficam guardados criptografados e nunca aparecem de novo na tela.</p>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Testando a conexão..." : hasSecrets ? "Salvar e testar de novo" : "Conectar e testar"}
        </Button>
      </div>
    </form>
  );
}
