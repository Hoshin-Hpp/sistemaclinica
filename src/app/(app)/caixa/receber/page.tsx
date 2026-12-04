import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button, Card, Input } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { onlyDigits } from "@/lib/br";
import { cents, depositCents, money } from "@/lib/cash";
import { providerAuth } from "@/lib/payments/settle";
import { METHODS, type Method } from "@/lib/payment-validation";
import type { Prisma } from "@/generated/prisma/client";
import { openSession } from "../actions";
import { QuickClientCashForm, ReceiveForm } from "../forms";

export const metadata: Metadata = { title: "Receber" };

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function ReceberPage(props: PageProps<"/caixa/receber">) {
  const me = await requirePermission("cash:operate");
  const params = await props.searchParams;
  if (!(await openSession(me.clinic.id, me.user.id))) redirect("/caixa");
  const [settings, auth] = await Promise.all([
    db.paymentSettings.findUnique({ where: { clinicId: me.clinic.id }, select: { acceptedMethods: true, maxInstallments: true, depositMode: true, depositValue: true } }),
    providerAuth(me.clinic.id),
  ]);
  const accepted = METHODS.filter((m) => settings?.acceptedMethods.includes(m)) as Method[];
  const appointmentId = typeof params.agendamento === "string" ? params.agendamento : null;
  const kind = params.sinal === "1" && appointmentId ? "DEPOSIT" : "SALE";

  let appointment = null;
  let notice: string | null = null;
  if (appointmentId) {
    const a = await db.appointment.findFirst({
      where: { id: appointmentId, clinicId: me.clinic.id },
      select: {
        id: true,
        price: true,
        status: true,
        startsAt: true,
        clientPackageId: true,
        client: { select: { name: true } },
        service: { select: { name: true } },
        professional: { select: { name: true } },
        payments: { where: { canceledAt: null, refundedAt: null }, select: { id: true, kind: true, total: true } },
      },
    });
    if (!a) notFound();
    const same = a.payments.find((p) => p.kind === kind);
    if (same) redirect(`/caixa/recibo/${same.id}`);
    const deposit = a.payments.filter((p) => p.kind === "DEPOSIT").reduce((s, p) => s + cents(p.total), 0);
    const label = `${a.service.name} com ${a.professional.name}, ${when.format(a.startsAt)}`;
    if (a.clientPackageId) notice = "Este atendimento é uma sessão de pacote, já pago na compra do pacote.";
    else if (kind === "DEPOSIT") {
      const gross = depositCents(settings?.depositMode ?? "NONE", settings?.depositValue == null ? null : Number(settings.depositValue), cents(a.price));
      if (gross <= 0) notice = "A clínica não cobra sinal (ajuste em Setup > Pagamentos).";
      appointment = { id: a.id, gross, clientName: a.client.name, label, amountLabel: "Sinal" };
    } else {
      const gross = cents(a.price) - deposit;
      if (gross <= 0) notice = "O sinal já cobre o valor deste atendimento.";
      appointment = { id: a.id, gross, clientName: a.client.name, label, amountLabel: deposit ? `Saldo a receber (sinal de ${money(deposit)} já pago)` : "Valor do atendimento" };
    }
  }

  const packageId = !appointment && typeof params.pacote === "string" ? params.pacote : null;
  const pkgRow = packageId
    ? await db.package.findFirst({ where: { id: packageId, clinicId: me.clinic.id, active: true }, select: { id: true, name: true, price: true, validityDays: true, items: { select: { sessions: true, service: { select: { name: true } } } } } })
    : null;
  const pkg = pkgRow
    ? { id: pkgRow.id, name: pkgRow.name, gross: cents(pkgRow.price), detail: `${pkgRow.items.map((i) => `${i.sessions}x ${i.service.name}`).join(", ")} · validade de ${pkgRow.validityDays} dias` }
    : null;

  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const chosen = typeof params.cliente === "string" ? params.cliente : null;
  let clients: { id: string; name: string }[] = [];
  if (!appointment) {
    const or: Prisma.ClientWhereInput[] = [{ name: { contains: q, mode: "insensitive" } }];
    const digits = onlyDigits(q);
    if (digits.length >= 3) or.push({ cpf: { contains: digits } }, { phone: { contains: digits } });
    clients = chosen
      ? await db.client.findMany({ where: { id: chosen, clinicId: me.clinic.id }, select: { id: true, name: true } })
      : await db.client.findMany({ where: { clinicId: me.clinic.id, active: true, ...(q ? { OR: or } : {}) }, orderBy: q ? { name: "asc" } : { updatedAt: "desc" }, take: 30, select: { id: true, name: true } });
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/caixa" className="text-sm text-brand-700 hover:underline">
          ← Caixa
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{kind === "DEPOSIT" ? "Receber sinal" : appointment ? "Receber atendimento" : pkg ? "Vender pacote" : "Receber avulso"}</h1>
      </div>
      {notice ? (
        <Card>
          <p className="text-sm">{notice}</p>
        </Card>
      ) : accepted.length === 0 ? (
        <Card>
          <p className="text-sm">
            Nenhuma forma de pagamento está ativa.{" "}
            <Link href="/setup/pagamentos" className="font-medium text-brand-700 underline">
              Ajustar em Setup &gt; Pagamentos
            </Link>
          </p>
        </Card>
      ) : (
        <>
          {!appointment && (
            <Card>
              <form className="flex flex-col gap-2 sm:flex-row sm:items-end" role="search">
                {pkg && <input type="hidden" name="pacote" value={pkg.id} />}
                <div className="flex-1">
                  <label htmlFor="q" className="text-sm font-medium">
                    Buscar cliente
                  </label>
                  <Input name="q" defaultValue={q} placeholder="Nome, CPF ou telefone" className="mt-1.5" />
                </div>
                <Button type="submit" variant="secondary">
                  Buscar
                </Button>
              </form>
              <p className="mt-2 text-xs text-ink-soft">{chosen ? "Cliente escolhido." : q ? `${clients.length} encontrado(s).` : "Mostrando os cadastros mais recentes."}</p>
              <details className="mt-3 rounded-lg border border-line px-3 py-2">
                <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">Cliente novo</summary>
                <div className="mt-2">
                  <QuickClientCashForm pacote={pkg?.id ?? ""} />
                </div>
              </details>
            </Card>
          )}
          <Card>
            <ReceiveForm appointment={appointment} kind={kind} pkg={pkg} pixCharge={!!auth} clients={clients} accepted={accepted} maxInstallments={settings?.maxInstallments ?? 1} />
          </Card>
        </>
      )}
    </div>
  );
}
