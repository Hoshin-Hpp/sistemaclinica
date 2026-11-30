import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { formatDuration, formatMoney, moneyInput } from "@/lib/br";
import { pendingSuggestions } from "@/lib/service-validation";
import { finishServices, setPackageActive, setServiceActive } from "./actions";
import { ServiceForm } from "./service-form";
import { PackageForm } from "./package-form";

export const metadata: Metadata = { title: "Setup: serviços e pacotes" };

export default async function ServicosPage(props: PageProps<"/setup/servicos">) {
  const me = await requirePermission("setup:manage");
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 5) redirect("/setup");
  const params = await props.searchParams;
  const clinicId = me.clinic.id;

  const [clinic, professionals, rooms, equipment, services, packages] = await Promise.all([
    db.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { siteServices: true } }),
    db.professional.findMany({ where: { clinicId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.room.findMany({ where: { clinicId, active: true }, orderBy: { name: "asc" }, include: { unit: { select: { name: true } } } }),
    db.equipment.findMany({ where: { clinicId, rooms: { some: { room: { active: true } } } }, orderBy: { name: "asc" } }),
    db.service.findMany({
      where: { clinicId },
      orderBy: [{ active: "desc" }, { category: "asc" }, { name: "asc" }],
      include: {
        professionals: { include: { professional: { select: { name: true } } } },
        rooms: { include: { room: { select: { name: true } } } },
        equipment: { include: { equipment: { select: { name: true } } } },
      },
    }),
    db.package.findMany({
      where: { clinicId },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: { items: { include: { service: { select: { name: true } } } } },
    }),
  ]);

  const multiUnit = new Set(rooms.map((r) => r.unitId)).size > 1;
  const proOptions = professionals.map((p) => ({ id: p.id, label: p.name }));
  const roomOptions = rooms.map((r) => ({ id: r.id, label: r.name, detail: multiUnit ? r.unit.name : undefined }));
  const eqOptions = equipment.map((q) => ({ id: q.id, label: q.name }));
  const categories = [...new Set(services.map((s) => s.category).filter((c): c is string => !!c))];
  const suggestions = pendingSuggestions(clinic.siteServices, services.map((s) => s.name));
  const picked = typeof params.sugestao === "string" ? params.sugestao.slice(0, 80) : "";
  const activeServices = services.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, price: Number(s.price) }));
  const step5Done = (me.clinic.setupStep ?? 99) > 5;

  const newServiceInitial: Record<string, string> = { name: picked, durationMin: "60", prepMin: "0", bookable: "on" };
  if (professionals.length === 1) newServiceInitial[`pro-${professionals[0].id}`] = "on";

  return (
    <div className="flex flex-col gap-6">
      {params.erro === "servico" && <Alert>Cadastre pelo menos um serviço ativo para continuar.</Alert>}
      {params.ok && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Etapa de serviços e pacotes concluída.{" "}
          <Link href="/setup/comissoes" className="font-medium underline">
            Seguir para comissões
          </Link>
        </p>
      )}

      {suggestions.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold">Encontrados no site da clínica</h2>
          <p className="mb-3 text-sm text-ink-soft">Toque em um serviço para cadastrá-lo com o nome já preenchido.</p>
          <ul className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <li key={s}>
                <Link
                  href={`/setup/servicos?sugestao=${encodeURIComponent(s)}#novo-servico`}
                  scroll={false}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm ${s === picked ? "border-brand-600 bg-brand-600/10 text-brand-700" : "border-line hover:bg-subtle"}`}
                >
                  {s}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {services.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          {services.map((s) => (
            <Card key={s.id} className={s.active ? "" : "opacity-60"}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-semibold">{s.name}</h2>
                  <p className="text-sm text-ink-soft">
                    {s.category ? `${s.category} · ` : ""}
                    {formatDuration(s.durationMin)}
                    {s.prepMin ? ` + ${s.prepMin} min de preparo` : ""} · {formatMoney(s.price)}
                  </p>
                </div>
                <form action={setServiceActive.bind(null, s.id, !s.active)}>
                  <button className="min-h-11 rounded-lg px-3 text-sm text-brand-600 hover:bg-subtle">{s.active ? "Desativar" : "Reativar"}</button>
                </form>
              </div>
              <dl className="mt-3 grid gap-1 text-sm">
                <div>
                  <dt className="inline text-ink-soft">Profissionais: </dt>
                  <dd className="inline">
                    {s.professionals
                      .map((p) => (p.price ? `${p.professional.name} (${formatMoney(p.price)})` : p.professional.name))
                      .join(", ")}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-ink-soft">Salas: </dt>
                  <dd className="inline">{s.rooms.length ? s.rooms.map((r) => r.room.name).join(", ") : "qualquer sala"}</dd>
                </div>
                {s.equipment.length > 0 && (
                  <div>
                    <dt className="inline text-ink-soft">Equipamentos: </dt>
                    <dd className="inline">{s.equipment.map((q) => q.equipment.name).join(", ")}</dd>
                  </div>
                )}
                {!s.bookable && <dd className="text-ink-soft">Agendado só pela recepção.</dd>}
              </dl>
              <details className="mt-2">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm text-ink-soft">Editar serviço</summary>
                <div className="mt-3">
                  <ServiceForm
                    serviceId={s.id}
                    professionals={proOptions}
                    rooms={roomOptions}
                    equipment={eqOptions}
                    categories={categories}
                    initial={{
                      name: s.name,
                      category: s.category ?? "",
                      durationMin: String(s.durationMin),
                      prepMin: String(s.prepMin),
                      price: moneyInput(s.price),
                      supplyCost: Number(s.supplyCost) ? moneyInput(s.supplyCost) : "",
                      description: s.description ?? "",
                      materials: s.materials ?? "",
                      bookable: s.bookable ? "on" : "",
                      ...Object.fromEntries(s.professionals.flatMap((p) => [[`pro-${p.professionalId}`, "on"], [`pro-price-${p.professionalId}`, moneyInput(p.price)]])),
                      ...Object.fromEntries(s.rooms.map((r) => [`room-${r.roomId}`, "on"])),
                      ...Object.fromEntries(s.equipment.map((q) => [`eq-${q.equipmentId}`, "on"])),
                    }}
                  />
                </div>
              </details>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <h2 id="novo-servico" className="mb-4 scroll-mt-20 text-lg font-semibold">
          {services.length ? "Adicionar serviço" : "Adicionar o primeiro serviço"}
        </h2>
        <ServiceForm
          key={picked}
          serviceId={null}
          professionals={proOptions}
          rooms={roomOptions}
          equipment={eqOptions}
          categories={categories}
          initial={newServiceInitial}
        />
      </Card>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Pacotes</h2>
          <p className="text-sm text-ink-soft">Opcional. Pacotes juntam sessões de um ou mais serviços com preço e validade próprios.</p>
        </div>
        {packages.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-2">
            {packages.map((p) => (
              <Card key={p.id} className={p.active ? "" : "opacity-60"}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-lg font-semibold">{p.name}</h3>
                    <p className="text-sm text-ink-soft">
                      {formatMoney(p.price)} · válido por {p.validityDays} {p.validityDays === 1 ? "dia" : "dias"}
                    </p>
                  </div>
                  <form action={setPackageActive.bind(null, p.id, !p.active)}>
                    <button className="min-h-11 rounded-lg px-3 text-sm text-brand-600 hover:bg-subtle">{p.active ? "Desativar" : "Reativar"}</button>
                  </form>
                </div>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {p.items.map((i) => (
                    <li key={i.serviceId} className="rounded-full bg-subtle px-2.5 py-1 text-xs">
                      {i.sessions}x {i.service.name}
                    </li>
                  ))}
                </ul>
                <details className="mt-2">
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm text-ink-soft">Editar pacote</summary>
                  <div className="mt-3">
                    <PackageForm
                      packageId={p.id}
                      services={activeServices}
                      initial={{
                        name: p.name,
                        price: moneyInput(p.price),
                        validityDays: String(p.validityDays),
                        description: p.description ?? "",
                        ...Object.fromEntries(p.items.map((i) => [`sess-${i.serviceId}`, String(i.sessions)])),
                      }}
                    />
                  </div>
                </details>
              </Card>
            ))}
          </div>
        )}
        <Card>
          <h3 className="mb-4 text-lg font-semibold">{packages.length ? "Adicionar pacote" : "Adicionar um pacote"}</h3>
          {activeServices.length ? (
            <PackageForm packageId={null} services={activeServices} initial={{}} />
          ) : (
            <p className="text-sm text-ink-soft">Cadastre um serviço primeiro para montar pacotes com ele.</p>
          )}
        </Card>
      </section>

      {!step5Done && (
        <form action={finishServices} className="flex justify-end">
          <Button type="submit" className="w-full sm:w-auto">
            Concluir etapa de serviços
          </Button>
        </form>
      )}
    </div>
  );
}
