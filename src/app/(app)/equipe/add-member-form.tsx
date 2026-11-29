"use client";

import { useActionState, useEffect, useRef } from "react";
import { addMember } from "./actions";
import { Alert, Button, Field, Input, Select } from "@/components/ui";

export function AddMemberForm({ roles }: { roles: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState(addMember, undefined);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-4">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">
            {state.message}
          </p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <Field label="Nome" name="name" error={state?.errors?.name}>
        <Input name="name" defaultValue={state?.values?.name} required />
      </Field>
      <Field label="E-mail" name="email" error={state?.errors?.email}>
        <Input name="email" defaultValue={state?.values?.email} type="email" required />
      </Field>
      <Field label="Perfil" name="role" error={state?.errors?.role}>
        <Select key={state?.values?.role ?? ""} name="role" required defaultValue={state?.values?.role ?? ""}>
          <option value="" disabled>
            Escolha...
          </option>
          {roles.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Senha inicial" name="password" error={state?.errors?.password} hint="A pessoa poderá trocar depois.">
        <Input name="password" type="password" required autoComplete="new-password" />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Salvando..." : "Adicionar"}
      </Button>
    </form>
  );
}
