import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { cents, money, sessionTotals } from "@/lib/cash";
import { METHOD_LABELS, METHODS } from "@/lib/payment-validation";
import { at } from "@/lib/agenda/availability";
import { formatTime, localDate } from "@/lib/time-clock";
import { CloseCashForm, MovementForm, OpenCashForm } from "./forms";
import { openSession } from "./actions";

export const metadata: Metadata = { title: "Caixa" };

const stamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const linkClass = "inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline";

export default async function CaixaPage(props: PageProps<"/caixa">) {
  const me = await requirePermission("cash:operate");
  const params = await props.searchParams;
  const session = await openSession(me.clinic.id, me.user.id);
  const closedId = typeof params.fechado === "string" ? params.fechado : null;
  const [closedNow, history] = await Promise.all([
    closedId ? db.cashSession.findFirst({ where: { id: closedId, clinicId: me.clinic.id, closedAt: { not: null } }, select: { expectedCash: true, countedCash: true } }) : null,
    db.cashSession.findMany({
      where: { clinicId: me.clinic.id, userId: me.user.id, closedAt: { not: null } },
      orderBy: { closedAt: "desc" },
      take: 10,
      select: { id: true, openedAt: true, closedAt: true, expectedCash: true, countedCash: true, closingNotes: true, _count: { select: { payments: { where: { canceledAt: null } } } } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Caixa</h1>
          <p className="text-sm text-ink-soft">{session ? `Aberto em ${stamp.format(session.openedAt)} por ${me.user.name}.` : "Seu caixa está fechado."}</p>
        </div>
        {session && (
          <Link href="/caixa/receber" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
            Receber avulso
          </Link>
        )}
      </div>

      {closedNow && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Caixa fechado. Esperado em dinheiro: {money(cents(closedNow.expectedCash ?? 0))}; contado: {money(cents(closedNow.countedCash ?? 0))}.
        </p>
      )}

      {session ? <OpenSessionView sessionId={session.id} opening={cents(session.openingAmount)} clinicId={me.clinic.id} /> : (
        <Card>
          <h2 className="text-lg font-semibold">Abrir o caixa</h2>
          <p className="mt-1 text-sm text-ink-soft">Conte o dinheiro que está na gaveta para começar o dia.</p>
          <div className="mt-4">
            <OpenCashForm />
          </div>
        </Card>
      )}

      {history.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold">Fechamentos anteriores</h2>
          <ul className="mt-3 flex flex-col divide-y divide-line text-sm">
            {history.map((h) => {
              const diff = cents(h.countedCash ?? 0) - cents(h.expectedCash ?? 0);
              return (
                <li key={h.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:justify-between sm:gap-4">
                  <span>
                    {stamp.format(h.openedAt)} até {stamp.format(h.closedAt!)} · {h._count.payments} recibo(s)
                  </span>
                  <span className={diff === 0 ? "text-ink-soft" : "text-danger"}>
                    Contado {money(cents(h.countedCash ?? 0))}
                    {diff !== 0 && ` (${diff > 0 ? "sobra" : "falta"} de ${money(Math.abs(diff))}${h.closingNotes ? `: ${h.closingNotes}` : ""})`}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

async function OpenSessionView({ sessionId, opening, clinicId }: { sessionId: string; opening: number; clinicId: string }) {
  const today = localDate(new Date());
  const start = at(today, "00:00");
  const end = new Date(start.getTime() + 86400000);
  const [payments, movements, toReceive, pending] = await Promise.all([
    db.payment.findMany({
      where: { cashSessionId: sessionId },
      orderBy: { number: "desc" },
      select: { id: true, number: true, total: true, canceledAt: true, createdAt: true, client: { select: { name: true } }, parts: { select: { method: true, amount: true, installments: true } } },
    }),
    db.cashMovement.findMany({ where: { cashSessionId: sessionId }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, amount: true, reason: true, createdAt: true } }),
    db.appointment.findMany({
      where: { clinicId, status: { in: ["ARRIVED", "IN_PROGRESS", "DONE"] }, startsAt: { gte: start, lt: end }, clientPackageId: null, payments: { none: { canceledAt: null, kind: "SALE" } } },
      orderBy: { startsAt: "asc" },
      select: {
        id: true,
        startsAt: true,
        price: true,
        client: { select: { name: true } },
        service: { select: { name: true } },
        professional: { select: { name: true } },
        payments: { where: { canceledAt: null, refundedAt: null, kind: "DEPOSIT" }, select: { total: true } },
      },
    }),
    db.pixCharge.findMany({ where: { clinicId, status: "PENDING" }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, amount: true, description: true, client: { select: { name: true } } } }),
  ]);
  const t = sessionTotals(
    opening,
    payments.map((p) => ({ canceled: !!p.canceledAt, parts: p.parts.map((x) => ({ method: x.method, amount: cents(x.amount) })) })),
    movements.map((m) => ({ kind: m.kind, amount: cents(m.amount) })),
  );

  return (
    <>
      <Card>
        <h2 className="text-lg font-semibold">Resumo</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {METHODS.map((m) => (
            <div key={m} className="min-w-0">
              <dt className="text-ink-soft">{METHOD_LABELS[m]}</dt>
              <dd className="font-medium">{money(t.byMethod[m])}</dd>
            </div>
          ))}
        </dl>
        <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink-soft">Total recebido ({t.count} recibo{t.count === 1 ? "" : "s"})</dt>
            <dd className="text-lg font-semibold" data-testid="total-recebido">{money(t.total)}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Troco inicial · suprimentos · sangrias</dt>
            <dd>
              {money(opening)} · {money(t.deposits)} · {money(t.withdrawals)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-soft">Dinheiro esperado na gaveta</dt>
            <dd className="text-lg font-semibold" data-testid="esperado">{money(t.expectedCash)}</dd>
          </div>
        </dl>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">A receber hoje</h2>
        {toReceive.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Nenhum atendimento de hoje esperando pagamento. Aparecem aqui os clientes que já chegaram.</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-line text-sm">
            {toReceive.map((a) => (
              <li key={a.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{a.client.name}</span>
                  <span className="text-ink-soft">
                    {" "}
                    · {formatTime(a.startsAt)} · {a.service.name} com {a.professional.name} · {money(cents(a.price) - a.payments.reduce((s, p) => s + cents(p.total), 0))}
                    {a.payments.length > 0 && " (descontado o sinal)"}
                  </span>
                </span>
                <Link href={`/caixa/receber?agendamento=${a.id}`} className={linkClass}>
                  Receber
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {pending.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold">Pix esperando pagamento</h2>
          <ul className="mt-3 flex flex-col divide-y divide-line text-sm">
            {pending.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{c.client.name}</span>
                  <span className="text-ink-soft">
                    {" "}
                    · {c.description} · {money(cents(c.amount))}
                  </span>
                </span>
                <Link href={`/caixa/pix/${c.id}`} className={linkClass}>
                  Ver QR Code
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold">Recibos deste caixa</h2>
        {payments.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Nenhum recebimento ainda.</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-line text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <Link href={`/caixa/recibo/${p.id}`} className={`${linkClass} min-h-0 py-1 ${p.canceledAt ? "line-through opacity-60" : ""}`}>
                  Nº {String(p.number).padStart(6, "0")} · {p.client.name}
                </Link>
                <span className="text-ink-soft">
                  {formatTime(p.createdAt)} · {p.parts.map((x) => METHOD_LABELS[x.method as keyof typeof METHOD_LABELS] + (x.installments > 1 ? ` ${x.installments}x` : "")).join(" + ")} ·{" "}
                  <span className="font-medium text-ink">{money(cents(p.total))}</span>
                  {p.canceledAt && " · cancelado"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">Sangria e suprimento</h2>
        {movements.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1 text-sm">
            {movements.map((m) => (
              <li key={m.id} className="break-words">
                {formatTime(m.createdAt)} · {m.kind === "DEPOSIT" ? "Suprimento" : "Sangria"} de {money(cents(m.amount))} · <span className="text-ink-soft">{m.reason}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4">
          <MovementForm />
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">Fechar o caixa</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Conte o dinheiro da gaveta. O esperado é {money(t.expectedCash)}; cartões e Pix não entram na contagem.
        </p>
        <div className="mt-4">
          <CloseCashForm expected={t.expectedCash} />
        </div>
      </Card>
    </>
  );
}
