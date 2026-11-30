"use client";

import { useEffect, useRef, useState } from "react";
import { MATCH_THRESHOLD, distance, type Descriptor } from "@/lib/face/match";
import { isFrontal, randomTurn, turnDone, yaw, type Turn } from "@/lib/face/liveness";

// Câmera com reconhecimento facial feito no próprio aparelho. Só os descritores
// (128 números por amostra) saem do navegador; nenhuma imagem é enviada ao servidor.

type FaceApi = typeof import("@vladmandic/face-api");
let loading: Promise<FaceApi> | null = null;

function loadFaceApi() {
  loading ??= (async () => {
    const faceapi = await import("@vladmandic/face-api");
    await (faceapi.tf as unknown as { ready: () => Promise<void> }).ready();
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri("/models/face"),
      faceapi.nets.faceLandmark68Net.loadFromUri("/models/face"),
      faceapi.nets.faceRecognitionNet.loadFromUri("/models/face"),
    ]);
    return faceapi;
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

type Phase =
  | { name: "loading" }
  | { name: "error"; message: string }
  | { name: "frontal"; collected: number }
  | { name: "turn"; turn: Turn }
  | { name: "done" };

const TURN_LABEL: Record<Turn, string> = { left: "esquerda", right: "direita" };
const TURN_TIMEOUT_MS = 8000;
const INTERVAL_MS = 150;

export function FaceCamera({
  samples = 1,
  onCapture,
  compact = false,
}: {
  /** Quantas amostras de frente coletar (1 para bater ponto, 5 para o cadastro). */
  samples?: number;
  onCapture: (descriptors: Descriptor[]) => void;
  compact?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>({ name: "loading" });
  const [hint, setHint] = useState("");
  const done = useRef(onCapture);
  useEffect(() => {
    done.current = onCapture;
  }, [onCapture]);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPhase({ name: "error", message: "Este navegador não dá acesso à câmera. Use o Chrome ou o Safari atualizados." });
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      } catch {
        setPhase({ name: "error", message: "Não foi possível abrir a câmera. Libere o acesso à câmera nas permissões do navegador e tente de novo." });
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => {});

      let faceapi: FaceApi;
      try {
        faceapi = await loadFaceApi();
      } catch {
        setPhase({ name: "error", message: "Não foi possível carregar o reconhecimento facial. Confira a internet e recarregue a página." });
        return;
      }
      if (stopped) return;

      const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
      const collected: Descriptor[] = [];
      let lastSampleAt = 0;
      let turn: Turn | null = null;
      let turnSince = 0;
      setPhase({ name: "frontal", collected: 0 });

      const tick = async () => {
        if (stopped) return;
        try {
          const result = await faceapi.detectSingleFace(video, options).withFaceLandmarks().withFaceDescriptor();
          if (stopped) return;
          if (!result) {
            setHint("Nenhum rosto encontrado. Fique de frente, com o rosto bem iluminado.");
          } else if (result.detection.box.width < video.videoWidth * 0.2) {
            setHint("Aproxime o rosto da câmera.");
          } else {
            const value = yaw(result.landmarks.positions);
            const descriptor = Array.from(result.descriptor);
            if (!turn) {
              if (!isFrontal(value)) setHint("Olhe de frente para a câmera.");
              else if (Date.now() - lastSampleAt > 300) {
                // Todas as amostras precisam ser do mesmo rosto da primeira.
                if (collected.length && distance(collected[0], descriptor) > MATCH_THRESHOLD) {
                  collected.length = 0;
                  setHint("Só uma pessoa por vez na frente da câmera.");
                } else {
                  collected.push(descriptor);
                  lastSampleAt = Date.now();
                  setHint("");
                }
                setPhase({ name: "frontal", collected: collected.length });
                if (collected.length >= samples) {
                  turn = randomTurn();
                  turnSince = Date.now();
                  setPhase({ name: "turn", turn });
                }
              }
            } else if (turnDone(value, turn)) {
              // O rosto virado precisa ser da mesma pessoa que olhou de frente.
              if (distance(collected[0], descriptor) > 0.6) {
                collected.length = 0;
                turn = null;
                setHint("O rosto mudou no meio da leitura. Vamos começar de novo.");
                setPhase({ name: "frontal", collected: 0 });
              } else {
                setPhase({ name: "done" });
                stream?.getTracks().forEach((t) => t.stop());
                done.current(collected.slice(0, samples));
                return;
              }
            } else if (Date.now() - turnSince > TURN_TIMEOUT_MS) {
              collected.length = 0;
              turn = null;
              setHint("Não deu tempo. Olhe de frente para a câmera de novo.");
              setPhase({ name: "frontal", collected: 0 });
            } else setHint("");
          }
        } catch {
          setHint("Falha na leitura. Tentando de novo...");
        }
        timer = setTimeout(tick, INTERVAL_MS);
      };
      tick();
    }

    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [samples]);

  const message =
    phase.name === "loading"
      ? "Abrindo a câmera..."
      : phase.name === "error"
        ? phase.message
        : phase.name === "frontal"
          ? samples > 1
            ? `Olhe de frente para a câmera (${phase.collected} de ${samples}).`
            : "Olhe de frente para a câmera."
          : phase.name === "turn"
            ? `Agora vire o rosto devagar para a sua ${TURN_LABEL[phase.turn]}.`
            : "Pronto!";

  return (
    <div className="flex flex-col items-center gap-3">
      <div className={`relative w-full overflow-hidden rounded-2xl bg-ink/90 ${compact ? "max-w-sm" : "max-w-xl"}`}>
        {/* Espelhada, como um espelho: fica natural seguir o pedido de virar para a direita ou a esquerda. */}
        <video ref={videoRef} muted playsInline className="aspect-[4/3] w-full -scale-x-100 object-cover" aria-label="Imagem da câmera" />
        {phase.name === "turn" && (
          <div aria-hidden className="pointer-events-none absolute inset-y-0 flex items-center px-4 text-6xl text-white drop-shadow" style={phase.turn === "right" ? { right: 0 } : { left: 0 }}>
            {phase.turn === "right" ? "→" : "←"}
          </div>
        )}
      </div>
      <p role="status" aria-live="polite" className={`text-center text-base font-medium ${phase.name === "error" ? "text-danger" : ""}`}>
        {message}
      </p>
      {hint && phase.name !== "error" && <p className="text-center text-sm text-ink-soft">{hint}</p>}
    </div>
  );
}
