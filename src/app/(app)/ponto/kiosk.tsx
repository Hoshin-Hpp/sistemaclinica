"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { FaceCamera } from "@/components/face-camera";
import type { Descriptor } from "@/lib/face/match";
import { punchByFace, type PunchResult } from "./actions";

/** Tela de ponto da recepção: lê o rosto, registra e volta a esperar a próxima pessoa. */
export function Kiosk() {
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<PunchResult | null>(null);
  const [pending, startTransition] = useTransition();

  const onCapture = useCallback((descriptors: Descriptor[]) => {
    startTransition(async () => {
      try {
        setResult(await punchByFace(JSON.stringify(descriptors.slice(0, 1))));
      } catch {
        setResult({ ok: false, error: "Falha de conexão. Tente de novo." });
      }
    });
  }, []);

  // Mostra o resultado por alguns segundos e reabre a câmera para a próxima pessoa.
  useEffect(() => {
    if (!result) return;
    const t = setTimeout(() => {
      setResult(null);
      setRound((r) => r + 1);
    }, result.ok ? 5000 : 6000);
    return () => clearTimeout(t);
  }, [result]);

  if (pending) return <p role="status" className="py-24 text-center text-lg">Conferindo...</p>;
  if (result)
    return (
      <div role="status" className={`mx-auto flex max-w-xl flex-col items-center gap-2 rounded-2xl border px-6 py-16 text-center ${result.ok ? "border-ok/30 bg-ok/10" : "border-danger/30 bg-danger/10"}`}>
        {result.ok ? (
          <>
            <p className="text-2xl font-semibold">{result.name}</p>
            <p className="text-lg">
              {result.duplicate ? `${result.kind} já registrada às ${result.time}.` : `${result.kind} registrada às ${result.time}.`}
            </p>
          </>
        ) : (
          <p className="text-lg text-danger">{result.error}</p>
        )}
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setRound((r) => r + 1);
          }}
          className="mt-4 min-h-11 rounded-lg px-4 text-sm font-medium text-brand-600 hover:bg-subtle"
        >
          Próxima pessoa
        </button>
      </div>
    );
  return <FaceCamera key={round} onCapture={onCapture} />;
}
