import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert, Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { finishUnits, removeClosedDay } from "../actions";
import { AddUnitForm, ClosedDayForm, UnitForm } from "./unit-forms";

export const metadata: Metadata = { title: "Setup: unidades e funcionamento" };

export default async function UnidadesPage(props: PageProps<"/setup/unidades">) {
  const me = await requirePermission("setup:manage");
  // Etapas só abrem depois das anteriores.
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 2) redirect("/setup");
  const params = await props.searchParams;
  const units = await db.unit.findMany({
    where: { clinicId: me.clinic.id, active: true },
    orderBy: { createdAt: "asc" },
    include: { businessHours: true, closedDays: { orderBy: { date: "asc" } } },
  });

  return (
    <div className="flex flex-col gap-6">
      {params.erro === "horario" && <Alert>Defina o horário de funcionamento de pelo menos uma unidade para continuar.</Alert>}

      {units.map((unit) => (
        <Card key={unit.id}>
          <UnitForm
            unitId={unit.id}
            initial={{
              name: unit.name,
              zipCode: unit.zipCode ?? "",
              street: unit.street ?? "",
              number: unit.number ?? "",
              district: unit.district ?? "",
              city: unit.city ?? "",
              state: unit.state ?? "",
            }}
            hours={unit.businessHours.map((h) => ({ weekday: h.weekday, opensAt: h.opensAt, closesAt: h.closesAt }))}
          />
          <div className="mt-6 border-t border-line pt-5">
            <h3 className="font-medium">Feriados e dias fechados</h3>
            {unit.closedDays.length > 0 ? (
              <ul className="mt-2 divide-y divide-line">
                {unit.closedDays.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span>
                      <span className="font-medium">{d.date.toLocaleDateString("pt-BR", { timeZone: "UTC" })}</span> · {d.description}
                    </span>
                    <form action={removeClosedDay.bind(null, d.id)}>
                      <button className="min-h-11 rounded-lg px-3 text-brand-600 hover:bg-subtle" aria-label={`Remover ${d.description}`}>
                        Remover
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">Nenhum dia fechado cadastrado.</p>
            )}
            <ClosedDayForm unitId={unit.id} />
          </div>
        </Card>
      ))}

      <Card>
        <h2 className="mb-4 text-lg font-semibold">Adicionar outra unidade</h2>
        <AddUnitForm />
      </Card>

      <form action={finishUnits} className="flex justify-end">
        <Button type="submit" className="w-full sm:w-auto">
          Continuar para salas
        </Button>
      </form>
    </div>
  );
}
