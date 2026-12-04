import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { localDate } from "@/lib/time-clock";
import { deleteBlock } from "../actions";
import { BlockForm } from "./form";

export const metadata: Metadata = { title: "Bloqueios de agenda" };

const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function BloqueiosPage() {
  const me = await requirePermission("agenda:all");
  if (!me.clinic.setupCompletedAt) redirect("/agenda");
  const [blocks, professionals, rooms] = await Promise.all([
    db.agendaBlock.findMany({
      where: { clinicId: me.clinic.id, endsAt: { gt: new Date() } },
      orderBy: { startsAt: "asc" },
      include: { professional: { select: { name: true } }, room: { select: { name: true } } },
    }),
    db.professional.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.room.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/agenda" className="text-sm text-brand-700 hover:underline">
          ← Agenda
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Bloqueios de agenda</h1>
        <p className="mt-1 text-sm text-ink-soft">Ausência, férias ou curso de um profissional, ou manutenção de uma sala. Nesses períodos a agenda não oferece horários.</p>
      </div>
      <Card>
        <BlockForm professionals={professionals} rooms={rooms} today={localDate(new Date())} />
      </Card>
      <Card className="p-0 sm:p-0">
        {blocks.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">Nenhum bloqueio programado.</p>
        ) : (
          <ul className="divide-y divide-line">
            {blocks.map((b) => (
              <li key={b.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">
                    {b.professional?.name ?? `Sala ${b.room?.name}`} · {b.reason}
                  </p>
                  <p className="text-ink-soft">
                    {fmt.format(b.startsAt)} até {fmt.format(b.endsAt)}
                  </p>
                </div>
                <form action={deleteBlock}>
                  <input type="hidden" name="id" value={b.id} />
                  <Button type="submit" variant="ghost" className="w-full sm:w-auto" aria-label={`Remover bloqueio: ${b.reason}`}>
                    Remover
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
