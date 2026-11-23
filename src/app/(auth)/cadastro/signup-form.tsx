"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signup } from "../actions";
import { Alert, Button, Card, Field, Input } from "@/components/ui";

export function SignupForm() {
  const [state, action, pending] = useActionState(signup, undefined);
  return (
    <Card>
      <h1 className="text-xl font-semibold">Criar conta da clínica</h1>
      <p className="mb-5 mt-1 text-sm text-ink-soft">Você será o administrador. Os demais dados entram no setup.</p>
      <form action={action} className="flex flex-col gap-4">
        {state?.message && <Alert>{state.message}</Alert>}
        <Field label="Nome da clínica" name="clinicName" error={state?.errors?.clinicName}>
          <Input name="clinicName" defaultValue={state?.values?.clinicName} required autoComplete="organization" />
        </Field>
        <Field label="Seu nome" name="name" error={state?.errors?.name}>
          <Input name="name" defaultValue={state?.values?.name} required autoComplete="name" />
        </Field>
        <Field label="E-mail" name="email" error={state?.errors?.email}>
          <Input name="email" defaultValue={state?.values?.email} type="email" required autoComplete="email" />
        </Field>
        <Field label="Senha" name="password" error={state?.errors?.password} hint="Mínimo de 8 caracteres, com letras e números.">
          <Input name="password" type="password" required autoComplete="new-password" />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Criando..." : "Criar conta"}
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-soft">
        Já tem conta?{" "}
        <Link href="/login" className="font-medium text-brand-600 hover:underline">
          Entrar
        </Link>
      </p>
    </Card>
  );
}
