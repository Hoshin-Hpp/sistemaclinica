import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { requireMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { SETUP_STEPS } from "@/lib/setup-steps";

export const metadata: Metadata = { title: "Painel" };

export default async function PainelPage(props: PageProps<"/painel">) {
  const member = await requireMember();
  const params = await props.searchParams;
  const firstName = member.user.name.split(" ")[0];
  const currentStep = member.clinic.setupCompletedAt ? null : (member.clinic.setupStep ?? 1);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Olá, {firstName}</h1>
        <p className="mt-1 text-sm text-ink-soft">{member.clinic.name}</p>
      </div>

      {params["sem-permissao"] && (
        <p role="status" className="rounded-lg border border-line bg-subtle px-4 py-3 text-sm">
          Seu perfil não tem acesso a essa tela.
        </p>
      )}

      {currentStep !== null && can(member.role, "setup:manage") && (
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">Setup da clínica</h2>
            <span className="text-sm text-ink-soft">
              {currentStep - 1} de {SETUP_STEPS.length} etapas
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            A agenda é liberada quando o mínimo estiver pronto: dados da clínica, 1 sala, 1 profissional e 1 serviço.
          </p>
          <ol className="mt-5 grid gap-2 sm:grid-cols-2">
            {SETUP_STEPS.map((step) => {
              const done = step.n < currentStep;
              const active = step.n === currentStep;
              return (
                <li
                  key={step.n}
                  className={`flex items-start gap-3 rounded-lg border p-3 ${active ? "border-brand-600 bg-brand-50 dark:bg-brand-700/20" : "border-line"}`}
                >
                  <span
                    className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done ? "bg-ok text-white" : active ? "bg-brand-600 text-white" : "bg-subtle text-ink-soft"}`}
                    aria-hidden="true"
                  >
                    {done ? "✓" : step.n}
                  </span>
                  <span>
                    <span className="block text-sm font-medium">{step.title}</span>
                    <span className="block text-xs text-ink-soft">{step.detail}</span>
                  </span>
                </li>
              );
            })}
          </ol>
          <Link
            href="/setup"
            className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 sm:w-auto"
          >
            {currentStep === 1 ? "Começar o setup" : "Continuar o setup"}
          </Link>
        </Card>
      )}
    </div>
  );
}
