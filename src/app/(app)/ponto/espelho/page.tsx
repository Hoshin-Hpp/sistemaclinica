import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { WEEKDAYS } from "@/lib/br";
import { addDays, dayRange, formatHours, formatTime, KIND_LABELS, localDate, scheduledMinutes, weekStart, workedMinutes } from "@/lib/time-clock";
import { ManualForm } from "./manual-form";

export const metadata: Metadata = { title: "Espelho de ponto" };

const SOURCE_NOTE = { KIOSK: "", MOBILE: "celular", MANUAL: "manual" } as const;

function balance(min: number) {
  const sign = min < 0 ? "−" : "+";
  return `${sign}${formatHours(Math.abs(min))}`;
}

export default async function EspelhoPage(props: PageProps<"/ponto/espelho">) {
  const me = await requirePermission("timeclock:manage");
  const params = await props.searchParams;
  const now = new Date();
  const today = localDate(now);
  const requested = typeof params.semana === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.semana) ? params.semana : today;
  const monday = weekStart(requested);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const from = dayRange(monday).start;
  const to = dayRange(days[6]).end;
  const onlyId = typeof params.profissional === "string" ? params.profissional : "";

  const professionals = await db.professional.findMany({
    where: { clinicId: me.clinic.id, OR: [{ active: true }, { timeEntries: { some: { at: { gte: from, lt: to } } } }] },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      createdAt: true,
      schedules: true,
      timeEntries: { where: { at: { gte: from, lt: to } }, orderBy: { at: "asc" } },
    },
  });
  const shown = onlyId ? professionals.filter((p) => p.id === onlyId) : professionals;
  const fmtDay = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
  const link = (semana: string, profissional = onlyId) => `/ponto/espelho?semana=${semana}${profissional ? `&profissional=${profissional}` : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/ponto" className="text-sm text-brand-600 hover:underline">
          ← Ponto
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Espelho de ponto</h1>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Link href={link(addDays(monday, -7))} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-3 text-sm hover:bg-subtle" aria-label="Semana anterior">
          ←
        </Link>
        <span className="px-2 text-sm font-medium">
          Semana de {fmtDay(monday)} a {fmtDay(days[6])}
        </span>
        <Link href={link(addDays(monday, 7))} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-3 text-sm hover:bg-subtle" aria-label="Próxima semana">
          →
        </Link>
        {monday !== weekStart(today) && (
          <Link href={link(today)} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-brand-600 hover:bg-subtle">
            Esta semana
          </Link>
        )}
        <form className="ml-auto flex gap-2" action="/ponto/espelho">
          <input type="hidden" name="semana" value={monday} />
          <select name="profissional" defaultValue={onlyId} aria-label="Profissional" className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm">
            <option value="">Todos os profissionais</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-subtle">Filtrar</button>
        </form>
      </div>

      {shown.map((p) => {
        let weekWorked = 0;
        let weekExpected = 0;
        const rows = days.map((d) => {
          const { start, end } = dayRange(d);
          const entries = p.timeEntries.filter((e) => e.at >= start && e.at < end);
          const sched = p.schedules.find((s) => s.weekday === new Date(`${d}T12:00:00Z`).getUTCDay());
          const worked = workedMinutes(entries, d === today ? now : undefined);
          // Dias antes do cadastro do profissional não contam como falta.
          const expected = d <= today && d >= localDate(p.createdAt) ? scheduledMinutes(sched) : 0;
          weekWorked += worked;
          weekExpected += expected;
          return { d, entries, worked, expected, future: d > today };
        });
        return (
          <Card key={p.id} className="overflow-hidden p-0 sm:p-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5 sm:px-6">
              <h2 className="text-lg font-semibold">{p.name}</h2>
              <p className="text-sm text-ink-soft">
                {formatHours(weekWorked)} de {formatHours(weekExpected)} previstas ·{" "}
                <span className={weekWorked - weekExpected < 0 ? "text-danger" : "text-ok"}>{balance(weekWorked - weekExpected)}</span>
              </p>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-ink-soft">
                  <tr className="border-y border-line">
                    <th className="px-5 py-2 font-medium sm:px-6">Dia</th>
                    <th className="px-3 py-2 font-medium">Marcações</th>
                    <th className="px-3 py-2 text-right font-medium">Trabalhado</th>
                    <th className="px-5 py-2 text-right font-medium sm:px-6">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.d} className="border-b border-line last:border-0">
                      <td className="whitespace-nowrap px-5 py-2 sm:px-6">
                        {WEEKDAYS[new Date(`${r.d}T12:00:00Z`).getUTCDay()].slice(0, 3)} {fmtDay(r.d)}
                      </td>
                      <td className="px-3 py-2">
                        {r.entries.length ? (
                          <ul className="flex flex-wrap gap-1.5">
                            {r.entries.map((e) => (
                              <li
                                key={e.id}
                                title={`${KIND_LABELS[e.kind]}${e.reason ? `: ${e.reason}` : ""}`}
                                className={`rounded-full px-2 py-0.5 tabular-nums ${e.source === "MANUAL" ? "border border-dashed border-line" : "bg-subtle"}`}
                              >
                                {formatTime(e.at)}
                                {SOURCE_NOTE[e.source] && <span className="ml-1 text-xs text-ink-soft">{SOURCE_NOTE[e.source]}</span>}
                                {e.latitude !== null && e.longitude !== null && (
                                  <a
                                    href={`https://www.google.com/maps?q=${e.latitude},${e.longitude}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="ml-1 text-xs text-brand-600 underline"
                                  >
                                    mapa
                                  </a>
                                )}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-ink-faint">{r.future ? "" : r.expected ? "Sem marcação" : "Folga"}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.worked || r.entries.length ? formatHours(r.worked) : ""}</td>
                      <td className={`px-5 py-2 text-right tabular-nums sm:px-6 ${r.worked - r.expected < 0 ? "text-danger" : ""}`}>
                        {r.future || (!r.expected && !r.worked) ? "" : balance(r.worked - r.expected)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}

      <Card>
        <h2 className="mb-1 text-lg font-semibold">Lançamento manual</h2>
        <p className="mb-4 text-sm text-ink-soft">Para esquecimento ou falha da câmera. Aparece no espelho com borda tracejada.</p>
        <ManualForm professionals={professionals.map((p) => ({ id: p.id, name: p.name }))} today={today} />
      </Card>
    </div>
  );
}
