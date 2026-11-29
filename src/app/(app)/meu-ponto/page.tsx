import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { FACE_MODEL } from "@/lib/face/match";
import { dayRange, formatHours, formatTime, KIND_LABELS, localDate, nextKind, workedMinutes } from "@/lib/time-clock";
import { ownProfessional } from "@/lib/time-clock-server";
import { deleteFace } from "../ponto/actions";
import { Enroll } from "../ponto/enroll";
import { SelfPunch } from "./self-punch";

export const metadata: Metadata = { title: "Meu ponto" };

export default async function MeuPontoPage() {
  const me = await requirePermission("timeclock:own");
  const pro = await ownProfessional(me.clinic.id, me.user.id);
  if (!pro)
    return (
      <Card>
        <h1 className="text-xl font-semibold">Meu ponto</h1>
        <p className="mt-2 text-sm text-ink-soft">Seu acesso ainda não está ligado a um cadastro de profissional. Fale com a gerência.</p>
      </Card>
    );

  const now = new Date();
  const today = localDate(now);
  const { start, end } = dayRange(today);
  const [template, entries, schedule] = await Promise.all([
    db.faceTemplate.findUnique({ where: { professionalId: pro.id }, select: { model: true } }),
    db.timeEntry.findMany({ where: { professionalId: pro.id, at: { gte: start, lt: end } }, orderBy: { at: "asc" } }),
    db.workSchedule.findFirst({ where: { professionalId: pro.id, weekday: new Date(`${today}T12:00:00Z`).getUTCDay() } }),
  ]);
  const enrolled = template?.model === FACE_MODEL;
  const next = nextKind(
    entries.map((e) => e.kind),
    !!schedule?.lunchStart,
  );

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <h1 className="text-2xl font-semibold">Meu ponto</h1>

      {!enrolled ? (
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Cadastro facial</h2>
          <p className="mb-4 text-sm text-ink-soft">Para bater o ponto pelo celular ou na recepção, cadastre seu rosto uma vez.</p>
          <Enroll professionalId={null} name={pro.name} needsConsent={!pro.faceConsentAt} inPerson={false} />
        </Card>
      ) : (
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Registrar ponto</h2>
          <p className="mb-4 text-sm text-ink-soft">
            {schedule ? `Jornada de hoje: ${schedule.startsAt} às ${schedule.endsAt}${schedule.lunchStart ? `, almoço ${schedule.lunchStart} às ${schedule.lunchEnd}` : ""}.` : "Hoje não está na sua jornada."}
          </p>
          <SelfPunch nextLabel={KIND_LABELS[next]} />
        </Card>
      )}

      <Card>
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Hoje</h2>
          <span className="text-sm text-ink-soft">{formatHours(workedMinutes(entries, now))} trabalhadas</span>
        </div>
        {entries.length ? (
          <ul className="mt-3 divide-y divide-line">
            {entries.map((e) => (
              <li key={e.id} className="flex justify-between py-2 text-sm">
                <span>{KIND_LABELS[e.kind]}</span>
                <span className="tabular-nums">{formatTime(e.at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">Nenhuma marcação hoje.</p>
        )}
      </Card>

      {enrolled && (
        <details className="text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center text-ink-soft">Privacidade do cadastro facial</summary>
          <p className="mt-2 text-ink-soft">
            Guardamos só uma assinatura numérica do seu rosto, não a foto. Você pode excluir o cadastro e revogar o consentimento quando quiser; depois
            disso, o ponto passa a ser lançado pela gerência.
          </p>
          <form action={deleteFace.bind(null, null)} className="mt-3">
            <button className="min-h-11 rounded-lg border border-line px-4 text-danger hover:bg-subtle">Excluir meu cadastro facial</button>
          </form>
        </details>
      )}
    </div>
  );
}
