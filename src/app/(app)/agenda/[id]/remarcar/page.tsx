import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { formatTime, localDate } from "@/lib/time-clock";
import { freeSlots } from "@/lib/agenda/availability";
import { dayContext, serviceInfo, whenText } from "@/lib/agenda/server";
import { RescheduleForm } from "./form";

export const metadata: Metadata = { title: "Remarcar" };

export default async function RemarcarPage(props: PageProps<"/agenda/[id]/remarcar">) {
  const me = await requirePermission("agenda:all");
  const [{ id }, params] = await Promise.all([props.params, props.searchParams]);
  const a = await db.appointment.findFirst({
    where: { id, clinicId: me.clinic.id },
    select: { id: true, status: true, startsAt: true, serviceId: true, professionalId: true, client: { select: { name: true } }, service: { select: { name: true } } },
  });
  if (!a) notFound();
  if (a.status !== "REQUESTED" && a.status !== "CONFIRMED") redirect(`/agenda/${id}`);
  const today = localDate(new Date());
  const raw = typeof params.data === "string" ? params.data : localDate(a.startsAt);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw >= today ? raw : today;
  const pro = typeof params.profissional === "string" ? params.profissional : "";
  const service = await serviceInfo(me.clinic.id, a.serviceId);
  const pros = service ? await db.professional.findMany({ where: { id: { in: service.professionalIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  let slots: { time: string; professionalId: string; professionalName: string; roomId: string; roomName: string }[] = [];
  if (service && pros.length) {
    const ctx = await dayContext(me.clinic.id, date);
    // O próprio agendamento não ocupa o horário que está sendo trocado.
    ctx.appointments = ctx.appointments.filter((x) => x.id !== a.id);
    const name = (pid: string, list: { id: string; name: string }[]) => list.find((x) => x.id === pid)?.name ?? "";
    slots = freeSlots(service, ctx, { professionalId: pros.some((p) => p.id === pro) ? pro : undefined, notBefore: date === today ? new Date() : undefined }).flatMap((s) =>
      s.options.map((o) => ({ time: formatTime(s.start), professionalId: o.professionalId, professionalName: name(o.professionalId, pros), roomId: o.roomId, roomName: name(o.roomId, ctx.rooms) })),
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/agenda/${a.id}`} className="text-sm text-brand-700 hover:underline">
          ← Agendamento
        </Link>
        <h1 className="mt-1 text-2xl font-semibold break-words">Remarcar: {a.client.name}</h1>
        <p className="text-sm text-ink-soft">
          {a.service.name}, hoje marcado para {whenText(a.startsAt)}
        </p>
      </div>
      <Card>
        <form className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
          <Field label="Profissional" name="profissional">
            <Select name="profissional" defaultValue={pro}>
              <option value="">Qualquer profissional</option>
              {pros.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Novo dia" name="data">
            <Input name="data" type="date" min={today} defaultValue={date} />
          </Field>
          <Button type="submit" variant="secondary">
            Ver horários
          </Button>
        </form>
      </Card>
      <Card>
        {pros.length ? <RescheduleForm id={a.id} date={date} slots={slots} professionals={pros} /> : <p className="text-sm text-danger">Nenhum profissional faz este serviço.</p>}
      </Card>
    </div>
  );
}
