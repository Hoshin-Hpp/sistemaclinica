import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Card, Input } from "@/components/ui";
import { requirePermission } from "@/lib/dal";
import { formatCpf } from "@/lib/br";
import { cents, change, money } from "@/lib/cash";
import { loadReceipt } from "@/lib/cash-server";
import { METHOD_LABELS, type Method } from "@/lib/payment-validation";
import { renderTemplate } from "@/lib/whatsapp/templates";
import { waLink } from "@/lib/whatsapp/notify";
import { cancelPayment, sendReceipt } from "../../actions";

export const metadata: Metadata = { title: "Recibo" };

const stamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const day = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });
const ERRORS: Record<string, string> = {
  fechado: "Este recibo é de um caixa já fechado e não pode mais ser cancelado.",
  motivo: "Informe o motivo do cancelamento.",
  online: "Este pagamento foi feito direto pelo provedor, fora do caixa. Para devolver, use a devolução do sinal no agendamento.",
};

export default async function ReciboPage(props: PageProps<"/caixa/recibo/[id]">) {
  const me = await requirePermission("cash:operate");
  const [{ id }, params] = await Promise.all([props.params, props.searchParams]);
  const r = await loadReceipt(me.clinic.id, id);
  if (!r) notFound();
  const { payment: p, data, canceledBy } = r;
  const parts = data.parts.map((x) => ({ ...x, amount: cents(x.amount), received: x.received === null ? null : cents(x.received) }));
  const troco = change(parts.map((x) => ({ method: x.method as Method, amount: x.amount, received: x.received })));
  const aviso = typeof params.aviso === "string" ? params.aviso : null;
  const erro = typeof params.erro === "string" ? ERRORS[params.erro] : null;
  const message = renderTemplate("recibo_atendimento", [p.client.name.split(" ")[0], money(cents(p.total)), p.description, day.format(p.createdAt)]);
  const manual = p.client.phone ? waLink(p.client.phone, message) : null;
  const number = String(p.number).padStart(6, "0");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/caixa" className="text-sm text-brand-700 hover:underline">
          ← Caixa
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">
          Recibo nº {number}
          {p.kind === "DEPOSIT" ? " (sinal)" : ""}
        </h1>
        <p className="text-sm text-ink-soft">
          {stamp.format(p.createdAt)}
          {data.receivedBy ? ` · recebido por ${data.receivedBy}` : ""}
        </p>
      </div>

      {params.novo && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Recebimento registrado.{troco > 0 ? ` Troco: ${money(troco)}.` : ""}
        </p>
      )}
      {params.cancelado && (
        <p role="status" className="rounded-lg border border-line bg-subtle px-4 py-3 text-sm">
          Recibo cancelado. O valor saiu dos totais do caixa.
        </p>
      )}
      {erro && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {erro}
        </p>
      )}
      {aviso && (
        <p role="status" className={`rounded-lg border px-4 py-3 text-sm ${aviso === "enviado" ? "border-ok/30 bg-ok/10 text-ok" : "border-line bg-subtle"}`}>
          {aviso === "enviado" ? (
            "Recibo enviado ao cliente pelo WhatsApp."
          ) : (
            <>
              Não enviado pelo sistema: {aviso}{" "}
              {manual && (
                <a href={manual} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">
                  Enviar pelo WhatsApp do aparelho
                </a>
              )}
            </>
          )}
        </p>
      )}

      <Card>
        {p.refundedAt && (
          <p className="mb-4 rounded-lg border border-line bg-subtle px-3 py-2 text-sm">
            Sinal devolvido em {stamp.format(p.refundedAt)}
            {p.refundNote ? ` (${p.refundNote})` : ""}.
          </p>
        )}
        {p.canceledAt && (
          <p className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            Cancelado em {stamp.format(p.canceledAt)}
            {canceledBy ? ` por ${canceledBy}` : ""}. Motivo: {p.cancelReason}
          </p>
        )}
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-ink-soft">Cliente</dt>
            <dd className="break-words">
              <Link href={`/clientes/${p.client.id}`} className="text-brand-700 hover:underline">
                {p.client.name}
              </Link>
              {p.client.cpf ? ` · CPF ${formatCpf(p.client.cpf)}` : ""}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-ink-soft">Referente a</dt>
            <dd className="break-words">
              {p.appointmentId ? (
                <Link href={`/agenda/${p.appointmentId}`} className="text-brand-700 hover:underline">
                  {p.description}
                </Link>
              ) : (
                p.description
              )}
            </dd>
          </div>
        </dl>
        <dl className="mt-4 flex flex-col gap-1 border-t border-line pt-4 text-sm">
          {cents(p.discount) > 0 && (
            <>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-soft">Valor</dt>
                <dd>{money(cents(p.gross))}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-soft">Desconto</dt>
                <dd>− {money(cents(p.discount))}</dd>
              </div>
            </>
          )}
          <div className="flex justify-between gap-4 text-lg font-semibold">
            <dt>Total</dt>
            <dd data-testid="recibo-total">{money(cents(p.total))}</dd>
          </div>
          {parts.map((x, i) => (
            <div key={i} className="flex justify-between gap-4 text-ink-soft">
              <dt>
                {METHOD_LABELS[x.method as Method] ?? x.method}
                {x.installments > 1 ? ` em ${x.installments}x` : ""}
                {x.received !== null && x.received > x.amount ? ` (entregue ${money(x.received)}, troco ${money(x.received - x.amount)})` : ""}
                {p.parts[i]?.reference ? ` · ${p.parts[i].reference}` : ""}
              </dt>
              <dd>{money(x.amount)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <a
            href={`/caixa/recibo/${p.id}/pdf`}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
          >
            Baixar PDF
          </a>
          {!p.canceledAt && p.client.phone && (
            <form action={sendReceipt}>
              <input type="hidden" name="id" value={p.id} />
              <Button type="submit" variant="secondary" className="w-full">
                {p.sentAt ? "Reenviar pelo WhatsApp" : "Enviar pelo WhatsApp"}
              </Button>
            </form>
          )}
        </div>
        {p.sentAt && <p className="mt-2 text-xs text-ink-soft">Enviado pelo WhatsApp em {stamp.format(p.sentAt)}.</p>}
      </Card>

      {!p.canceledAt && p.cashSession && !p.cashSession.closedAt && (
        <Card>
          <h2 className="text-lg font-semibold">Cancelar recibo</h2>
          <p className="mt-1 text-sm text-ink-soft">Use se o recebimento foi lançado errado. O recibo continua registrado, marcado como cancelado.</p>
          <form action={cancelPayment} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input type="hidden" name="id" value={p.id} />
            <label htmlFor="reason" className="sr-only">
              Motivo do cancelamento
            </label>
            <Input name="reason" placeholder="Motivo do cancelamento" maxLength={200} className="sm:flex-1" />
            <Button type="submit" variant="ghost" className="text-danger">
              Cancelar recibo
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
