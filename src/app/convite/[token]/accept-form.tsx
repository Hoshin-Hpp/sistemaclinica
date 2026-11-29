"use client";

import { useActionState } from "react";
import { acceptInvite } from "./actions";
import { Alert, Button, Card, Field, Input } from "@/components/ui";

export function AcceptForm({ token, clinicName, name, email, existingAccount }: { token: string; clinicName: string; name: string; email: string | null; existingAccount: boolean }) {
  const [state, action, pending] = useActionState(acceptInvite.bind(null, token), undefined);
  const e = state?.errors;
  return (
    <Card>
      <h1 className="text-xl font-semibold">Olá, {name.split(" ")[0]}!</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Você recebeu um convite para a equipe da <strong className="text-ink">{clinicName}</strong>.{" "}
        {existingAccount ? "Você já tem conta: confirme com a sua senha." : "Crie sua senha para entrar no sistema."}
      </p>
      <form action={action} className="mt-5 flex flex-col gap-4">
        {state?.message && <Alert>{state.message}</Alert>}
        {email ? (
          <p className="text-sm">
            E-mail de acesso: <strong>{email}</strong>
          </p>
        ) : (
          <Field label="E-mail" name="email" error={e?.email}>
            <Input name="email" type="email" required autoComplete="email" defaultValue={state?.values?.email} />
          </Field>
        )}
        <Field label={existingAccount ? "Sua senha atual" : "Crie uma senha"} name="password" error={e?.password} hint={existingAccount ? undefined : "Mínimo de 8 caracteres, com letras e números."}>
          <Input name="password" type="password" required autoComplete={existingAccount ? "current-password" : "new-password"} />
        </Field>
        {!existingAccount && (
          <Field label="Repita a senha" name="confirm" error={e?.confirm}>
            <Input name="confirm" type="password" required autoComplete="new-password" />
          </Field>
        )}

        <div className="rounded-lg border border-line bg-subtle/50 p-4 text-sm">
          <p className="font-medium">Termo de uso da biometria facial para o ponto</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">
            <li>A clínica usa reconhecimento facial para registrar entrada, almoço e saída.</li>
            <li>Guardamos só um modelo numérico do seu rosto, criptografado. A foto usada no cadastro não é guardada.</li>
            <li>O dado serve apenas para o ponto e é apagado quando você deixar a clínica.</li>
            <li>Se não aceitar, você registra o ponto com PIN e uma foto no momento da marcação.</li>
          </ul>
          <label className="mt-3 flex min-h-11 items-start gap-3">
            <input type="checkbox" name="faceConsent" className="mt-0.5 size-5 shrink-0 accent-brand-600" />
            <span>Li e aceito o uso da minha biometria facial para o registro de ponto (opcional).</span>
          </label>
        </div>

        <Button type="submit" disabled={pending}>
          {pending ? "Entrando..." : "Aceitar convite e entrar"}
        </Button>
      </form>
    </Card>
  );
}
