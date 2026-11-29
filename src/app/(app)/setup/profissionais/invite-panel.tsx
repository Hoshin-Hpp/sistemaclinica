"use client";

import { useState, useTransition } from "react";
import { generateInvite, type InviteResult } from "./actions";
import { Button } from "@/components/ui";

// Gera o link de convite e oferece enviar pelo WhatsApp, por e-mail ou copiar.
export function InvitePanel({ professionalId, pending, hasPhone, hasEmail }: { professionalId: string; pending: boolean; hasPhone: boolean; hasEmail: boolean }) {
  const [result, setResult] = useState<InviteResult>(undefined);
  const [copied, setCopied] = useState(false);
  const [busy, start] = useTransition();

  return (
    <div className="mt-3 rounded-lg border border-line bg-subtle/50 p-3">
      {!result?.link ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-soft">{pending ? "Convite enviado e ainda não aceito." : "Ainda sem acesso ao sistema."}</p>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => start(async () => setResult(await generateInvite(professionalId)))}>
            {busy ? "Gerando..." : pending ? "Gerar novo convite" : "Gerar convite"}
          </Button>
          {result?.error && <p className="w-full text-sm text-danger">{result.error}</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm">Convite pronto, válido por 7 dias. Envie para a pessoa:</p>
          <div className="flex flex-wrap gap-2">
            {result.whatsapp && (
              <a href={result.whatsapp} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
                Enviar pelo WhatsApp
              </a>
            )}
            {result.email && (
              <a href={result.email} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-subtle">
                Enviar por e-mail
              </a>
            )}
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(result.link!);
                setCopied(true);
              }}
            >
              {copied ? "Link copiado" : "Copiar link"}
            </Button>
          </div>
          <input readOnly value={result.link} aria-label="Link do convite" className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-xs text-ink-soft" onFocus={(ev) => ev.target.select()} />
          {!hasPhone && !hasEmail && <p className="text-xs text-ink-soft">Cadastre celular ou e-mail para enviar direto daqui.</p>}
          <p className="text-xs text-ink-faint">Gerar um novo convite cancela este link.</p>
        </div>
      )}
    </div>
  );
}
