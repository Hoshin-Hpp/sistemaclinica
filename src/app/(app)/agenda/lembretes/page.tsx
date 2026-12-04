import type { Metadata } from "next";
import Link from "next/link";
import { Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { at } from "@/lib/agenda/availability";
import { STATUS_LABELS, type Status } from "@/lib/agenda/status";
import { addDays, formatTime, localDate } from "@/lib/time-clock";
import { REPLY_LABELS, reminderParams } from "@/lib/whatsapp/reminder-text";
import { renderTemplate } from "@/lib/whatsapp/templates";
import { waLink } from "@/lib/whatsapp/notify";
import { markReminded, remindNow } from "./actions";

export const metadata: Metadata = { title: "Lembretes" };

const longDay = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export default async function LembretesPage(props: PageProps<"/agenda/lembretes">) {
  const me = await requirePermission("agenda:all");
  const params = await props.searchParams;
  const today = localDate(new Date());
  const date = typeof params.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.d) ? params.d : addDays(today, 1);
  const start = at(date, "00:00");
  const [appointments, account, template] = await Promise.all([
    db.appointment.findMany({
      where: { clinicId: me.clinic.id, startsAt: { gte: start, lt: new Date(start.getTime() + 86400000) }, OR: [{ status: { in: ["REQUESTED", "CONFIRMED"] } }, { reminderReply: { not: null } }] },
      orderBy: { startsAt: "asc" },
      select: { id: true, startsAt: true, status: true, reminderSentAt: true, reminderReply: true, client: { select: { name: true, phone: true } }, service: { select: { name: true } }, professional: { select: { name: true } } },
    }),
    db.whatsAppAccount.findUnique({ where: { clinicId: me.clinic.id }, select: { status: true } }),
    db.whatsAppTemplate.findFirst({ where: { clinicId: me.clinic.id, name: "lembrete_agendamento" }, select: { status: true } }),
  ]);
  const auto = account?.status === "CONNECTED" && template?.status === "APPROVED";
  const autoWhy = account?.status !== "CONNECTED" ? "o WhatsApp da clínica não está conectado" : "o modelo de lembrete ainda não foi aprovado pela Meta";
  const back = new URLSearchParams({ d: date }).toString();
  const aviso = typeof params.aviso === "string" ? params.aviso : null;
  const pending = appointments.filter((a) => !a.reminderSentAt && (a.status === "REQUESTED" || a.status === "CONFIRMED")).length;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/agenda?d=${date}`} className="text-sm text-brand-700 hover:underline">
          ← Agenda
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Lembretes</h1>
        <p className="text-sm text-ink-soft first-letter:uppercase">
          {longDay.format(new Date(`${date}T12:00:00Z`))} · {appointments.length} agendamento(s), {pending} sem lembrete
        </p>
      </div>
      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Dia">
        {[today, addDays(today, 1), addDays(today, 2)].map((d, i) => (
          <Link
            key={d}
            href={`/agenda/lembretes?d=${d}`}
            className={`inline-flex min-h-11 items-center rounded-lg border px-4 ${d === date ? "border-brand-600 bg-brand-600 text-white" : "border-line hover:bg-subtle"}`}
          >
            {["Hoje", "Amanhã", "Depois de amanhã"][i]}
          </Link>
        ))}
      </nav>
      <p role="note" className={`rounded-lg border px-4 py-3 text-sm ${auto ? "border-ok/30 bg-ok/10 text-ok" : "border-line bg-subtle"}`}>
        {auto
          ? "Envio automático ligado: cada cliente recebe o lembrete cerca de 24 h antes, com os botões Confirmar, Remarcar e Cancelar. As respostas atualizam a agenda."
          : `Envio automático desligado porque ${autoWhy}. Mande pelo WhatsApp do aparelho e marque como enviado.`}
      </p>
      {aviso && (
        <p role="status" className={`rounded-lg border px-4 py-3 text-sm ${aviso === "enviado" ? "border-ok/30 bg-ok/10 text-ok" : "border-line bg-subtle"}`}>
          {aviso === "enviado" ? "Lembrete enviado pelo WhatsApp." : `Não enviado pelo sistema: ${aviso}`}
        </p>
      )}
      <Card>
        {appointments.length === 0 ? (
          <p className="text-sm text-ink-soft">Nenhum agendamento neste dia.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {appointments.map((a) => {
              const link = waLink(a.client.phone, renderTemplate("lembrete_agendamento", reminderParams(a, me.clinic.name)));
              const open = a.status === "REQUESTED" || a.status === "CONFIRMED";
              return (
                <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid="lembrete">
                  <div className="min-w-0">
                    <Link href={`/agenda/${a.id}`} className="font-medium text-brand-700 hover:underline">
                      {formatTime(a.startsAt)} · {a.client.name}
                    </Link>
                    <p className="text-ink-soft break-words">
                      {a.service.name} com {a.professional.name} · {STATUS_LABELS[a.status as Status]}
                    </p>
                    <p className={a.reminderReply === "CANCELED" || a.reminderReply === "RESCHEDULE" ? "font-medium text-danger" : a.reminderReply ? "font-medium text-ok" : "text-ink-soft"}>
                      {a.reminderReply
                        ? `${REPLY_LABELS[a.reminderReply]} pelo WhatsApp`
                        : a.reminderSentAt
                          ? `Lembrete enviado às ${formatTime(a.reminderSentAt)} de ${localDate(a.reminderSentAt).split("-").reverse().slice(0, 2).join("/")}, sem resposta`
                          : "Sem lembrete"}
                    </p>
                  </div>
                  {open && !a.reminderReply && (
                    <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                      {auto && (
                        <form action={remindNow}>
                          <input type="hidden" name="id" value={a.id} />
                          <input type="hidden" name="back" value={back} />
                          <Button type="submit" variant={a.reminderSentAt ? "secondary" : "primary"} className="w-full">
                            {a.reminderSentAt ? "Reenviar" : "Enviar agora"}
                          </Button>
                        </form>
                      )}
                      {!auto && link && (
                        <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-4 font-medium hover:bg-subtle">
                          Abrir no WhatsApp
                        </a>
                      )}
                      {!auto && !a.reminderSentAt && (
                        <form action={markReminded}>
                          <input type="hidden" name="id" value={a.id} />
                          <input type="hidden" name="back" value={back} />
                          <Button type="submit" variant="ghost" className="w-full">
                            Marcar como enviado
                          </Button>
                        </form>
                      )}
                    </div>
                  )}
                  {a.reminderReply === "RESCHEDULE" && open && (
                    <Link href={`/agenda/${a.id}/remarcar`} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-brand-600 px-4 font-medium text-white hover:bg-brand-700">
                      Remarcar
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
