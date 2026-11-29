import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { findValidInvite } from "@/lib/invites";
import { AcceptForm } from "./accept-form";

export const metadata: Metadata = { title: "Convite" };

export default function ConvitePage(props: PageProps<"/convite/[token]">) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <p className="mb-6 text-center text-lg font-semibold text-brand-600">Sistema Clínica</p>
        <Suspense fallback={<Card><p className="text-sm text-ink-soft">Carregando convite...</p></Card>}>
          <Invite params={props.params} />
        </Suspense>
      </div>
    </main>
  );
}

async function Invite({ params }: { params: PageProps<"/convite/[token]">["params"] }) {
  const { token } = await params;
  const invite = await findValidInvite(token);
  if (!invite) {
    return (
      <Card>
        <h1 className="text-xl font-semibold">Convite inválido ou vencido</h1>
        <p className="mt-2 text-sm text-ink-soft">Peça um novo convite para a clínica. Cada convite vale por 7 dias e só pode ser usado uma vez.</p>
      </Card>
    );
  }
  const email = invite.professional.email;
  const existing = email ? !!(await db.user.findUnique({ where: { email }, select: { id: true } })) : false;
  return (
    <AcceptForm
      token={token}
      clinicName={invite.clinic.name}
      name={invite.professional.name}
      email={email}
      existingAccount={existing}
    />
  );
}
