"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login } from "../actions";
import { Alert, Button, Card, Field, Input } from "@/components/ui";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <Card>
      <h1 className="mb-5 text-xl font-semibold">Entrar</h1>
      <form action={action} className="flex flex-col gap-4">
        {state?.message && <Alert>{state.message}</Alert>}
        <Field label="E-mail" name="email" error={state?.errors?.email}>
          <Input name="email" defaultValue={state?.values?.email} type="email" autoComplete="email" required />
        </Field>
        <Field label="Senha" name="password" error={state?.errors?.password}>
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Entrando..." : "Entrar"}
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-soft">
        Clínica nova?{" "}
        <Link href="/cadastro" className="font-medium text-brand-600 hover:underline">
          Criar conta
        </Link>
      </p>
    </Card>
  );
}
