import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Card, Input, Select } from "@/components/ui";
import { db } from "@/lib/db";
import { requireMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { addDays, formatTime, localDate, weekStart } from "@/lib/time-clock";
import { at, weekday } from "@/lib/agenda/availability";
import { agendaAccess } from "@/lib/agenda/server";
import { DragArea } from "./drag-area";
import { STATUS_LABELS, STATUS_STYLES, type Status } from "@/lib/agenda/status";
import type { Prisma } from "@/generated/prisma/client";

export const metadata: Metadata = { title: "Agenda" };

const VIEWS = { dia: "Dia", semana: "Semana", mes: "Mês" } as const;
type View = keyof typeof VIEWS;
const PX_PER_MIN = 1.6;
const longDay = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const utcDate = (d: string) => new Date(`${d}T12:00:00Z`);
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export default async function AgendaPage(props: PageProps<"/agenda">) {
  const me = await requireMember();
  const access = await agendaAccess(me);
  if (!access) redirect("/painel?sem-permissao=1");
  const params = await props.searchParams;
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");

  if (!me.clinic.setupCompletedAt) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Agenda</h1>
        <Card>
          <p className="text-sm">A agenda é liberada quando o setup da clínica for concluído.</p>
          {can(me.role, "setup:manage") && (
            <Link href="/setup" className="mt-3 inline-flex min-h-11 items-center font-medium text-brand-700 hover:underline">
              Continuar o setup
            </Link>
          )}
        </Card>
      </div>
    );
  }

  const today = localDate(new Date());
  const view: View = str("v") in VIEWS ? (str("v") as View) : "dia";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str("d")) ? str("d") : today;
  const filter = { p: access.scope === "own" ? (access.professionalId ?? "none") : str("p"), r: str("r"), s: str("s") };

  let from: string;
  let to: string;
  if (view === "dia") [from, to] = [date, addDays(date, 1)];
  else if (view === "semana") [from, to] = [weekStart(date), addDays(weekStart(date), 7)];
  else {
    const first = `${date.slice(0, 7)}-01`;
    from = weekStart(first);
    const next = addDays(first, 32).slice(0, 7) + "-01";
    to = addDays(weekStart(addDays(next, -1)), 7);
  }

  const where: Prisma.AppointmentWhereInput = {
    clinicId: me.clinic.id,
    startsAt: { gte: at(from, "00:00"), lt: at(to, "00:00") },
    ...(filter.p ? { professionalId: filter.p } : {}),
    ...(filter.r ? { roomId: filter.r } : {}),
    ...(filter.s ? { serviceId: filter.s } : {}),
    ...(view !== "dia" ? { status: { not: "CANCELED" } } : {}),
  };
  const [appointments, professionals, rooms, services] = await Promise.all([
    db.appointment.findMany({
      where,
      orderBy: { startsAt: "asc" },
      select: {
        id: true,
        startsAt: true,
        endsAt: true,
        status: true,
        professionalId: true,
        client: { select: { name: true } },
        service: { select: { name: true } },
        room: { select: { name: true } },
        professional: { select: { name: true } },
      },
    }),
    db.professional.findMany({
      where: { clinicId: me.clinic.id, active: true, ...(access.scope === "own" ? { id: filter.p } : {}) },
      orderBy: { name: "asc" },
      select: { id: true, name: true, schedules: { select: { weekday: true, startsAt: true, endsAt: true, lunchStart: true, lunchEnd: true } } },
    }),
    db.room.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.service.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const link = (patch: Record<string, string>) => {
    const q = new URLSearchParams({ v: view, d: date, ...(filter.p && access.scope === "all" ? { p: filter.p } : {}), ...(filter.r ? { r: filter.r } : {}), ...(filter.s ? { s: filter.s } : {}), ...patch });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    return `/agenda?${q}`;
  };
  const step = view === "dia" ? 1 : view === "semana" ? 7 : 0;
  const prev = step ? addDays(date, -step) : addDays(`${date.slice(0, 7)}-01`, -1).slice(0, 7) + "-01";
  const next = step ? addDays(date, step) : addDays(`${date.slice(0, 7)}-01`, 32).slice(0, 7) + "-01";
  const title = view === "dia" ? longDay.format(utcDate(date)) : view === "semana" ? `Semana de ${shortDay.format(utcDate(from))}` : monthName.format(utcDate(date));
  const deskUser = access.scope === "all";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Agenda</h1>
          <p className="mt-1 text-sm text-ink-soft first-letter:uppercase">{title}</p>
        </div>
        {deskUser && (
          <div className="grid grid-cols-3 gap-2 sm:flex">
            <Link href="/agenda/espera" className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-line px-3 text-sm font-medium hover:bg-subtle sm:flex-none">
              Lista de espera
            </Link>
            <Link href="/agenda/bloqueios" className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-line px-3 text-sm font-medium hover:bg-subtle sm:flex-none">
              Bloqueios
            </Link>
            <Link href="/agenda/lembretes" className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-line px-3 text-sm font-medium hover:bg-subtle sm:flex-none">
              Lembretes
            </Link>
            <Link
              href={`/agenda/novo?data=${date < today ? today : date}${filter.p ? `&profissional=${filter.p}` : ""}${filter.s ? `&servico=${filter.s}` : ""}`}
              className="col-span-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
            >
              Novo agendamento
            </Link>
          </div>
        )}
      </div>

      {access.scope === "own" && !access.professionalId && (
        <p className="rounded-lg border border-line bg-subtle px-4 py-3 text-sm">Seu usuário ainda não está ligado a um cadastro de profissional. Peça à recepção ou ao gestor.</p>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="Visualização" className="flex rounded-lg border border-line p-0.5">
            {(Object.keys(VIEWS) as View[]).map((v) => (
              <Link
                key={v}
                href={link({ v })}
                aria-current={v === view ? "page" : undefined}
                className="flex min-h-10 items-center rounded-md px-3 text-sm aria-[current=page]:bg-brand-600 aria-[current=page]:text-white"
              >
                {VIEWS[v]}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            <Link href={link({ d: prev })} aria-label="Anterior" className="flex size-11 items-center justify-center rounded-lg border border-line hover:bg-subtle">
              ‹
            </Link>
            <Link href={link({ d: today })} className="flex min-h-11 items-center rounded-lg border border-line px-3 text-sm hover:bg-subtle">
              Hoje
            </Link>
            <Link href={link({ d: next })} aria-label="Próximo" className="flex size-11 items-center justify-center rounded-lg border border-line hover:bg-subtle">
              ›
            </Link>
          </div>
        </div>
        <form className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center" aria-label="Filtros">
          <input type="hidden" name="v" value={view} />
          <label className="sr-only" htmlFor="d">
            Dia
          </label>
          <Input name="d" type="date" defaultValue={date} className="sm:w-40" />
          {deskUser && (
            <>
              <label className="sr-only" htmlFor="p">
                Profissional
              </label>
              <Select name="p" defaultValue={filter.p} className="sm:w-44">
                <option value="">Todos os profissionais</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </>
          )}
          <label className="sr-only" htmlFor="r">
            Sala
          </label>
          <Select name="r" defaultValue={filter.r} className="sm:w-36">
            <option value="">Todas as salas</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="s">
            Serviço
          </label>
          <Select name="s" defaultValue={filter.s} className="sm:w-44">
            <option value="">Todos os serviços</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="secondary" className={deskUser ? "" : "col-span-2"}>
            Filtrar
          </Button>
        </form>
      </div>

      {view === "dia" && (
        <DragArea date={date} enabled={deskUser && date >= today} pxPerMin={PX_PER_MIN}>
          {deskUser && date >= today && <p className="mb-2 hidden text-xs text-ink-soft md:block">Arraste um cartão para outro horário ou profissional para remarcar.</p>}
          <DayView date={date} appointments={appointments} professionals={professionals} clinicId={me.clinic.id} />
        </DragArea>
      )}
      {view === "semana" && <WeekView from={from} appointments={appointments} link={link} today={today} />}
      {view === "mes" && <MonthView from={from} to={to} month={date.slice(0, 7)} appointments={appointments} link={link} today={today} />}
    </div>
  );
}

type Appt = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
  professionalId: string;
  client: { name: string };
  service: { name: string };
  room: { name: string };
  professional: { name: string };
};
type Pro = { id: string; name: string; schedules: { weekday: number; startsAt: string; endsAt: string; lunchStart: string | null; lunchEnd: string | null }[] };

async function DayView({ date, appointments, professionals, clinicId }: { date: string; appointments: Appt[]; professionals: Pro[]; clinicId: string }) {
  const wd = weekday(date);
  const [hours, closed, blocks] = await Promise.all([
    db.businessHours.findMany({ where: { clinicId, weekday: wd }, select: { opensAt: true, closesAt: true } }),
    db.closedDay.findFirst({ where: { clinicId, date: new Date(`${date}T00:00:00Z`) }, select: { description: true } }),
    db.agendaBlock.findMany({
      where: { clinicId, professionalId: { not: null }, startsAt: { lt: at(date, "23:59") }, endsAt: { gt: at(date, "00:00") } },
      select: { professionalId: true, startsAt: true, endsAt: true, reason: true },
    }),
  ]);
  const opens = Math.min(...hours.map((h) => minutes(h.opensAt)), ...appointments.map((a) => minutes(formatTime(a.startsAt))), 8 * 60);
  const closes = Math.max(...hours.map((h) => minutes(h.closesAt)), ...appointments.map((a) => minutes(formatTime(a.endsAt))), 18 * 60);
  const start = Math.floor(opens / 60) * 60;
  const end = Math.ceil(closes / 60) * 60;
  const height = (end - start) * PX_PER_MIN;
  const y = (min: number) => (Math.max(start, Math.min(end, min)) - start) * PX_PER_MIN;
  const timeOf = (d: Date) => {
    const t = formatTime(d);
    return localDate(d) < date ? start : localDate(d) > date ? end : minutes(t);
  };
  const cols = professionals.filter((p) => p.schedules.some((s) => s.weekday === wd) || appointments.some((a) => a.professionalId === p.id));

  if (!cols.length) {
    return <Card><p className="text-sm text-ink-soft">{closed ? `Clínica fechada: ${closed.description}.` : "Nenhum profissional trabalha neste dia."}</p></Card>;
  }
  return (
    <Card className="p-0 sm:p-0">
      {closed && <p className="border-b border-line px-4 py-2 text-sm text-danger">Clínica fechada: {closed.description}.</p>}
      {hours.length === 0 && !closed && <p className="border-b border-line px-4 py-2 text-sm text-ink-soft">A clínica não abre neste dia da semana.</p>}
      <div className="max-h-[75vh] overflow-auto">
        <div className="flex min-w-max">
          <div className="sticky left-0 z-20 w-14 shrink-0 border-r border-line bg-surface">
            <div className="sticky top-0 z-10 h-11 border-b border-line bg-surface" />
            <div className="relative" style={{ height }}>
              {Array.from({ length: (end - start) / 60 + 1 }, (_, i) => (
                <span key={i} className={`absolute right-2 text-xs text-ink-soft ${i ? "-translate-y-1/2" : ""}`} style={{ top: i * 60 * PX_PER_MIN }}>
                  {String((start + i * 60) / 60).padStart(2, "0")}h
                </span>
              ))}
            </div>
          </div>
          {cols.map((p) => {
            const s = p.schedules.find((x) => x.weekday === wd);
            const off: [number, number, string][] = [];
            if (s) {
              off.push([start, minutes(s.startsAt), ""], [minutes(s.endsAt), end, ""]);
              if (s.lunchStart && s.lunchEnd) off.push([minutes(s.lunchStart), minutes(s.lunchEnd), "Almoço"]);
            } else off.push([start, end, "Folga"]);
            for (const b of blocks.filter((b) => b.professionalId === p.id)) off.push([timeOf(b.startsAt), timeOf(b.endsAt), b.reason]);
            const mine = appointments.filter((a) => a.professionalId === p.id);
            return (
              <div key={p.id} className="w-48 shrink-0 border-r border-line last:border-r-0">
                <div className="sticky top-0 z-10 flex h-11 items-center border-b border-line bg-surface px-3 text-sm font-medium">
                  <span className="truncate">{p.name}</span>
                </div>
                <div
                  className="relative"
                  data-drop-pro={p.id}
                  data-drop-start={start}
                  style={{ height, backgroundImage: `repeating-linear-gradient(to bottom, var(--line) 0 1px, transparent 1px ${60 * PX_PER_MIN}px)` }}
                >
                  {off.filter(([a, b]) => b > a).map(([a, b, label], i) => (
                    <div
                      key={i}
                      className="absolute inset-x-0 bg-[repeating-linear-gradient(45deg,var(--subtle)_0_6px,transparent_6px_12px)] px-2 pt-1 text-[11px] text-ink-soft"
                      style={{ top: y(a), height: y(b) - y(a) }}
                    >
                      {label}
                    </div>
                  ))}
                  {mine.map((a) => {
                    const top = y(minutes(formatTime(a.startsAt)));
                    const h = Math.max(28, y(minutes(formatTime(a.endsAt))) - top);
                    return (
                      <Link
                        key={a.id}
                        href={`/agenda/${a.id}`}
                        data-appt={a.id}
                        data-movable={a.status === "REQUESTED" || a.status === "CONFIRMED" ? "1" : "0"}
                        draggable={a.status === "REQUESTED" || a.status === "CONFIRMED"}
                        className={`absolute inset-x-1 overflow-hidden rounded-md border-l-4 border px-2 py-1 text-xs hover:z-10 hover:shadow ${STATUS_STYLES[a.status as Status]}`}
                        style={{ top, height: h }}
                        title={`${formatTime(a.startsAt)} ${a.client.name}, ${a.service.name} (${STATUS_LABELS[a.status as Status]})`}
                      >
                        <span className="block truncate font-semibold">
                          {formatTime(a.startsAt)} {a.client.name}
                        </span>
                        <span className="block truncate">{a.service.name}</span>
                        <span className="block truncate text-ink-soft">
                          {a.room.name} · {STATUS_LABELS[a.status as Status]}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

function ApptRow({ a }: { a: Appt }) {
  return (
    <li>
      <Link href={`/agenda/${a.id}`} className={`block rounded-md border border-l-4 px-2 py-1.5 text-xs hover:shadow ${STATUS_STYLES[a.status as Status]}`}>
        <span className="block truncate font-semibold">
          {formatTime(a.startsAt)} {a.client.name}
        </span>
        <span className="block truncate">
          {a.service.name} · {a.professional.name}
        </span>
      </Link>
    </li>
  );
}

function WeekView({ from, appointments, link, today }: { from: string; appointments: Appt[]; link: (p: Record<string, string>) => string; today: string }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
      {days.map((d) => {
        const list = appointments.filter((a) => localDate(a.startsAt) === d);
        return (
          <Card key={d} className={`p-3 sm:p-3 ${d === today ? "border-brand-600" : ""}`}>
            <Link href={link({ v: "dia", d })} className="text-sm font-semibold capitalize text-brand-700 hover:underline">
              {shortDay.format(utcDate(d))}
            </Link>
            {list.length ? (
              <ul className="mt-2 flex flex-col gap-1.5">
                {list.map((a) => (
                  <ApptRow key={a.id} a={a} />
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-ink-soft">Sem agendamentos</p>
            )}
          </Card>
        );
      })}
    </div>
  );
}

function MonthView({ from, to, month, appointments, link, today }: { from: string; to: string; month: string; appointments: Appt[]; link: (p: Record<string, string>) => string; today: string }) {
  const days: string[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) days.push(d);
  const count = new Map<string, number>();
  for (const a of appointments) count.set(localDate(a.startsAt), (count.get(localDate(a.startsAt)) ?? 0) + 1);
  return (
    <Card className="p-2 sm:p-4">
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-ink-soft">
        {["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((w) => (
          <span key={w} className="py-1">
            {w}
          </span>
        ))}
        {days.map((d) => {
          const n = count.get(d) ?? 0;
          return (
            <Link
              key={d}
              href={link({ v: "dia", d })}
              aria-label={`${d.slice(8)}/${d.slice(5, 7)}: ${n} agendamento(s)`}
              className={`flex min-h-14 flex-col items-center justify-start gap-1 rounded-md border p-1 hover:bg-subtle ${d.startsWith(month) ? "border-line text-ink" : "border-transparent text-ink-faint"} ${d === today ? "border-brand-600 font-semibold" : ""}`}
            >
              <span>{Number(d.slice(8))}</span>
              {n > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] text-white">{n}</span>}
            </Link>
          );
        })}
      </div>
    </Card>
  );
}
