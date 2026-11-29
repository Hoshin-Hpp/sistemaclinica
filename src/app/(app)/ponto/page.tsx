import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { Kiosk } from "./kiosk";

export const metadata: Metadata = { title: "Ponto" };

export default async function PontoPage() {
  const me = await requirePermission("timeclock:kiosk");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Registro de ponto</h1>
          <p className="mt-1 text-sm text-ink-soft">Cada profissional olha para a câmera e vira o rosto quando pedido. A marcação é registrada na hora.</p>
        </div>
        {can(me.role, "timeclock:manage") && (
          <nav className="flex gap-2">
            <Link href="/ponto/cadastro" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-subtle">
              Cadastro facial
            </Link>
            <Link href="/ponto/espelho" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-subtle">
              Espelho de ponto
            </Link>
          </nav>
        )}
      </div>
      <Kiosk />
    </div>
  );
}
