import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Card, Input } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { formatPhone, onlyDigits } from "@/lib/br";
import { addDays, localDate } from "@/lib/time-clock";
import { waitlistFor, whenText } from "@/lib/agenda/server";
import { PERIODS, type Period } from "@/lib/agenda/waitlist";
import { renderTemplate } from "@/lib/whatsapp/templates";
import { waLink } from "@/lib/whatsapp/notify";
import type { Prisma } from "@/generated/prisma/client";
import { setWaitlistStatus } from "../actions";
import { WaitlistForm } from "./form";

export const metadata: Metadata = { title: "Lista de espera" };

const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const STATUS: Record<string, string> = { WAITING: "Aguardando", NOTIFIED: "Avisado(a)" };
const linkCls = "inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-3 text-sm font-medium hover:bg-subtle";

export default async function EsperaPage(props: PageProps<"/agenda/espera">) {
  const me = await requirePermission("agenda:all");
  if (!me.clinic.setupCompletedAt) redirect("/agenda");
  const params = await props.searchParams;
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string).trim() : "");
  const today = localDate(new Date());
  const q = str("q").slice(0, 80);

  const vaga = str("vaga") ? new Date(str("vaga")) : null;
  const freed = vaga && !Number.isNaN(vaga.getTime()) && str("vp") ? { start: vaga, professionalId: str("vp") } : null;
  const [entries, services, professionals, client, fits, clinic] = await Promise.all([
    db.waitlistEntry.findMany({
      where: { clinicId: me.clinic.id, status: { in: ["WAITING", "NOTIFIED"] }, toDate: { gte: new Date(`${today}T00:00:00Z`) } },
      orderBy: { createdAt: "asc" },
      include: { client: { select: { id: true, name: true, phone: true } }, service: { select: { id: true, name: true } }, professional: { select: { name: true } } },
    }),
    db.service.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.professional.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    str("cliente") ? db.client.findFirst({ where: { id: str("cliente"), clinicId: me.clinic.id }, select: { id: true, name: true } }) : null,
    freed ? waitlistFor(me.clinic.id, freed) : Promise.resolve([]),
    db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { name: true } }),
  ]);
  let results: { id: string; name: string; phone: string | null }[] = [];
  if (!client && q.length >= 2) {
    const digits = onlyDigits(q);
    const or: Prisma.ClientWhereInput[] = [{ name: { contains: q, mode: "insensitive" } }];
    if (digits.length >= 3) or.push({ phone: { contains: digits } });
    results = await db.client.findMany({ where: { clinicId: me.clinic.id, active: true, OR: or }, orderBy: { name: "asc" }, take: 8, select: { id: true, name: true, phone: true } });
  }
  const notifyLink = (e: { client: { name: string; phone: string | null }; service: { name: string } }, start: Date) =>
    waLink(e.client.phone, renderTemplate("horario_disponivel", [e.client.name.split(" ")[0], e.service.name.toLowerCase(), clinic.name, whenText(start)]));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/agenda" className="text-sm text-brand-700 hover:underline">
          ← Agenda
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Lista de espera</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Quem quer um horário que não estava livre. Quando um agendamento é cancelado ou remarcado, a agenda mostra quem cabe no horário que vagou e,
          com o modelo &quot;horário disponível&quot; aprovado no WhatsApp, avisa o primeiro da fila.
        </p>
      </div>
      {params.incluido && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Cliente incluído(a) na lista de espera.
        </p>
      )}

      {freed && (
        <Card>
          <h2 className="text-lg font-semibold">Horário que vagou: {whenText(freed.start)}</h2>
          {fits.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">Ninguém da lista cabe neste horário.</p>
          ) : (
            <ul className="mt-3 flex flex-col divide-y divide-line">
              {fits.map((e, i) => {
                const link = notifyLink(e, freed.start);
                return (
                  <li key={e.id} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center">
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">
                        {i + 1}. {e.client.name} <span className="font-normal text-ink-soft">· {e.service.name}</span>
                      </p>
                      <p className="text-ink-soft">
                        {e.client.phone ? formatPhone(e.client.phone) : "Sem telefone"} · {STATUS[e.status]}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:flex">
                      {link && (
                        <a href={link} target="_blank" rel="noopener noreferrer" className={linkCls}>
                          Avisar pelo WhatsApp
                        </a>
                      )}
                      {e.status === "WAITING" && (
                        <form action={setWaitlistStatus}>
                          <input type="hidden" name="id" value={e.id} />
                          <input type="hidden" name="status" value="NOTIFIED" />
                          <Button type="submit" variant="secondary" className="w-full">
                            Marcar como avisado
                          </Button>
                        </form>
                      )}
                      <Link
                        href={`/agenda/novo?cliente=${e.client.id}&servico=${e.service.id}&data=${localDate(freed.start)}&profissional=${freed.professionalId}&espera=${e.id}`}
                        className="col-span-2 inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
                      >
                        Agendar
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold">Incluir na lista</h2>
        {client ? (
          <div className="mt-3 flex flex-col gap-4">
            <p className="text-sm">
              Cliente: <b>{client.name}</b>{" "}
              <Link href="/agenda/espera" className="ml-2 font-medium text-brand-700 hover:underline">
                Trocar
              </Link>
            </p>
            <WaitlistForm clientId={client.id} services={services} professionals={professionals} today={today} until={addDays(today, 30)} />
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            <form className="flex flex-col gap-2 sm:flex-row" role="search">
              <label htmlFor="q" className="sr-only">
                Buscar cliente
              </label>
              <Input name="q" type="search" defaultValue={q} placeholder="Nome ou telefone do cliente" className="sm:flex-1" />
              <Button type="submit" variant="secondary">
                Buscar
              </Button>
            </form>
            {q.length >= 2 &&
              (results.length ? (
                <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
                  {results.map((c) => (
                    <li key={c.id}>
                      <Link href={`/agenda/espera?cliente=${c.id}`} className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-subtle">
                        <span className="min-w-0 truncate font-medium">{c.name}</span>
                        <span className="shrink-0 text-ink-soft">{c.phone ? formatPhone(c.phone) : ""}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-soft">
                  Nenhum cliente encontrado. Cadastre em{" "}
                  <Link href="/agenda/novo" className="font-medium text-brand-700 hover:underline">
                    Novo agendamento
                  </Link>
                  .
                </p>
              ))}
          </div>
        )}
      </Card>

      <Card className="p-0 sm:p-0">
        <h2 className="px-5 pt-5 text-lg font-semibold">Na fila ({entries.length})</h2>
        {entries.length === 0 ? (
          <p className="px-5 py-4 text-sm text-ink-soft">Ninguém na lista de espera.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {entries.map((e) => (
              <li key={e.id} className="flex flex-col gap-2 px-5 py-3 lg:flex-row lg:items-center">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">
                    {e.client.name} <span className="font-normal text-ink-soft">· {e.service.name}</span>
                  </p>
                  <p className="text-ink-soft">
                    {day.format(e.fromDate)} a {day.format(e.toDate)} · {PERIODS[e.period as Period]} · {e.professional?.name ?? "qualquer profissional"} · {STATUS[e.status]}
                    {e.notes ? ` · ${e.notes}` : ""}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex">
                  <Link href={`/agenda/novo?cliente=${e.client.id}&servico=${e.service.id}&data=${e.fromDate.toISOString().slice(0, 10) < today ? today : e.fromDate.toISOString().slice(0, 10)}&espera=${e.id}`} className={linkCls}>
                    Ver horários
                  </Link>
                  <form action={setWaitlistStatus}>
                    <input type="hidden" name="id" value={e.id} />
                    <input type="hidden" name="status" value="REMOVED" />
                    <Button type="submit" variant="ghost" className="w-full" aria-label={`Tirar ${e.client.name} da lista`}>
                      Tirar da lista
                    </Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
