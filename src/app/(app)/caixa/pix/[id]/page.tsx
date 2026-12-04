import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { cents, money } from "@/lib/cash";
import { syncPixCharge } from "@/lib/payments/settle";
import { waLink } from "@/lib/whatsapp/notify";
import { cancelCharge } from "../../actions";
import { CopyButton, PixPoller } from "./poller";

export const metadata: Metadata = { title: "Cobrança Pix" };

const stamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const STATUS: Record<string, string> = { EXPIRED: "Esta cobrança venceu sem pagamento.", CANCELED: "Esta cobrança foi cancelada." };

export default async function PixPage(props: PageProps<"/caixa/pix/[id]">) {
  const me = await requirePermission("cash:operate");
  const { id } = await props.params;
  const found = await db.pixCharge.findFirst({ where: { id, clinicId: me.clinic.id }, select: { id: true } });
  if (!found) notFound();
  await syncPixCharge(found.id).catch(() => null);
  const c = await db.pixCharge.findUniqueOrThrow({
    where: { id: found.id },
    include: { client: { select: { name: true, phone: true } } },
  });
  if (c.status === "PAID" && c.paymentId) redirect(`/caixa/recibo/${c.paymentId}`);
  const amount = money(cents(c.amount));
  const share = c.client.phone
    ? waLink(c.client.phone, `Olá, ${c.client.name.split(" ")[0]}! Segue o Pix de ${amount} (${c.description}) da ${me.clinic.name}. Copie o código abaixo e cole no app do seu banco, em Pix copia e cola:\n\n${c.copyPaste}`)
    : null;
  const back = c.appointmentId ? `/agenda/${c.appointmentId}` : "/caixa";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={back} className="text-sm text-brand-700 hover:underline">
          ← {c.appointmentId ? "Agendamento" : "Caixa"}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{c.purpose === "DEPOSIT" ? "Pix do sinal" : "Cobrança Pix"}</h1>
        <p className="text-sm text-ink-soft break-words">
          {c.client.name} · {c.description}
        </p>
      </div>
      <Card className="flex flex-col items-center gap-4 text-center">
        <p className="text-3xl font-semibold" data-testid="pix-valor">
          {amount}
        </p>
        {c.status === "PENDING" ? (
          <>
            {c.qrImage && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`data:image/png;base64,${c.qrImage}`} alt="QR Code do Pix" width={240} height={240} className="h-60 w-60 rounded-lg border border-line bg-white p-2" />
            )}
            <p className="w-full max-w-md rounded-lg bg-subtle px-3 py-2 text-left font-mono text-xs break-all" data-testid="copia-e-cola">
              {c.copyPaste}
            </p>
            <div className="flex w-full max-w-md flex-col gap-2 sm:flex-row sm:justify-center">
              <CopyButton text={c.copyPaste} />
              {share && (
                <a
                  href={share}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-4 text-sm font-medium hover:bg-subtle"
                >
                  Mandar pelo WhatsApp
                </a>
              )}
            </div>
            <p className="text-xs text-ink-soft">Vale até {stamp.format(c.expiresAt)}.</p>
            <PixPoller id={c.id} />
          </>
        ) : (
          <p role="status" className="text-sm">
            {STATUS[c.status] ?? c.status}
          </p>
        )}
      </Card>
      {c.status === "PENDING" && (
        <form action={cancelCharge} className="flex justify-center">
          <input type="hidden" name="id" value={c.id} />
          <Button type="submit" variant="ghost" className="text-danger">
            Cancelar cobrança
          </Button>
        </form>
      )}
    </div>
  );
}
