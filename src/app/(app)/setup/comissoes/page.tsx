import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { formatMoney, moneyInput } from "@/lib/br";
import { commissionFor, describeRule, ruleFor, type Rule } from "@/lib/commission";
import { deleteRule, finishCommissions } from "./actions";
import { RuleForm } from "./rule-form";

export const metadata: Metadata = { title: "Setup: comissões" };

type DbRule = { id: string; serviceId: string | null; mode: Rule["mode"]; percent: unknown; fixedAmount: unknown; deductSupplies: boolean };
const toRule = (r: DbRule): Rule => ({
  mode: r.mode,
  percent: r.percent === null ? null : Number(r.percent),
  fixedAmount: r.fixedAmount === null ? null : Number(r.fixedAmount),
  deductSupplies: r.deductSupplies,
});
const formValues = (r: DbRule | undefined) =>
  r
    ? {
        mode: r.mode,
        percent: r.percent === null ? "" : String(r.percent).replace(".", ","),
        fixedAmount: r.fixedAmount === null ? "" : moneyInput(Number(r.fixedAmount)),
        deductSupplies: r.deductSupplies ? "on" : "",
        serviceId: r.serviceId ?? "",
      }
    : { mode: "PERCENT" };

export default async function ComissoesPage(props: PageProps<"/setup/comissoes">) {
  const me = await requirePermission("setup:manage");
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 6) redirect("/setup");
  const params = await props.searchParams;

  const professionals = await db.professional.findMany({
    where: { clinicId: me.clinic.id, active: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      commissionRules: { orderBy: { createdAt: "asc" }, include: { service: { select: { name: true } } } },
      services: {
        where: { service: { active: true } },
        orderBy: { service: { name: "asc" } },
        select: { price: true, service: { select: { id: true, name: true, price: true, supplyCost: true } } },
      },
    },
  });
  const step6Done = (me.clinic.setupStep ?? 99) > 6;

  return (
    <div className="flex flex-col gap-6">
      {params.erro === "regra" && <Alert>Defina a regra padrão de cada profissional ativo (pode ser “Sem comissão”).</Alert>}
      {params.ok && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Etapa de comissões concluída.{" "}
          <Link href="/setup/whatsapp" className="font-medium underline">
            Seguir para o WhatsApp
          </Link>
        </p>
      )}
      <p className="text-sm text-ink-soft">
        A comissão é calculada sobre o valor efetivamente recebido. Cada profissional tem uma regra padrão e, se precisar, exceções para serviços
        específicos.
      </p>

      {professionals.length === 0 && <p className="text-sm text-ink-soft">Nenhum profissional ativo. Cadastre a equipe na etapa 4.</p>}

      {professionals.map((p) => {
        const def = p.commissionRules.find((r) => r.serviceId === null);
        const exceptions = p.commissionRules.filter((r) => r.serviceId !== null);
        const free = p.services.map((s) => s.service).filter((s) => !exceptions.some((x) => x.serviceId === s.id));
        return (
          <Card key={p.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">{p.name}</h2>
              <p className={`text-sm ${def ? "text-ink-soft" : "text-danger"}`}>
                {def ? `Padrão: ${describeRule(toRule(def), formatMoney)}` : "Regra padrão não definida"}
              </p>
            </div>

            <h3 className="mt-4 mb-2 text-sm font-medium">Regra padrão</h3>
            <RuleForm professionalId={p.id} formId={`padrao-${p.id}`} initial={formValues(def)} submitLabel="Salvar regra padrão" />

            {exceptions.length > 0 && (
              <>
                <h3 className="mt-5 mb-2 text-sm font-medium">Exceções por serviço</h3>
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {exceptions.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
                      <span className="min-w-0">
                        <span className="font-medium">{x.service?.name}</span>: {describeRule(toRule(x), formatMoney)}
                      </span>
                      <form action={deleteRule.bind(null, x.id)}>
                        <button className="min-h-11 rounded-lg px-3 text-ink-soft hover:bg-subtle" aria-label={`Remover exceção de ${x.service?.name}`}>
                          Remover
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {free.length > 0 && (
              <details className="mt-3">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm text-brand-600">Adicionar exceção para um serviço</summary>
                <div className="mt-2">
                  <RuleForm
                    professionalId={p.id}
                    formId={`excecao-${p.id}`}
                    initial={{ mode: "PERCENT" }}
                    services={free}
                    submitLabel="Salvar exceção"
                  />
                </div>
              </details>
            )}

            {p.services.length > 0 && (
              <>
                <h3 className="mt-5 mb-2 text-sm font-medium">Simulação por atendimento</h3>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead className="text-left text-ink-soft">
                      <tr className="border-b border-line">
                        <th className="py-2 pr-3 font-medium">Serviço</th>
                        <th className="px-3 py-2 text-right font-medium">Preço</th>
                        <th className="px-3 py-2 text-right font-medium">Insumos</th>
                        <th className="px-3 py-2 text-right font-medium">Comissão</th>
                        <th className="py-2 pl-3 text-right font-medium">Fica para a clínica</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.services.map(({ price, service }) => {
                        const value = Number(price ?? service.price);
                        const supplies = Number(service.supplyCost);
                        const r = ruleFor(p.commissionRules, service.id);
                        const c = commissionFor(r ? toRule(r) : null, value, supplies);
                        return (
                          <tr key={service.id} className="border-b border-line last:border-0">
                            <td className="py-2 pr-3">{service.name}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{formatMoney(value)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-ink-soft">{supplies ? formatMoney(supplies) : "—"}</td>
                            <td className="px-3 py-2 text-right font-medium tabular-nums">{r ? formatMoney(c) : "—"}</td>
                            <td className="py-2 pl-3 text-right tabular-nums">{r ? formatMoney(value - c - supplies) : "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        );
      })}

      {!step6Done && professionals.length > 0 && (
        <form action={finishCommissions} className="flex justify-end">
          <Button type="submit" className="w-full sm:w-auto">
            Concluir etapa de comissões
          </Button>
        </form>
      )}
    </div>
  );
}
