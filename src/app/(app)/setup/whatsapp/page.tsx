import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { appOrigin } from "@/lib/invites";
import { STANDARD_TEMPLATES, TEMPLATE_STATUS_LABELS } from "@/lib/whatsapp/templates";
import { disconnectWhatsApp, finishWhatsApp } from "./actions";
import { ConnectForm } from "./connect-form";
import { CopyField } from "./copy";
import { TemplateActions } from "./templates-panel";

export const metadata: Metadata = { title: "Setup: WhatsApp" };

const STEPS = [
  <>
    Em <b>business.facebook.com</b>, crie ou use o portfólio empresarial da clínica e faça a verificação da empresa (CNPJ e um documento) na
    Central de segurança.
  </>,
  <>
    Em <b>developers.facebook.com</b>, crie um app do tipo <b>Empresa</b>, ligado a esse portfólio, e adicione o produto <b>WhatsApp</b>.
  </>,
  <>
    Em <b>WhatsApp &gt; Configuração da API</b>, adicione o número da clínica e confirme pelo código de SMS ou ligação. O número não pode estar
    em uso no aplicativo WhatsApp comum ao mesmo tempo (a Meta permite migrar).
  </>,
  <>
    Na mesma tela, copie a <b>Identificação do número de telefone</b> e a <b>Identificação da conta do WhatsApp Business</b>.
  </>,
  <>
    Em <b>Configurações do negócio &gt; Usuários do sistema</b>, crie um usuário administrador, dê acesso ao app e à conta do WhatsApp e gere um
    token <b>sem expiração</b> com as permissões <code className="break-all">whatsapp_business_management</code> e <code className="break-all">whatsapp_business_messaging</code>.
  </>,
  <>
    No app, em <b>Configurações &gt; Básico</b>, copie a <b>Chave secreta do aplicativo</b>.
  </>,
  <>Cole tudo no formulário abaixo e clique em Conectar e testar. Depois, configure o webhook com o endereço e o token que aparecem aqui.</>,
];

