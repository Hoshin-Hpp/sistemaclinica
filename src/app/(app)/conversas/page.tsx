import type { Metadata } from "next";
import Link from "next/link";
import { Button, Card } from "@/components/ui";
import { can } from "@/lib/permissions";
import { toggleBot } from "./actions";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { formatPhone } from "@/lib/br";
import { localPhone } from "@/lib/whatsapp/notify";

export const metadata: Metadata = { title: "Conversas" };

const stamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function ConversasPage(props: PageProps<"/conversas">) {
  const me = await requirePermission("agenda:all");
  const params = await props.searchParams;
  const onlyUnread = params.filtro === "nao-lidas";
  const [groups, unread, account] = await Promise.all([
    db.whatsAppMessage.groupBy({ by: ["contact"], where: { clinicId: me.clinic.id }, _max: { sentAt: true }, orderBy: { _max: { sentAt: "desc" } }, take: 200 }),
    db.whatsAppMessage.groupBy({ by: ["contact"], where: { clinicId: me.clinic.id, direction: "IN", readAt: null }, _count: { _all: true } }),
    db.whatsAppAccount.findUnique({ where: { clinicId: me.clinic.id }, select: { status: true, botEnabled: true } }),
  ]);
  const manager = can(me.role, "setup:manage");
  const unreadBy = new Map(unread.map((u) => [u.contact, u._count._all]));
  const contacts = groups.filter((g) => !onlyUnread || unreadBy.has(g.contact)).map((g) => g.contact);
  const [lasts, clients, names, handoffs] = await Promise.all([
    Promise.all(contacts.map((c) => db.whatsAppMessage.findFirst({ where: { clinicId: me.clinic.id, contact: c }, orderBy: { sentAt: "desc" }, select: { contact: true, direction: true, body: true, sentAt: true } }))),
    db.client.findMany({ where: { clinicId: me.clinic.id, phone: { in: contacts.map(localPhone) } }, select: { name: true, phone: true } }),
    db.whatsAppMessage.findMany({ where: { clinicId: me.clinic.id, contact: { in: contacts }, contactName: { not: null } }, distinct: ["contact"], select: { contact: true, contactName: true } }),
    db.whatsAppConversation.findMany({ where: { clinicId: me.clinic.id, contact: { in: contacts }, handoffAt: { gte: new Date(new Date().getTime() - 12 * 3600_000) } }, select: { contact: true } }),
  ]);
  const withDesk = new Set(handoffs.map((h) => h.contact));
  const nameOf = (c: string) => clients.find((x) => x.phone === localPhone(c))?.name ?? names.find((n) => n.contact === c)?.contactName ?? formatPhone(localPhone(c));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Conversas</h1>
        <p className="text-sm text-ink-soft">Mensagens do WhatsApp da clínica. {unreadBy.size ? `${unreadBy.size} conversa(s) com mensagens não lidas.` : "Tudo lido."}</p>
      </div>
      {account?.status !== "CONNECTED" && (
        <p role="note" className="rounded-lg border border-line bg-subtle px-4 py-3 text-sm">
          O WhatsApp da clínica não está conectado: as mensagens não chegam aqui.{" "}
          <Link href="/setup/whatsapp" className="font-medium text-brand-700 underline">
            Conectar em Setup &gt; WhatsApp
          </Link>
        </p>
      )}
      {account?.status === "CONNECTED" && (
        <div className={`flex flex-col gap-2 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${account.botEnabled ? "border-ok/30 bg-ok/10" : "border-line bg-subtle"}`}>
          <p data-testid="robo">
            {account.botEnabled
              ? "Robô de agendamento ligado: responde quem escreve, mostra serviços, dias e horários livres e reserva. Quando a recepção responde, ele fica quieto por 12 h naquela conversa."
              : "Robô de agendamento desligado: as mensagens esperam a recepção."}
          </p>
          {manager && (
            <form action={toggleBot} className="shrink-0">
              <input type="hidden" name="on" value={account.botEnabled ? "0" : "1"} />
              <Button type="submit" variant={account.botEnabled ? "secondary" : "primary"} className="w-full">
                {account.botEnabled ? "Desligar robô" : "Ligar robô"}
              </Button>
            </form>
          )}
        </div>
      )}
      <nav className="flex gap-2 text-sm" aria-label="Filtro">
        {[
          ["", "Todas"],
          ["nao-lidas", "Não lidas"],
        ].map(([v, label]) => (
          <Link
            key={v}
            href={v ? `/conversas?filtro=${v}` : "/conversas"}
            className={`inline-flex min-h-11 items-center rounded-lg border px-4 ${(params.filtro ?? "") === v ? "border-brand-600 bg-brand-600 text-white" : "border-line hover:bg-subtle"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Card className="p-0 sm:p-0">
        {lasts.length === 0 ? (
          <p className="p-5 text-sm text-ink-soft">Nenhuma conversa{onlyUnread ? " não lida" : ""}.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {lasts.map((m) =>
              m ? (
                <li key={m.contact}>
                  <Link href={`/conversas/${m.contact}`} className="flex items-start gap-3 px-5 py-3 hover:bg-subtle" data-testid="conversa">
                    <div className="min-w-0 flex-1">
                      <p className={`truncate ${unreadBy.has(m.contact) ? "font-semibold" : "font-medium"}`}>
                        {nameOf(m.contact)}
                        {withDesk.has(m.contact) && <span className="ml-2 rounded-full bg-danger/10 px-2 text-xs font-medium text-danger">com a recepção</span>}
                      </p>
                      <p className="truncate text-sm text-ink-soft">
                        {m.direction === "OUT" ? "Você: " : ""}
                        {m.body ?? "(mídia)"}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-xs text-ink-soft">{stamp.format(m.sentAt)}</span>
                      {unreadBy.has(m.contact) && (
                        <span className="rounded-full bg-brand-600 px-2 text-xs font-medium text-white" aria-label={`${unreadBy.get(m.contact)} não lidas`}>
                          {unreadBy.get(m.contact)}
                        </span>
                      )}
                    </div>
                  </Link>
                </li>
              ) : null,
            )}
          </ul>
        )}
      </Card>
    </div>
  );
}
