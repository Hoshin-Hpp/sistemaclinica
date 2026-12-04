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
import { chargeDeposit, refundDeposit } from "../../caixa/actions";
import { cents, depositCents, depositRefundable } from "@/lib/cash";
import { providerAuth, syncPixCharge } from "@/lib/payments/settle";
import { AttendanceForm } from "./attendance-form";
import { PhotoUpload } from "./photos";
import { deletePhoto } from "./photo-actions";
import { storageReady } from "@/lib/storage";
import { PHOTO_KIND_LABELS } from "@/lib/photo-validation";

export const metadata: Metadata = { title: "Agendamento" };

const longDay = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });
const stamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const SOURCES: Record<string, string> = { DESK: "Recepção", WHATSAPP: "WhatsApp", ONLINE: "Link de agendamento" };

export default async function AgendamentoPage(props: PageProps<"/agenda/[id]">) {
  const me = await requireMember();
  const access = await agendaAccess(me);
  if (!access) redirect("/painel?sem-permissao=1");
  const [{ id }, params] = await Promise.all([props.params, props.searchParams]);
  // Pix do sinal pendente: confere no provedor antes de mostrar (caso o aviso de pagamento não tenha chegado).
  for (const c of await db.pixCharge.findMany({ where: { appointmentId: id, clinicId: me.clinic.id, status: "PENDING" }, select: { id: true } })) await syncPixCharge(c.id).catch(() => null);
  const a = await db.appointment.findFirst({
    where: { id, clinicId: me.clinic.id, ...(access.scope === "own" ? { professionalId: access.professionalId ?? "none" } : {}) },
    include: {
      client: { select: { id: true, name: true, phone: true } },
      professional: { select: { name: true } },
      room: { select: { name: true } },
      service: { select: { name: true } },
      events: { orderBy: { createdAt: "asc" } },
      attendance: true,
      payments: { where: { canceledAt: null }, select: { id: true, number: true, kind: true, total: true, createdAt: true, refundedAt: true, refundNote: true, pixCharge: { select: { id: true } } } },
      pixCharges: { where: { status: "PENDING" }, select: { id: true, purpose: true } },
      clientPackage: { select: { id: true, name: true } },
      photos: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, caption: true, createdAt: true } },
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
  const paid = a.payments.find((p) => p.kind === "SALE") ?? null;
  const deposit = a.payments.find((p) => p.kind === "DEPOSIT") ?? null;
  const depositCharge = a.pixCharges.find((c) => c.purpose === "DEPOSIT") ?? null;
  const paySettings = cashier ? await db.paymentSettings.findUnique({ where: { clinicId: me.clinic.id }, select: { depositMode: true, depositValue: true, depositRefundHours: true } }) : null;
  const depositAmount = paySettings && !a.clientPackageId ? depositCents(paySettings.depositMode, paySettings.depositValue == null ? null : Number(paySettings.depositValue), cents(a.price)) : 0;
  const canceledAt = [...a.events].reverse().find((e) => e.kind === "STATUS" && e.status === "CANCELED")?.createdAt ?? null;
  const refundable = deposit && !deposit.refundedAt && depositRefundable(status, a.startsAt, canceledAt, paySettings?.depositRefundHours ?? 24);
  const hasProvider = cashier ? !!(await providerAuth(me.clinic.id)) : false;
  const erro = typeof params.erro === "string" ? params.erro : null;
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
          {typeof params.serie === "string" && ` ${params.serie.split("-")[0]} de ${params.serie.split("-")[1]} sessões da série agendadas.`}
          {typeof params.falhas === "string" && ` Não deu para agendar: ${params.falhas}.`}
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
      {erro && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {erro}
        </p>
      )}
      {params.sinal === "devolvido" && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Devolução do sinal registrada.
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
            ["Valor", a.clientPackage ? `Sessão do pacote ${a.clientPackage.name}` : formatMoney(a.price)],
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
          {cashier && !paid && !a.clientPackageId && (status === "ARRIVED" || status === "IN_PROGRESS" || status === "DONE") && (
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


      {cashier && (deposit || depositAmount > 0) && (
        <Card>
          <h2 className="text-lg font-semibold">Sinal</h2>
          {deposit ? (
            <div className="mt-2 flex flex-col gap-3 text-sm">
              <p>
                Sinal de {formatMoney(deposit.total)} pago em {stamp.format(deposit.createdAt)}
                {deposit.pixCharge ? " por Pix (baixa automática)" : ""} ·{" "}
                <Link href={`/caixa/recibo/${deposit.id}`} className="font-medium text-brand-700 hover:underline">
                  recibo nº {String(deposit.number).padStart(6, "0")}
                </Link>
              </p>
              {deposit.refundedAt ? (
                <p className="text-ink-soft">
                  Devolvido em {stamp.format(deposit.refundedAt)}
                  {deposit.refundNote ? ` (${deposit.refundNote})` : ""}.
                </p>
              ) : refundable ? (
                <form action={refundDeposit} className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-center">
                  <input type="hidden" name="id" value={deposit.id} />
                  {deposit.pixCharge ? (
                    <p className="text-ink-soft sm:flex-1">Cancelado com antecedência: o sinal volta para o cliente pelo provedor.</p>
                  ) : (
                    <>
                      <label htmlFor="note" className="sr-only">
                        Como o sinal foi devolvido
                      </label>
                      <Input name="note" placeholder="Como devolveu (ex.: Pix para a cliente)" maxLength={200} className="sm:flex-1" />
                    </>
                  )}
                  <Button type="submit" variant="secondary">
                    Devolver sinal
                  </Button>
                </form>
              ) : status === "NO_SHOW" ? (
                <p className="text-ink-soft">Sinal retido: o cliente não compareceu.</p>
              ) : status === "CANCELED" ? (
                <p className="text-ink-soft">Sinal retido: cancelado com menos de {paySettings?.depositRefundHours ?? 24} h de antecedência.</p>
              ) : (
                <p className="text-ink-soft">Será descontado do valor na hora de receber o atendimento.</p>
              )}
            </div>
          ) : status === "REQUESTED" || status === "CONFIRMED" ? (
            <div className="mt-2 flex flex-col gap-3 text-sm">
              <p>
                A clínica cobra sinal de {formatMoney(depositAmount / 100)}.{status === "REQUESTED" ? " Quando o sinal for pago, o agendamento é confirmado." : ""}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                {depositCharge ? (
                  <Link href={`/caixa/pix/${depositCharge.id}`} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
                    Ver Pix do sinal (esperando pagamento)
                  </Link>
                ) : (
                  hasProvider && (
                    <form action={chargeDeposit}>
                      <input type="hidden" name="id" value={a.id} />
                      <Button type="submit" className="w-full">
                        Gerar Pix do sinal
                      </Button>
                    </form>
                  )
                )}
                {!depositCharge && (
                  <Link href={`/caixa/receber?agendamento=${a.id}&sinal=1`} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-4 text-sm font-medium hover:bg-subtle">
                    Receber sinal no caixa
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-2 text-sm text-ink-soft">Sinal não pago.</p>
          )}
        </Card>
      )}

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

      {clinical && (["ARRIVED", "IN_PROGRESS", "DONE"].includes(status) || a.photos.length > 0) && (
        <Card>
          <h2 className="text-lg font-semibold">Fotos de antes e depois</h2>
          {!storageReady() ? (
            <p className="mt-2 text-sm text-ink-soft">O armazenamento das fotos ainda não foi configurado no servidor (variáveis STORAGE_*).</p>
          ) : (
            <>
              {(["BEFORE", "AFTER"] as const).map((k) => {
                const list = a.photos.filter((p) => p.kind === k);
                return list.length ? (
                  <div key={k} className="mt-3">
                    <h3 className="text-sm font-medium text-ink-soft">{PHOTO_KIND_LABELS[k]}</h3>
                    <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {list.map((p) => (
                        <li key={p.id} className="flex flex-col gap-1" data-testid="foto">
                          <a href={`/fotos/atendimento/${p.id}`} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-line bg-subtle">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/fotos/atendimento/${p.id}`} alt={`${PHOTO_KIND_LABELS[k]}${p.caption ? `: ${p.caption}` : ""}`} loading="lazy" className="aspect-square w-full object-cover" />
                          </a>
                          {p.caption && <p className="truncate text-xs text-ink-soft">{p.caption}</p>}
                          <form action={deletePhoto}>
                            <input type="hidden" name="id" value={p.id} />
                            <button type="submit" className="min-h-11 text-xs text-danger hover:underline">
                              Excluir
                            </button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null;
              })}
              {["ARRIVED", "IN_PROGRESS", "DONE"].includes(status) && (
                <div className="mt-4 border-t border-line pt-4">
                  <PhotoUpload id={a.id} />
                </div>
              )}
            </>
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
                {e.kind === "NOTE"
                  ? e.note
                  : e.kind === "CREATED"
                    ? `Criado como ${STATUS_LABELS[e.status as Status]?.toLowerCase()}`
                    : e.kind === "RESCHEDULED"
                      ? "Remarcado"
                      : `${STATUS_LABELS[e.status as Status]}`}
                {e.note && e.kind !== "NOTE" ? ` (${e.note})` : ""}
                {e.userId ? ` · ${users.find((u) => u.id === e.userId)?.name ?? ""}` : ""}
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
