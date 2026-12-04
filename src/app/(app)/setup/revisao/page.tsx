import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { canComplete, reviewItems, type ReviewItem } from "@/lib/setup-review";
import { completeSetup } from "./actions";
import { reviewFacts } from "./facts";

export const metadata: Metadata = { title: "Setup: revisão final" };

const day = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "America/Sao_Paulo" });
const ICON: Record<ReviewItem["status"], { mark: string; cls: string; label: string }> = {
  ok: { mark: "✓", cls: "bg-ok text-white", label: "Pronto" },
  missing: { mark: "!", cls: "bg-danger text-white", label: "Obrigatório" },
  warn: { mark: "i", cls: "bg-brand-100 text-brand-700", label: "Recomendado" },
};

export default async function RevisaoPage(props: PageProps<"/setup/revisao">) {
  const me = await requirePermission("setup:manage");
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 10) redirect("/setup");
  const params = await props.searchParams;
  const [items, clinic] = await Promise.all([
    reviewFacts(me.clinic.id).then(reviewItems),
    db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { setupCompletedAt: true } }),
  ]);
  const ready = canComplete(items);
  const missing = items.filter((i) => i.status === "missing");
  const warns = items.filter((i) => i.status === "warn");

  return (
    <div className="flex flex-col gap-6">
      {params.ok && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Setup concluído. A clínica está pronta para a agenda, que chega na próxima entrega. Você pode voltar a qualquer etapa para ajustar.{" "}
          <Link href="/painel" className="font-medium underline">
            Ir para o painel
          </Link>
        </p>
      )}
      {params.erro === "minimo" && !ready && <Alert>Ainda falta o mínimo para concluir. Veja os itens marcados como obrigatórios.</Alert>}

      <Card>
        <h2 className="text-lg font-semibold">Revisão final</h2>
        <p className="mt-1 text-sm text-ink-soft">
          {clinic.setupCompletedAt
            ? `Setup concluído em ${day.format(clinic.setupCompletedAt)}. Esta lista continua aqui para conferir o que ainda pode melhorar.`
            : ready
              ? warns.length
                ? `Tudo o que é obrigatório está pronto. ${warns.length === 1 ? "Há 1 recomendação" : `Há ${warns.length} recomendações`}, que podem ser resolvidas depois.`
                : "Tudo pronto. Confira a lista e conclua o setup."
              : `Para concluir, falta: ${missing.map((i) => i.label.toLowerCase()).join(", ")}.`}
        </p>
        <ul className="mt-4 flex flex-col divide-y divide-line">
          {items.map((i) => (
            <li key={`${i.step}-${i.label}`} className="flex items-start gap-3 py-3">
              <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${ICON[i.status].cls}`} aria-hidden="true">
                {ICON[i.status].mark}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {i.label} <span className="sr-only">({ICON[i.status].label})</span>
                  {i.status === "missing" && <span className="ml-1 text-xs font-normal text-danger">obrigatório</span>}
                </p>
                <p className="text-sm break-words text-ink-soft">{i.detail}</p>
              </div>
              {i.status !== "ok" && (
                <Link href={i.href} className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 text-sm font-medium text-brand-700 hover:bg-subtle">
                  Resolver
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Card>

      {!clinic.setupCompletedAt && (
        <form action={completeSetup} className="flex flex-col items-stretch gap-2 sm:items-end">
          <Button type="submit" disabled={!ready} className="w-full sm:w-auto">
            Concluir o setup
          </Button>
          {!ready && <p className="text-xs text-ink-soft sm:text-right">Resolva os itens obrigatórios para liberar.</p>}
        </form>
      )}
    </div>
  );
}
