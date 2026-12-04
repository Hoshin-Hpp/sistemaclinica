import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { releaseToBot } from "../actions";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { formatPhone } from "@/lib/br";
import { STATUS_LABELS, type Status } from "@/lib/agenda/status";
import { localPhone, WINDOW_MS } from "@/lib/whatsapp/notify";
import { ReplyForm } from "./reply-form";

export const metadata: Metadata = { title: "Conversa" };

const stamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const STATUS_ICON: Record<string, string> = { sent: "enviada", delivered: "entregue", read: "lida", failed: "falhou" };

export default async function ConversaPage(props: PageProps<"/conversas/[contact]">) {
  const me = await requirePermission("agenda:all");
  const contact = (await props.params).contact.replace(/\D/g, "");
  const messages = await db.whatsAppMessage.findMany({ where: { clinicId: me.clinic.id, contact }, orderBy: { sentAt: "desc" }, take: 200 });
  if (!messages.length) notFound();
  messages.reverse();
  const now = new Date();
  await db.whatsAppMessage.updateMany({ where: { clinicId: me.clinic.id, contact, direction: "IN", readAt: null }, data: { readAt: new Date() } });
  const client = await db.client.findFirst({ where: { clinicId: me.clinic.id, phone: localPhone(contact) }, select: { id: true, name: true } });
  const upcoming = client
    ? await db.appointment.findMany({
        where: { clinicId: me.clinic.id, clientId: client.id, startsAt: { gte: new Date(now.getTime() - 86400000) }, status: { not: "CANCELED" } },
        orderBy: { startsAt: "asc" },
        take: 3,
        select: { id: true, startsAt: true, status: true, reminderReply: true, service: { select: { name: true } } },
      })
    : [];
  const users = await db.user.findMany({ where: { id: { in: messages.map((m) => m.userId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const lastIn = [...messages].reverse().find((m) => m.direction === "IN");
  const open = !!lastIn && now.getTime() - lastIn.sentAt.getTime() <= WINDOW_MS;
  const [conv, account] = await Promise.all([
    db.whatsAppConversation.findUnique({ where: { clinicId_contact: { clinicId: me.clinic.id, contact } }, select: { handoffAt: true } }),
    db.whatsAppAccount.findUnique({ where: { clinicId: me.clinic.id }, select: { botEnabled: true } }),
  ]);
  const withDesk = !!conv?.handoffAt && now.getTime() - conv.handoffAt.getTime() < 12 * 3600_000;
  const name = client?.name ?? messages.find((m) => m.contactName)?.contactName ?? formatPhone(localPhone(contact));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/conversas" className="text-sm text-brand-700 hover:underline">
          ← Conversas
        </Link>
        <h1 className="mt-1 text-2xl font-semibold break-words">{name}</h1>
        <p className="text-sm text-ink-soft">
          {formatPhone(localPhone(contact))}
          {client ? (
            <>
              {" · "}
              <Link href={`/clientes/${client.id}`} className="text-brand-700 hover:underline">
                Ver cadastro
              </Link>
              {" · "}
              <Link href={`/agenda/novo?cliente=${client.id}`} className="text-brand-700 hover:underline">
                Agendar
              </Link>
            </>
          ) : (
            " · não cadastrado"
          )}
        </p>
      </div>
      {upcoming.length > 0 && (
        <Card className="py-3 sm:py-3">
          <ul className="flex flex-col gap-1 text-sm">
            {upcoming.map((a) => (
              <li key={a.id} className="break-words">
                <Link href={`/agenda/${a.id}`} className="font-medium text-brand-700 hover:underline">
                  {stamp.format(a.startsAt)} · {a.service.name}
                </Link>{" "}
                <span className="text-ink-soft">· {STATUS_LABELS[a.status as Status]}</span>
                {a.reminderReply === "RESCHEDULE" && <span className="font-medium text-danger"> · pediu para remarcar</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <ol className="flex flex-col gap-3" aria-label="Mensagens">
          {messages.map((m) => (
            <li key={m.id} className={`flex ${m.direction === "OUT" ? "justify-end" : "justify-start"}`} data-testid={`msg-${m.direction.toLowerCase()}`}>
              <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.direction === "OUT" ? "bg-brand-600/10" : "bg-subtle"}`}>
                <p className="whitespace-pre-line break-words">{m.body ?? `(${m.type})`}</p>
                <p className="mt-1 text-right text-xs text-ink-soft">
                  {stamp.format(m.sentAt)}
                  {m.direction === "OUT" && (m.userId ? ` · ${users.find((u) => u.id === m.userId)?.name ?? ""}` : " · automática")}
                  {m.direction === "OUT" && m.status ? ` · ${STATUS_ICON[m.status] ?? m.status}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </Card>
      {account?.botEnabled && withDesk && (
        <form action={releaseToBot} className="flex flex-col gap-2 rounded-lg border border-line bg-subtle px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <input type="hidden" name="contact" value={contact} />
          <p>Conversa com a recepção: o robô não responde este cliente até {stamp.format(new Date(conv!.handoffAt!.getTime() + 12 * 3600_000))}.</p>
          <Button type="submit" variant="secondary" className="shrink-0">
            Devolver ao robô
          </Button>
        </form>
      )}
      <Card>
        {!open && (
          <p className="mb-3 text-sm text-ink-soft">
            {lastIn ? "Passaram mais de 24 h desde a última mensagem do cliente." : "O cliente ainda não escreveu."} Pela regra da Meta, só modelos aprovados podem ser enviados agora (confirmação, lembrete, recibo); a conversa reabre quando o cliente responder.
          </p>
        )}
        <ReplyForm contact={contact} open={open} />
      </Card>
    </div>
  );
}