export default async function WhatsAppPage(props: PageProps<"/setup/whatsapp">) {
  const me = await requirePermission("setup:manage");
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 7) redirect("/setup");
  const params = await props.searchParams;
  const [acc, templates] = await Promise.all([
    db.whatsAppAccount.findUnique({ where: { clinicId: me.clinic.id } }),
    db.whatsAppTemplate.findMany({ where: { clinicId: me.clinic.id } }),
  ]);
  const connected = acc?.status === "CONNECTED";
  const step7Done = (me.clinic.setupStep ?? 99) > 7;
  const webhookUrl = `${await appOrigin()}/api/whatsapp/webhook`;
  const toSubmit = STANDARD_TEMPLATES.some((t) => {
    const row = templates.find((r) => r.name === t.name);
    return !row || row.status === "NOT_SUBMITTED";
  });

  return (
    <div className="flex flex-col gap-6">
      {params.erro === "conexao" && <Alert>Conecte e teste o número antes de concluir, ou escolha configurar depois.</Alert>}
      {params.ok && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          {params.ok === "depois"
            ? "WhatsApp fica para depois. A agenda funciona sem ele, e você pode voltar a esta etapa quando quiser."
            : "Etapa do WhatsApp concluída."}{" "}
          <Link href="/setup/pagamentos" className="font-medium underline">
            Seguir para pagamentos
          </Link>
        </p>
      )}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">WhatsApp Business (API oficial da Meta)</h2>
            <p className="mt-1 text-sm text-ink-soft">
              É a única forma sem risco de bloqueio do número. Permite agendamento pelo WhatsApp, lembretes com botões e envio de recibos.
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-sm ${connected ? "bg-ok/15 text-ok" : acc?.status === "ERROR" ? "bg-danger/10 text-danger" : "bg-subtle text-ink-soft"}`}
          >
            {connected ? "Conectado" : acc?.status === "ERROR" ? "Com erro" : "Não conectado"}
          </span>
        </div>
        {connected && (
          <dl className="mt-4 grid gap-1 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-ink-soft">Nome verificado</dt>
              <dd>{acc.verifiedName ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Número</dt>
              <dd>{acc.displayPhone ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Qualidade na Meta</dt>
              <dd>{{ GREEN: "Alta", YELLOW: "Média", RED: "Baixa" }[acc.qualityRating ?? ""] ?? "—"}</dd>
            </div>
          </dl>
        )}
        {acc?.status === "ERROR" && acc.lastError && (
          <div className="mt-4">
            <Alert>{acc.lastError}</Alert>
          </div>
        )}
      </Card>

      <Card>
        <details open={!acc}>
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">Ainda não tenho a API do WhatsApp: passo a passo</summary>
          <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-sm">
            {STEPS.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <p className="mt-3 text-sm text-ink-soft">
            Se preferir não fazer sozinho, um provedor parceiro oficial da Meta (BSP) pode criar a conta e entregar esses dados.
          </p>
        </details>
      </Card>

      <Card>
        <h2 className="mb-4 text-lg font-semibold">{acc ? "Dados da conexão" : "Conectar o número"}</h2>
        <ConnectForm initial={{ wabaId: acc?.wabaId ?? "", phoneNumberId: acc?.phoneNumberId ?? "" }} hasSecrets={!!acc} />
      </Card>

      {acc && (
        <Card>
          <h2 className="text-lg font-semibold">Webhook (mensagens recebidas)</h2>
          <p className="mb-4 mt-1 text-sm text-ink-soft">
            No app da Meta, em <b>WhatsApp &gt; Configuração</b>, informe estes dados em Webhook e assine o campo <b>messages</b>.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <CopyField label="URL de retorno" value={webhookUrl} />
            <CopyField label="Token de verificação" value={acc.verifyToken} />
          </div>
        </Card>
      )}

      {connected && (
        <Card>
          <h2 className="text-lg font-semibold">Modelos de mensagem</h2>
          <p className="mb-4 mt-1 text-sm text-ink-soft">
            Fora das 24 h depois da última mensagem do cliente, o WhatsApp só entrega modelos aprovados pela Meta. Estes são os três que o sistema usa.
          </p>
          <ul className="mb-4 divide-y divide-line rounded-lg border border-line">
            {STANDARD_TEMPLATES.map((t) => {
              const row = templates.find((r) => r.name === t.name);
              const status = row?.status ?? "NOT_SUBMITTED";
              return (
                <li key={t.name} className="flex flex-col gap-1 px-4 py-3 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{t.label}</span>
                    <span className={status === "APPROVED" ? "text-ok" : status === "REJECTED" ? "text-danger" : "text-ink-soft"}>
                      {TEMPLATE_STATUS_LABELS[status] ?? status}
                    </span>
                  </div>
                  <p className="text-ink-soft">
                    Exemplo: {t.body.replace(/\{\{(\d)\}\}/g, (_, n: string) => t.example[Number(n) - 1])}
                    {t.buttons ? ` [${t.buttons.join("] [")}]` : ""}
                  </p>
                  {status === "REJECTED" && (
                    <p className="text-danger">
                      Motivo: {row?.rejectedReason ?? "não informado"}. Ajuste o modelo no Gerenciador do WhatsApp, na Meta, e depois clique em
                      Atualizar situação.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <TemplateActions canSubmit={toSubmit} />
        </Card>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        {acc ? (
          <form action={disconnectWhatsApp}>
            <button className="min-h-11 rounded-lg px-3 text-sm text-ink-soft hover:bg-subtle">Desconectar este número</button>
          </form>
        ) : (
          <span />
        )}
        {!step7Done && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <form action={finishWhatsApp.bind(null, true)}>
              <Button type="submit" variant="secondary" className="w-full sm:w-auto">
                Configurar depois
              </Button>
            </form>
            {connected && (
              <form action={finishWhatsApp.bind(null, false)}>
                <Button type="submit" className="w-full sm:w-auto">
                  Concluir etapa do WhatsApp
                </Button>
              </form>
            )}
          </div>
        )}
      </div>
      {step7Done && (
        <p className="text-sm text-ink-soft">
          Etapa já concluída. <Link href="/painel" className="text-brand-600 underline">Voltar ao painel</Link>
        </p>
      )}
    </div>
  );
}
