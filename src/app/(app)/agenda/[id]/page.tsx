import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button, Card, Input } from "@/components/ui";
import { db } from "@/lib/db";
import { requireMember } from "@/lib/dal";
import { formatMoney, formatPhone } from "@/lib/br";
import { formatTime, localDate } from "@/lib/time-clock";
import { agendaAccess } from "@/lib/agenda/server";
import { actionLabel, nextStatuses, STATUS_LABELS, STATUS_STYLES, type Status } from "@/lib/agenda/status";
import { can } from "@/lib/permissions";
import { renderTemplate } from "@/lib/whatsapp/templates";
import { waLink } from "@/lib/whatsapp/notify";
import { whenText } from "@/lib/agenda/server";
import { changeStatus } from "../actions";
import { AttendanceForm } from "./attendance-form";

export const metadata: Metadata = { title: "Agendamento" };

const longDay = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });
const stamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const SOURCES: Record<string, string> = { DESK: "Recepção", WHATSAPP: "WhatsApp", ONLINE: "Link de agendamento" };

export default async function AgendamentoPage(props: PageProps<"/agenda/[id]">) {
  const me = await requireMember();
  const access = await agendaAccess(me);
  if (!access) redirect("/painel?sem-permissao=1");
  const [{ id }, params] = await Promise.all([props.params, props.searchParams]);
  const a = await db.appointment.findFirst({
    where: { id, clinicId: me.clinic.id, ...(access.scope === "own" ? { professionalId: access.professionalId ?? "none" } : {}) },
    include: {
      client: { select: { id: true, name: true, phone: true } },
      professional: { select: { name: true } },
      room: { select: { name: true } },
      service: { select: { name: true } },
      events: { orderBy: { createdAt: "asc" } },
      attendance: true,
      payments: { where: { canceledAt: null }, select: { id: true, number: true } },
    },
  });
  if (!a) notFound();
  const users = await db.user.findMany({ where: { id: { in: a.events.map((e) => e.userId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const status = a.status as Status;
  const next = nextStatuses(status, access.scope);
  const clinical = can(me.role, "clients:sensitive");
  const movable = access.scope === "all" && (status === "REQUESTED" || status === "CONFIRMED");
  const aviso = typeof params.aviso === "string" ? params.aviso : null;
  const manualLink =
    aviso && aviso !== "enviado"
      ? waLink(a.client.phone, renderTemplate("confirmacao_agendamento", [a.client.name.split(" ")[0], a.service.name.toLowerCase(), me.clinic.name, whenText(a.startsAt)]))
      : null;
  const espera = typeof params.espera === "string" ? Number(params.espera) : 0;
  const cashier = can(me.role, "cash:operate");
  const paid = a.payments[0] ?? null;
  const products = (a.attendance?.products ?? []) as { name: string; quantity: string }[];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/agenda?d=${localDate(a.startsAt)}`} className="text-sm text-brand-700 hover:underline">
          ← Agenda do dia
        </Link>
        <h1 className="mt-1 text-2xl font-semibold break-words">{a.client.name}</h1>
        <p className="text-sm text-ink-soft first-letter:uppercase">
          {longDay.format(a.startsAt)}, {formatTime(a.startsAt)} às {formatTime(a.endsAt)}
        </p>
      </div>
      {params.novo && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Agendamento criado.
        </p>
      )}
      {params.remarcado && (
        <p role="status" className={`rounded-lg border px-4 py-3 text-sm ${aviso === "enviado" ? "border-ok/30 bg-ok/10 text-ok" : "border-line bg-subtle"}`}>
          Remarcado para {whenText(a.startsAt)}.{" "}
          {aviso === "enviado" ? (
            "Cliente avisado pelo WhatsApp."
          ) : (
            <>
              Aviso não enviado pelo sistema: {aviso}{" "}
              {manualLink && (
                <a href={manualLink} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">
                  Avisar pelo WhatsApp
                </a>
              )}
            </>
          )}
        </p>
      )}
      {espera > 0 && (
        <p role="status" className="rounded-lg border border-brand-600/30 bg-brand-600/5 px-4 py-3 text-sm">
          {espera === 1 ? "1 pessoa da lista de espera cabe" : `${espera} pessoas da lista de espera cabem`} no horário que vagou
          {typeof params.avisado === "string" ? `; ${params.avisado} já foi avisado(a) pelo WhatsApp` : ""}.{" "}
          <Link href={`/agenda/espera?vaga=${encodeURIComponent(String(params.vaga))}&vp=${String(params.vp)}`} className="font-medium text-brand-700 underline">
            Ver quem avisar
          </Link>
        </p>
      )}
      {typeof params.status === "string" && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Status alterado para {params.status}.
        </p>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border border-l-4 px-3 py-1 text-sm font-medium ${STATUS_STYLES[status]}`}>{STATUS_LABELS[status]}</span>
          {a.cancelReason && <span className="text-sm text-ink-soft">Motivo: {a.cancelReason}</span>}
        </div>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          {[
            ["Serviço", a.service.name],
            ["Profissional", a.professional.name],
            ["Sala", a.room.name],
            ["Valor", formatMoney(a.price)],
            ["Telefone", a.client.phone ? formatPhone(a.client.phone) : "—"],
            ["Origem", SOURCES[a.source] ?? a.source],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-ink-soft">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
        {a.notes && <p className="mt-3 text-sm whitespace-pre-line break-words"><span className="text-ink-soft">Observações: </span>{a.notes}</p>}
        <div className="mt-3 flex flex-wrap gap-x-4">
          <Link href={`/clientes/${a.client.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">
            Ver cadastro do cliente
          </Link>
          {cashier && paid && (
            <Link href={`/caixa/recibo/${paid.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">
              Pago · recibo nº {String(paid.number).padStart(6, "0")}
            </Link>
          )}
          {cashier && !paid && (status === "ARRIVED" || status === "IN_PROGRESS" || status === "DONE") && (
            <Link href={`/caixa/receber?agendamento=${a.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">
              Receber pagamento
            </Link>
          )}
          {movable && (
            <Link href={`/agenda/${a.id}/remarcar`} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">
              Remarcar
            </Link>
          )}
        </div>
      </Card>

      {next.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold">Atualizar</h2>
          <div className="mt-3 flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {next
                .filter((s) => s !== "CANCELED")
                .map((s, i) => (
                  <form key={s} action={changeStatus} className="flex-1 sm:flex-none">
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="status" value={s} />
                    {/* O primeiro é o próximo passo natural; os outros são voltar ou desvio. */}
                    <Button type="submit" variant={i === 0 ? "primary" : "secondary"} className="w-full">
                      {actionLabel(status, s)}
                    </Button>
                  </form>
                ))}
            </div>
            {next.includes("CANCELED") && (
              <form action={changeStatus} className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-center">
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="status" value="CANCELED" />
                <label htmlFor="reason" className="sr-only">
                  Motivo do cancelamento
                </label>
                <Input name="reason" placeholder="Motivo do cancelamento (opcional)" maxLength={300} className="sm:flex-1" />
                <Button type="submit" variant="ghost" className="text-danger">
                  Cancelar agendamento
                </Button>
              </form>
            )}
          </div>
        </Card>
      )}

      {clinical && (status === "IN_PROGRESS" || status === "DONE" || a.attendance) && (
        <Card>
          <h2 className="text-lg font-semibold">Registro do atendimento</h2>
          {status === "IN_PROGRESS" || status === "DONE" ? (
            <div className="mt-3">
              <AttendanceForm
                id={a.id}
                initial={{
                  procedure: a.attendance?.procedure ?? "",
                  products: products.map((p) => (p.quantity ? `${p.name} - ${p.quantity}` : p.name)).join("\n"),
                  notes: a.attendance?.notes ?? "",
                }}
              />
            </div>
          ) : (
            <p className="mt-2 text-sm whitespace-pre-line">{a.attendance?.procedure}</p>
          )}
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold">Histórico</h2>
        <ol className="mt-3 flex flex-col gap-2 text-sm">
          {a.events.map((e) => (
            <li key={e.id} className="flex flex-col sm:flex-row sm:gap-3">
              <span className="w-36 shrink-0 text-ink-soft">{stamp.format(e.createdAt)}</span>
              <span className="min-w-0 break-words">
                {e.kind === "CREATED" ? `Criado como ${STATUS_LABELS[e.status as Status]?.toLowerCase()}` : e.kind === "RESCHEDULED" ? "Remarcado" : `${STATUS_LABELS[e.status as Status]}`}
                {e.note ? ` (${e.note})` : ""}
                {e.userId ? ` · ${users.find((u) => u.id === e.userId)?.name ?? ""}` : ""}
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
