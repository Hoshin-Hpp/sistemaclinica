"use client";

import { useCallback, useState, useTransition } from "react";
import { FaceCamera } from "@/components/face-camera";
import { Alert, Button } from "@/components/ui";
import type { Descriptor } from "@/lib/face/match";
import { punchSelf, type PunchResult } from "../ponto/actions";

type Location = { latitude: number; longitude: number; accuracy: number };

function locate(): Promise<Location> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("sem geolocalização"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

/** Ponto pelo celular: pega a localização, confere o rosto e registra. */
export function SelfPunch({ nextLabel }: { nextLabel: string }) {
  const [step, setStep] = useState<"idle" | "locating" | "camera">("idle");
  const [location, setLocation] = useState<Location | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<PunchResult | null>(null);
  const [pending, startTransition] = useTransition();

  async function begin() {
    setError("");
    setResult(null);
    setStep("locating");
    try {
      setLocation(await locate());
      setStep("camera");
    } catch {
      setStep("idle");
      setError("Não consegui sua localização. Libere a localização do navegador para este site e tente de novo.");
    }
  }

  const onCapture = useCallback(
    (descriptors: Descriptor[]) => {
      startTransition(async () => {
        try {
          setResult(await punchSelf(JSON.stringify(descriptors.slice(0, 1)), location));
        } catch {
          setResult({ ok: false, error: "Falha de conexão. Tente de novo." });
        }
        setStep("idle");
      });
    },
    [location],
  );

  if (pending) return <p role="status" className="py-10 text-center">Registrando...</p>;
  if (step === "camera") return <FaceCamera onCapture={onCapture} compact />;

  return (
    <div className="flex flex-col gap-3">
      {result?.ok && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-ok">
          {result.duplicate ? `${result.kind} já registrada às ${result.time}.` : `${result.kind} registrada às ${result.time}.`}
        </p>
      )}
      {result && !result.ok && <Alert>{result.error}</Alert>}
      {error && <Alert>{error}</Alert>}
      <Button type="button" onClick={begin} disabled={step === "locating"} className="min-h-14 w-full text-base sm:w-auto">
        {step === "locating" ? "Pegando a localização..." : `Registrar ${nextLabel.toLowerCase()}`}
      </Button>
      <p className="text-xs text-ink-soft">A localização é gravada junto com a marcação.</p>
    </div>
  );
}
