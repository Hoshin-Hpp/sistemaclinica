"use client";

import { useActionState, useState } from "react";
import { Alert, Button } from "@/components/ui";
import { sendReply } from "../actions";

export function ReplyForm({ contact, open }: { contact: string; open: boolean }) {
  const [state, action, pending] = useActionState(sendReply, undefined);
  const [seen, setSeen] = useState({ state, round: 0 });
  if (state !== seen.state) setSeen({ state, round: seen.round + 1 });
  return (
    <form key={seen.round} action={action} className="flex flex-col gap-2">
      <input type="hidden" name="contact" value={contact} />
      {state?.message && <Alert>{state.message}</Alert>}
      <label htmlFor="text" className="sr-only">
        Resposta
      </label>
      <textarea
        id="text"
        name="text"
        rows={3}
        maxLength={4000}
        disabled={!open}
        defaultValue={state?.ok ? "" : state?.values?.text}
        placeholder={open ? "Escreva a resposta…" : "Fora da janela de 24 h"}
        className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-base text-ink placeholder:text-ink-faint focus:border-brand-600 focus:outline-2 focus:outline-brand-600/20 disabled:bg-subtle sm:text-sm"
      />
      {state?.errors?.text && <p className="text-xs text-danger">{state.errors.text[0]}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || !open} className="w-full sm:w-auto">
          {pending ? "Enviando..." : "Enviar"}
        </Button>
      </div>
    </form>
  );
}
