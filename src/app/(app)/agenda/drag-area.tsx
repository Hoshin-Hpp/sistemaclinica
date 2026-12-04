"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type DragEvent, type ReactNode } from "react";
import { dragMove } from "./actions";

type Result = { ok: boolean; message: string; link?: string | null; waitlist?: string };

/**
 * Arrastar e soltar na agenda do dia (RF-AGE-06): solta o cartão numa coluna e hora, o servidor
 * confere conflito e avisa o cliente. No celular, a remarcação é pela tela do agendamento.
 */
export function DragArea({ date, enabled, pxPerMin, children }: { date: string; enabled: boolean; pxPerMin: number; children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Result | null>(null);
  const [over, setOver] = useState<string | null>(null);

  if (!enabled) return <>{children}</>;

  const column = (e: DragEvent) => (e.target as HTMLElement).closest<HTMLElement>("[data-drop-pro]");

  return (
    <div
      onDragStart={(e) => {
        const card = (e.target as HTMLElement).closest<HTMLElement>("[data-appt]");
        if (!card || card.dataset.movable !== "1") return;
        e.dataTransfer.setData("application/x-appt", card.dataset.appt!);
        e.dataTransfer.setData("text/offset", String(e.clientY - card.getBoundingClientRect().top));
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        const col = column(e);
        if (!col || !e.dataTransfer.types.includes("application/x-appt")) return;
        e.preventDefault();
        setOver(col.dataset.dropPro!);
      }}
      onDragLeave={() => setOver(null)}
      onDrop={(e) => {
        const col = column(e);
        const id = e.dataTransfer.getData("application/x-appt");
        setOver(null);
        if (!col || !id) return;
        e.preventDefault();
        const offset = Number(e.dataTransfer.getData("text/offset")) || 0;
        const y = e.clientY - col.getBoundingClientRect().top - offset;
        const min = Math.round((Number(col.dataset.dropStart) + y / pxPerMin) / 15) * 15;
        const time = `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
        start(async () => {
          setResult(await dragMove(id, date, time, col.dataset.dropPro!));
          router.refresh();
        });
      }}
      data-over={over ?? undefined}
    >
      {(pending || result) && (
        <div role="status" className={`mb-3 rounded-lg border px-4 py-3 text-sm ${pending ? "border-line bg-subtle" : result?.ok ? "border-ok/30 bg-ok/10 text-ok" : "border-danger/30 bg-danger/10 text-danger"}`}>
          {pending ? "Remarcando..." : result?.message}
          {!pending && result?.link && (
            <a href={result.link} target="_blank" rel="noopener noreferrer" className="ml-2 font-medium underline">
              Avisar pelo WhatsApp
            </a>
          )}
          {!pending && result?.waitlist && (
            <Link href={result.waitlist} className="ml-2 font-medium underline">
              Ver lista de espera para o horário que vagou
            </Link>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
