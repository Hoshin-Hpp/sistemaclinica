"use client";

import { useCallback, useState, useTransition } from "react";
import { FaceCamera } from "@/components/face-camera";
import { Alert, Button } from "@/components/ui";
import type { Descriptor } from "@/lib/face/match";
import { enrollFace, type EnrollResult } from "./actions";

export const ENROLL_SAMPLES = 5;

/**
 * Cadastro facial. Sem consentimento registrado, mostra o termo antes de abrir a câmera.
 * `inPerson`: a gestão faz o cadastro com a pessoa presente (ela lê e aceita ali).
 */
export function Enroll({
  professionalId,
  name,
  needsConsent,
  inPerson,
  onDone,
}: {
  professionalId: string | null;
  name: string;
  needsConsent: boolean;
  inPerson: boolean;
  onDone?: () => void;
}) {
  const [consent, setConsent] = useState(!needsConsent);
  const [started, setStarted] = useState(false);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<EnrollResult | null>(null);
  const [pending, startTransition] = useTransition();

  const onCapture = useCallback(
    (descriptors: Descriptor[]) => {
      startTransition(async () => {
        try {
          const r = await enrollFace(professionalId, JSON.stringify(descriptors), needsConsent);
          setResult(r);
          if (r.ok) onDone?.();
        } catch {
          setResult({ ok: false, error: "Falha de conexão. Tente de novo." });
        }
      });
    },
    [professionalId, needsConsent, onDone],
  );

  if (result?.ok)
    return (
      <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
        {result.message}
      </p>
    );

  if (!started)
    return (
      <div className="flex flex-col gap-4">
        {needsConsent && (
          <div className="rounded-lg border border-line bg-subtle p-4 text-sm">
            <p className="font-medium">Termo de uso da biometria facial</p>
            <p className="mt-2 text-ink-soft">
              O rosto é usado só para registrar o ponto. O sistema guarda uma assinatura numérica do rosto, não a foto, e ela pode ser excluída a
              qualquer momento pelo próprio profissional em Meu ponto. O consentimento fica registrado com data e versão do termo.
            </p>
            <label className="mt-3 flex min-h-11 items-center gap-3">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="size-5 accent-brand-600" />
              {inPerson ? `${name} leu e aceitou o termo aqui, presencialmente.` : "Li e aceito o termo."}
            </label>
          </div>
        )}
        <p className="text-sm text-ink-soft">
          Serão {ENROLL_SAMPLES} leituras de frente e, no fim, um pedido para virar o rosto. Fique sozinho na frente da câmera, sem óculos escuros
          ou boné.
        </p>
        <div>
          <Button type="button" disabled={!consent} onClick={() => setStarted(true)} className="w-full sm:w-auto">
            Abrir a câmera
          </Button>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      {pending ? (
        <p role="status" className="py-16 text-center">Salvando o cadastro...</p>
      ) : result && !result.ok ? (
        <div className="flex flex-col items-start gap-3">
          <Alert>{result.error}</Alert>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setResult(null);
              setRound((r) => r + 1);
            }}
          >
            Tentar de novo
          </Button>
        </div>
      ) : (
        <FaceCamera key={round} samples={ENROLL_SAMPLES} onCapture={onCapture} compact />
      )}
    </div>
  );
}
