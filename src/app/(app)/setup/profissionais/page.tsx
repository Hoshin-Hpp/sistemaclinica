import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { finishProfessionals, setProfessionalActive } from "./actions";
import { InvitePanel } from "./invite-panel";
import { ProfessionalForm, type ProfessionalValues } from "./professional-form";

export const metadata: Metadata = { title: "Setup: profissionais" };

const WEEK = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export default async function ProfissionaisPage(props: PageProps<"/setup/profissionais">) {
  const me = await requirePermission("setup:manage");
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 4) redirect("/setup");
  const params = await props.searchParams;

  const [units, professionals, unitHours] = await Promise.all([
    db.unit.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
    db.professional.findMany({
      where: { clinicId: me.clinic.id },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: {
        schedules: { orderBy: { weekday: "asc" } },
        photo: { select: { updatedAt: true } },
        invites: { where: { acceptedAt: null, expiresAt: { gt: new Date() } }, select: { expiresAt: true }, take: 1 },
        membership: { select: { active: true } },
      },
    }),
    db.businessHours.findMany({ where: { clinicId: me.clinic.id }, orderBy: { weekday: "asc" } }),
  ]);

  const unitOptions = units.map((u) => ({ value: u.id, label: u.name }));
  // Jornada sugerida para quem é novo: o horário de funcionamento da clínica, com almoço das 12h às 13h.
  const defaultSchedule = WEEK.map((_, d) => {
    const h = unitHours.find((x) => x.weekday === d);
    const lunch = h && h.opensAt < "12:00" && h.closesAt > "13:00";
    return { weekday: d, on: !!h, startsAt: h?.opensAt ?? "09:00", endsAt: h?.closesAt ?? "18:00", lunchStart: lunch ? "12:00" : "", lunchEnd: lunch ? "13:00" : "" };
  });
  const step4Done = (me.clinic.setupStep ?? 99) > 4;

  return (
    <div className="flex flex-col gap-6">
      {params.erro === "profissional" && <Alert>Cadastre pelo menos um profissional ativo com jornada para continuar.</Alert>}
      {params.ok && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Etapa de profissionais concluída.{" "}
          <Link href="/setup/servicos" className="font-medium underline">
            Seguir para serviços e pacotes
          </Link>
        </p>
      )}

      {professionals.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          {professionals.map((p) => {
            const status = p.membership
              ? p.membership.active
                ? { label: "Acesso ativo", cls: "bg-ok/15 text-ok" }
                : { label: "Acesso desativado", cls: "bg-subtle text-ink-soft" }
              : p.invites.length
                ? { label: "Convite enviado", cls: "bg-brand-100 text-brand-700" }
                : { label: "Sem acesso", cls: "bg-subtle text-ink-soft" };
            const initial: ProfessionalValues = {
              name: p.name,
              email: p.email ?? "",
              phone: p.phone ?? "",
              cpf: p.cpf ?? "",
              birthDate: p.birthDate ? p.birthDate.toISOString().slice(0, 10) : "",
              registry: p.registry ?? "",
              unitId: p.unitId ?? "",
              specialties: p.specialties.join(", "),
              bio: p.bio ?? "",
            };
            const schedule = WEEK.map((_, d) => {
              const s = p.schedules.find((x) => x.weekday === d);
              return { weekday: d, on: !!s, startsAt: s?.startsAt ?? "09:00", endsAt: s?.endsAt ?? "18:00", lunchStart: s?.lunchStart ?? "", lunchEnd: s?.lunchEnd ?? "" };
            });
            return (
              <Card key={p.id} className={p.active ? "" : "opacity-60"}>
                <div className="flex items-start gap-4">
                  {p.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/fotos/profissional/${p.id}?v=${p.photo.updatedAt.getTime()}`} alt="" className="size-16 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xl font-semibold text-brand-700" aria-hidden="true">
                      {p.name.charAt(0)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-semibold">{p.name}</h2>
                    {p.registry && <p className="text-sm text-ink-soft">{p.registry}</p>}
                    <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs ${status.cls}`}>{status.label}</span>
                  </div>
                  <form action={setProfessionalActive.bind(null, p.id, !p.active)}>
                    <button className="min-h-11 rounded-lg px-3 text-sm text-brand-600 hover:bg-subtle">{p.active ? "Desativar" : "Reativar"}</button>
                  </form>
                </div>
                {p.specialties.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {p.specialties.map((s) => (
                      <li key={s} className="rounded-full bg-subtle px-2.5 py-1 text-xs">{s}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-sm text-ink-soft">
                  {p.schedules.length
                    ? p.schedules
                        .map((s) => `${WEEK[s.weekday]} ${s.startsAt}–${s.endsAt}${s.lunchStart ? ` (almoço ${s.lunchStart}–${s.lunchEnd})` : ""}`)
                        .join(" · ")
                    : "Sem jornada"}
                </p>
                <p className="mt-1 text-xs text-ink-faint">
                  Cadastro facial para o ponto: {p.faceConsentAt ? "termo aceito, captura na próxima entrega" : "termo ainda não aceito"}
                </p>
                {!p.membership && p.active && <InvitePanel professionalId={p.id} pending={p.invites.length > 0} hasPhone={!!p.phone} hasEmail={!!p.email} />}
                <details className="mt-2">
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm text-ink-soft">Editar</summary>
                  <div className="mt-3">
                    <ProfessionalForm professionalId={p.id} units={unitOptions} initial={initial} schedule={schedule} hasPhoto={!!p.photo} />
                  </div>
                </details>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <h2 className="mb-1 text-lg font-semibold">{professionals.length ? "Adicionar profissional" : "Adicionar o primeiro profissional"}</h2>
        <p className="mb-4 text-sm text-ink-soft">Depois de salvar, gere o convite para a pessoa criar o acesso e aceitar o termo do cadastro facial.</p>
        <ProfessionalForm professionalId={null} units={unitOptions} initial={{ unitId: units[0]?.id ?? "" }} schedule={defaultSchedule} hasPhoto={false} />
      </Card>

      {!step4Done && (
        <form action={finishProfessionals} className="flex justify-end">
          <Button type="submit" className="w-full sm:w-auto">
            Concluir etapa de profissionais
          </Button>
        </form>
      )}
    </div>
  );
}
