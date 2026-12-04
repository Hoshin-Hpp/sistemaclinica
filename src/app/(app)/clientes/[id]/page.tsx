import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { formatCep, formatCpf, formatPhone } from "@/lib/br";
import { STATUS_LABELS, type Status } from "@/lib/agenda/status";

export const metadata: Metadata = { title: "Cliente" };

const day = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });
const MATCH: Record<string, string> = { CPF: "ligada pelo CPF", NAME: "ligada pelo nome do arquivo", MANUAL: "ligada manualmente" };

export default async function ClientePage(props: PageProps<"/clientes/[id]">) {
  const me = await requirePermission("clients:basic");
  const sensitive = can(me.role, "clients:sensitive");
  const [{ id }, params] = await Promise.all([props.params, props.searchParams]);
  const client = await db.client.findFirst({
    where: { id, clinicId: me.clinic.id },
    include: sensitive
      ? { documents: { orderBy: { createdAt: "desc" }, select: { id: true, fileName: true, text: true, matchedBy: true, createdAt: true } } }
      : undefined,
  });
  if (!client) notFound();
  const appointments = await db.appointment.findMany({
    where: { clientId: client.id, clinicId: me.clinic.id },
    orderBy: { startsAt: "desc" },
    take: 30,
    select: { id: true, startsAt: true, status: true, service: { select: { name: true } }, professional: { select: { name: true } }, attendance: { select: { procedure: true } } },
  });
  const address = [
    [client.street, client.number].filter(Boolean).join(", "),
    client.district,
    [client.city, client.state].filter(Boolean).join("/"),
    client.zipCode && formatCep(client.zipCode),
  ]
    .filter(Boolean)
    .join(" · ");
  const rows: [string, string | null][] = [
    ["Telefone", client.phone && formatPhone(client.phone)],
    ["E-mail", client.email],
    ["CPF", client.cpf && formatCpf(client.cpf)],
    ["Nascimento", client.birthDate && day.format(client.birthDate)],
    ["Endereço", address || null],
    ["Como conheceu", client.source],
  ];
  const documents = "documents" in client ? (client.documents as { id: string; fileName: string; text: string; matchedBy: string | null; createdAt: Date }[]) : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/clientes" className="text-sm text-brand-700 hover:underline">
          ← Clientes
        </Link>
        <h1 className="mt-1 text-2xl font-semibold break-words">{client.name}</h1>
      </div>
      {params.ficha === "ligada" && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Ficha ligada a {client.name}.{" "}
          <Link href="/setup/migracao" className="font-medium underline">
            Voltar à migração
          </Link>
        </p>
      )}
      <Card>
        <h2 className="text-lg font-semibold">Cadastro</h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-ink-soft">{label}</dt>
              <dd className="break-words">{value || "—"}</dd>
            </div>
          ))}
        </dl>
        {client.notes && (
          <div className="mt-3 text-sm">
            <p className="text-ink-soft">Observações</p>
            <p className="whitespace-pre-line break-words">{client.notes}</p>
          </div>
        )}
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">Atendimentos</h2>
        {appointments.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Nenhum agendamento ainda.</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-line text-sm">
            {appointments.map((ap) => (
              <li key={ap.id} className="py-2">
                <Link href={`/agenda/${ap.id}`} className="font-medium text-brand-700 hover:underline">
                  {when.format(ap.startsAt)} · {ap.service.name}
                </Link>
                <span className="text-ink-soft">
                  {" "}
                  com {ap.professional.name} · {STATUS_LABELS[ap.status as Status]}
                </span>
                {sensitive && ap.attendance && <p className="mt-0.5 truncate text-ink-soft">{ap.attendance.procedure}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {sensitive && (
        <Card>
          <h2 className="text-lg font-semibold">Fichas</h2>
          {documents.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">Nenhuma ficha anexada.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-4">
              {documents.map((d) => (
                <li key={d.id} className="rounded-lg border border-line">
                  <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-medium break-all">{d.fileName}</p>
                      <p className="text-xs text-ink-soft">
                        Enviada em {when.format(d.createdAt)}
                        {d.matchedBy ? `, ${MATCH[d.matchedBy] ?? ""}` : ""}
                      </p>
                    </div>
                    <a href={`/clientes/documentos/${d.id}`} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-line px-4 text-sm font-medium hover:bg-subtle">
                      Baixar original
                    </a>
                  </div>
                  <details className="px-4 py-3 text-sm">
                    <summary className="min-h-11 cursor-pointer content-center">Ver texto da ficha</summary>
                    <p className="mt-2 max-h-96 overflow-y-auto whitespace-pre-line break-words text-ink-soft">{d.text || "Sem texto."}</p>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
