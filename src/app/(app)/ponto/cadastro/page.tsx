import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { FACE_MODEL } from "@/lib/face/match";
import { deleteFace } from "../actions";
import { Enroll } from "../enroll";

export const metadata: Metadata = { title: "Cadastro facial" };

const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

export default async function CadastroFacialPage(props: PageProps<"/ponto/cadastro">) {
  const me = await requirePermission("timeclock:manage");
  const params = await props.searchParams;
  const professionals = await db.professional.findMany({
    where: { clinicId: me.clinic.id, active: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, faceConsentAt: true, face: { select: { updatedAt: true, model: true } } },
  });
  const selected = professionals.find((p) => p.id === params.profissional);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/ponto" className="text-sm text-brand-600 hover:underline">
          ← Ponto
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Cadastro facial</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Faça o cadastro com a pessoa presente, aqui no aparelho da recepção. Quem tem acesso ao sistema também pode se cadastrar pelo celular, em
          Meu ponto.
        </p>
      </div>

      {selected && (
        <Card>
          <h2 className="mb-4 text-lg font-semibold">{selected.face ? `Refazer o cadastro de ${selected.name}` : `Cadastrar ${selected.name}`}</h2>
          <Enroll key={selected.id} professionalId={selected.id} name={selected.name} needsConsent={!selected.faceConsentAt} inPerson />
        </Card>
      )}

      {professionals.length === 0 ? (
        <p className="text-sm text-ink-soft">Nenhum profissional ativo. Cadastre a equipe no setup, etapa 4.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {professionals.map((p) => {
            const enrolled = p.face?.model === FACE_MODEL;
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{p.name}</p>
                  <p className="text-sm text-ink-soft">
                    {enrolled ? `Cadastrado em ${dateFmt.format(p.face!.updatedAt)}` : p.face ? "Cadastro antigo: precisa refazer" : "Sem cadastro facial"}
                    {p.faceConsentAt ? "" : " · termo ainda não aceito"}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Link
                    href={`/ponto/cadastro?profissional=${p.id}`}
                    className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-brand-600 hover:bg-subtle"
                  >
                    {enrolled ? "Refazer" : "Cadastrar"}
                  </Link>
                  {p.face && (
                    <form action={deleteFace.bind(null, p.id)}>
                      <button className="min-h-11 rounded-lg px-3 text-sm text-ink-soft hover:bg-subtle">Excluir</button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
