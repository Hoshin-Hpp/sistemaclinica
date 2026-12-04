"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { checkPixCharge } from "../../actions";

/** Consulta o provedor a cada 5 segundos e abre o recibo quando o Pix cai. */
export function PixPoller({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const r = await checkPixCharge(id).catch(() => null);
      if (stop || !r) return;
      setError(r.error ?? null);
      if (r.status === "PAID" && r.paymentId) router.replace(`/caixa/recibo/${r.paymentId}?novo=1`);
      else if (r.status !== "PENDING") router.refresh();
    };
    const t = setInterval(tick, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [id, router]);
  return (
    <p aria-live="polite" className="text-sm text-ink-soft">
      {error ? `Não deu para consultar o provedor agora (${error}). Tentando de novo…` : "Esperando o pagamento. A tela atualiza sozinha quando o Pix cair."}
    </p>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={async () => {
        await navigator.clipboard?.writeText(text).catch(() => null);
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }}
    >
      {done ? "Copiado" : "Copiar Pix copia e cola"}
    </Button>
  );
}
