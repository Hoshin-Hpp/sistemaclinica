import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { formatMoney, formatPhone, onlyDigits } from "@/lib/br";
import { formatDuration } from "@/lib/br";
import { formatTime, localDate } from "@/lib/time-clock";
import { freeSlots } from "@/lib/agenda/availability";
import { dayContext, serviceInfo } from "@/lib/agenda/server";
import type { Prisma } from "@/generated/prisma/client";
import { BookingForm, QuickClientForm } from "./forms";
import { packageBalance } from "@/lib/cash";

export const metadata: Metadata = { title: "Novo agendamento" };

const shortDay = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });
const longDay = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export default async function NovoAgendamentoPage(props: PageProps<"/agenda/novo">) {
  const me = await requirePermission("agenda:all");
  if (!me.clinic.setupCompletedAt) redirect("/agenda");
  const params = await props.searchParams;
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string).trim() : "");
  const today = localDate(new Date());
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str("data")) && str("data") >= today ? str("data") : today;
  const serviceId = str("servico");
  const professionalId = str("profissional");
  const q = str("q").slice(0, 80);

  const keep = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ data: date, servico: serviceId, profissional: professionalId, cliente: str("cliente"), espera: str("espera"), ...patch });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return p.toString();
  };

  const [client, services] = await Promise.all([
    str("cliente") ? db.client.findFirst({ where: { id: str("cliente"), clinicId: me.clinic.id }, select: { id: true, name: true, phone: true } }) : null,
    db.service.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, durationMin: true, price: true } }),
  ]);

  let results: { id: string; name: string; phone: string | null }[] = [];
  if (!client && q.length >= 2) {
    const digits = onlyDigits(q);
    const or: Prisma.ClientWhereInput[] = [{ name: { contains: q, mode: "insensitive" } }];
    if (digits.length >= 3) or.push({ phone: { contains: digits } }, { cpf: { contains: digits } });
    results = await db.client.findMany({ where: { clinicId: me.clinic.id, active: true, OR: or }, orderBy: { name: "asc" }, take: 10, select: { id: true, name: true, phone: true } });
  }

  const service = serviceId ? await serviceInfo(me.clinic.id, serviceId) : null;
  // Pacotes do cliente com saldo deste serviço e válidos na data.
  const packages =
    client && serviceId
      ? (
          await db.clientPackage.findMany({
            where: { clinicId: me.clinic.id, clientId: client.id, canceledAt: null, expiresAt: { gte: new Date(`${date}T00:00:00Z`) }, items: { some: { serviceId } } },
            orderBy: { expiresAt: "asc" },
            select: { id: true, name: true, expiresAt: true, items: { select: { serviceId: true, sessions: true } }, appointments: { select: { serviceId: true, status: true } } },
          })
        )
          .map((cp) => ({ cp, left: packageBalance(cp.items, cp.appointments).find((b) => b.serviceId === serviceId)?.left ?? 0 }))
          .filter((x) => x.left > 0)
          .map(({ cp, left }) => ({ id: cp.id, label: `Usar o pacote ${cp.name} (restam ${left}, vence ${shortDay.format(cp.expiresAt)})` }))
      : [];
  const pros = service
    ? await db.professional.findMany({ where: { id: { in: service.professionalIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } })
    : [];
  let slots: { time: string; professionalId: string; professionalName: string; roomId: string; roomName: string }[] = [];
  if (service && pros.length) {
    const ctx = await dayContext(me.clinic.id, date);
    const pro = pros.some((p) => p.id === professionalId) ? professionalId : undefined;
    const name = (id: string, list: { id: string; name: string }[]) => list.find((x) => x.id === id)?.name ?? "";
    slots = freeSlots(service, ctx, { professionalId: pro, notBefore: date === today ? new Date() : undefined }).flatMap((s) =>
      s.options.map((o) => ({ time: formatTime(s.start), professionalId: o.professionalId, professionalName: name(o.professionalId, pros), roomId: o.roomId, roomName: name(o.roomId, ctx.rooms) })),
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/agenda?d=${date}`} className="text-sm text-brand-700 hover:underline">
          ← Agenda
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Novo agendamento</h1>
      </div>

      <Card>
        <h2 className="text-lg font-semibold">1. Cliente</h2>
        {client ? (
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              <b>{client.name}</b>
              {client.phone ? ` · ${formatPhone(client.phone)}` : ""}
            </p>
            <Link href={`/agenda/novo?${keep({ cliente: "" })}`} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">
              Trocar cliente
            </Link>
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-4">
            <form className="flex flex-col gap-2 sm:flex-row" role="search">
              {Object.entries({ data: date, servico: serviceId, profissional: professionalId }).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
              <label htmlFor="q" className="sr-only">
                Buscar cliente
              </label>
              <Input name="q" type="search" defaultValue={q} placeholder="Nome, telefone ou CPF" className="sm:flex-1" />
              <Button type="submit" variant="secondary">
                Buscar
              </Button>
            </form>
            {q.length >= 2 &&
              (results.length ? (
                <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
                  {results.map((c) => (
                    <li key={c.id}>
                      <Link href={`/agenda/novo?${keep({ cliente: c.id })}`} className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-subtle">
                        <span className="min-w-0 truncate font-medium">{c.name}</span>
                        <span className="shrink-0 text-ink-soft">{c.phone ? formatPhone(c.phone) : ""}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-soft">Nenhum cliente encontrado. Cadastre abaixo.</p>
              ))}
            <details open={q.length >= 2 && !results.length} className="rounded-lg border border-line px-3 py-2">
              <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">Cliente novo</summary>
              <div className="mt-2">
                <QuickClientForm back={keep({})} />
              </div>
            </details>
          </div>
        )}
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">2. Serviço, profissional e dia</h2>
        <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_180px_auto] sm:items-end">
          {client && <input type="hidden" name="cliente" value={client.id} />}
          {str("espera") && <input type="hidden" name="espera" value={str("espera")} />}
          <Field label="Serviço" name="servico">
            <Select name="servico" defaultValue={serviceId}>
              <option value="">Escolha o serviço</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({formatDuration(s.durationMin)}, {formatMoney(s.price)})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Profissional" name="profissional">
            <Select name="profissional" defaultValue={professionalId}>
              <option value="">Qualquer profissional</option>
              {(service ? pros : await db.professional.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Dia" name="data">
            <Input name="data" type="date" min={today} defaultValue={date} />
          </Field>
          <Button type="submit" variant="secondary">
            Ver horários
          </Button>
        </form>
      </Card>

      {service && (
        <Card>
          <h2 className="text-lg font-semibold">3. Horário</h2>
          <p className="mb-4 mt-1 text-sm text-ink-soft first-letter:uppercase">
            {longDay.format(new Date(`${date}T12:00:00Z`))} · {service.name}, {formatDuration(service.durationMin)}
            {service.prepMin ? ` + ${service.prepMin} min de preparo da sala` : ""}
          </p>
          {pros.length ? (
            <BookingForm clientId={client?.id ?? null} serviceId={service.id} date={date} slots={slots} professionals={pros} waitlistId={str("espera")} packages={packages} />
          ) : (
            <p className="text-sm text-danger">
              Nenhum profissional faz este serviço. Escolha quem faz em Setup &gt; Serviços e pacotes.
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
