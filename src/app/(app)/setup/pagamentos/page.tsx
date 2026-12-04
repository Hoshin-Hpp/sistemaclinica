import type { Metadata } from "next";
import { appOrigin } from "@/lib/invites";
import Link from "next/link";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { Alert, Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { formatMoney, moneyInput } from "@/lib/br";
import { depositFor, METHOD_LABELS, PROVIDER_LABELS, type Method, type Provider } from "@/lib/payment-validation";
import { brCode, pixText, PIX_KEY_LABELS, type PixKeyType } from "@/lib/pix";
import { CopyField } from "../whatsapp/copy";
import { finishPayments } from "./actions";
import { PaymentForm } from "./payment-form";

export const metadata: Metadata = { title: "Setup: pagamentos" };

export default async function PagamentosPage(props: PageProps<"/setup/pagamentos">) {
  const me = await requirePermission("setup:manage");
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 8) redirect("/setup");
  const params = await props.searchParams;
  const [settings, clinic, unit, service] = await Promise.all([
    db.paymentSettings.findUnique({ where: { clinicId: me.clinic.id } }),
    db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { name: true, legalName: true, cnpj: true } }),
    db.unit.findFirst({ where: { clinicId: me.clinic.id, active: true }, orderBy: { createdAt: "asc" }, select: { city: true } }),
    db.service.findFirst({ where: { clinicId: me.clinic.id, active: true }, orderBy: { createdAt: "asc" }, select: { name: true, price: true } }),
  ]);
  const step8Done = (me.clinic.setupStep ?? 99) > 8;

  const initial: Record<string, string> = settings
    ? {
        provider: settings.provider,
        environment: settings.environment,
        pixKeyType: settings.pixKeyType ?? "",
        pixKey: settings.pixKey ?? "",
        pixMerchantName: settings.pixMerchantName ?? "",
        pixMerchantCity: settings.pixMerchantCity ?? "",
        maxInstallments: String(settings.maxInstallments),
        depositMode: settings.depositMode,
        depositValue: settings.depositValue === null ? "" : settings.depositMode === "PERCENT" ? String(Number(settings.depositValue)).replace(".", ",") : moneyInput(settings.depositValue),
        depositRefundHours: String(settings.depositRefundHours),
        holdMinutes: String(settings.holdMinutes),
        ...Object.fromEntries(settings.acceptedMethods.map((m) => [`method-${m}`, "on"])),
      }
    : {
        // Sugestões: CNPJ da clínica como chave, nome e cidade dos dados do setup.
        provider: "NONE",
        "method-CASH": "on",
        "method-PIX": "on",
        "method-DEBIT": "on",
        "method-CREDIT": "on",
        maxInstallments: "3",
        ...(clinic.cnpj ? { pixKeyType: "CNPJ", pixKey: clinic.cnpj } : {}),
        pixMerchantName: pixText(clinic.legalName || clinic.name, 25),
        pixMerchantCity: pixText(unit?.city ?? "", 15),
      };

  const pix =
    settings?.pixKey && settings.pixMerchantName && settings.pixMerchantCity
      ? brCode({ key: settings.pixKey, name: settings.pixMerchantName, city: settings.pixMerchantCity, amount: 1, txid: "TESTESETUP" })
      : null;
  const qr = pix ? await QRCode.toString(pix, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : null;
  const deposit = settings && service ? depositFor(settings.depositMode, settings.depositValue === null ? null : Number(settings.depositValue), Number(service.price)) : 0;

  return (
    <div className="flex flex-col gap-6">
      {params.erro === "config" && !settings?.acceptedMethods.length && <Alert>Salve a configuração de pagamentos (com pelo menos uma forma aceita) para continuar.</Alert>}
      {params.ok && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Etapa de pagamentos concluída.{" "}
          <Link href="/setup/migracao" className="font-medium underline">
            Seguir para a migração de dados
          </Link>
        </p>
      )}

      {settings && (
        <Card>
          <h2 className="text-lg font-semibold">Resumo</h2>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-ink-soft">Formas aceitas</dt>
              <dd>
                {settings.acceptedMethods.map((m) => METHOD_LABELS[m as Method]).join(", ")}
                {settings.acceptedMethods.includes("CREDIT") && settings.maxInstallments > 1 ? ` (crédito em até ${settings.maxInstallments}x)` : ""}
              </dd>
            </div>
            <div>
              <dt className="text-ink-soft">Pix</dt>
              <dd>{settings.pixKey ? `${PIX_KEY_LABELS[settings.pixKeyType as PixKeyType]}: ${settings.pixKey}` : "Sem chave"}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Provedor</dt>
              <dd className={settings.providerStatus === "ERROR" ? "text-danger" : ""}>
                {PROVIDER_LABELS[settings.provider as Provider]}
                {settings.provider !== "NONE" &&
                  (settings.providerStatus === "CONNECTED"
                    ? ` · conectado (${settings.providerAccount}${settings.environment === "SANDBOX" ? ", ambiente de testes" : ""})`
                    : ` · ${settings.providerError ?? "não testado"}`)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-soft">Sinal</dt>
              <dd>
                {settings.depositMode === "NONE"
                  ? "Não cobra"
                  : `${settings.depositMode === "PERCENT" ? `${Number(settings.depositValue)}% do serviço` : formatMoney(settings.depositValue!)}; retido se cancelar com menos de ${settings.depositRefundHours} h`}
                {service && deposit > 0 ? ` (ex.: ${service.name}, ${formatMoney(deposit)})` : ""}
              </dd>
            </div>
          </dl>
          {settings.provider !== "NONE" && settings.providerStatus === "CONNECTED" && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-2 text-sm text-ink-soft">
                Para a baixa automática do Pix chegar na hora, cadastre este endereço de aviso (webhook) no {settings.provider === "ASAAS" ? "Asaas, em Integrações > Webhooks, evento de cobranças" : "Mercado Pago, em Suas integrações > Webhooks, evento Pagamentos"}. Sem ele, a baixa acontece quando a tela da cobrança consulta o provedor.
              </p>
              <CopyField label="Endereço de aviso" value={`${await appOrigin()}/api/pagamentos/webhook/${settings.provider === "ASAAS" ? "asaas" : "mercadopago"}`} />
            </div>
          )}
        </Card>
      )}

      <Card>
        <PaymentForm initial={initial} hasKey={!!settings?.apiKeyEnc} />
      </Card>

      {pix && qr && (
        <Card>
          <h2 className="text-lg font-semibold">Pix de teste</h2>
          <p className="mb-4 mt-1 text-sm text-ink-soft">
            Pague R$ 1,00 com o app do banco para conferir que o dinheiro cai na conta certa e que o nome aparece corretamente.
          </p>
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            {/* SVG gerado no servidor pela biblioteca qrcode a partir do código Pix (sem conteúdo de terceiros). */}
            <div className="w-48 shrink-0 rounded-lg border border-line bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} aria-label="QR Code do Pix de teste" role="img" />
            <div className="w-full min-w-0">
              <CopyField label="Pix copia e cola" value={pix} />
            </div>
          </div>
        </Card>
      )}

      {!step8Done && (
        <form action={finishPayments} className="flex justify-end">
          <Button type="submit" className="w-full sm:w-auto">
            Concluir etapa de pagamentos
          </Button>
        </form>
      )}
    </div>
  );
}
