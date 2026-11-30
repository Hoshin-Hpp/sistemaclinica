"use client";

import { useState, useTransition } from "react";
import { refreshTemplates, submitTemplates, type TemplatesResult } from "./actions";
import { Alert, Button } from "@/components/ui";

export function TemplateActions({ canSubmit }: { canSubmit: boolean }) {
  const [result, setResult] = useState<TemplatesResult>(undefined);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<TemplatesResult>) => start(async () => setResult(await fn()));
  return (
    <div className="flex flex-col gap-3">
      {result &&
        (result.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{result.message}</p>
        ) : (
          <Alert>{result.message}</Alert>
        ))}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" disabled={pending} onClick={() => run(refreshTemplates)}>
          Atualizar situação
        </Button>
        {canSubmit && (
          <Button type="button" disabled={pending} onClick={() => run(submitTemplates)}>
            {pending ? "Enviando..." : "Enviar modelos para aprovação"}
          </Button>
        )}
      </div>
    </div>
  );
}
