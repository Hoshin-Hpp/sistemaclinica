import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { formatCep, formatCpf, formatMoney, formatPhone } from "@/lib/br";
import { packageBalance } from "@/lib/cash";
import { STATUS_LABELS, type Status } from "@/lib/agenda/status";
import { agendaAccess } from "@/lib/agenda/server";
import { storageReady } from "@/lib/storage";
import { PHOTO_KIND_LABELS, type PhotoKind } from "@/lib/photo-validation";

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
  // Fotos de antes e depois: só perfis com dados sensíveis; o profissional vê as dos próprios atendimentos.
  const access = sensitive ? await agendaAccess(me) : null;
  const photos =
    access && storageReady()
      ? await db.attendancePhoto.findMany({
          where: { clinicId: me.clinic.id, clientId: client.id, deletedAt: null, ...(access.scope === "own" ? { appointment: { professionalId: access.professionalId ?? "none" } } : {}) },
          orderBy: [{ appointment: { startsAt: "desc" } }, { kind: "desc" }, { createdAt: "asc" }],
          take: 200,
          select: { id: true, kind: true, caption: true, appointment: { select: { id: true, startsAt: true, service: { select: { name: true } } } } },
        })
      : [];
  const photoGroups = [...Map.groupBy(photos, (p) => p.appointment.id).values()];
  const cashier = can(me.role, "cash:operate");
  const [clientPackages, forSale] = await Promise.all([
    db.clientPackage.findMany({
      where: { clinicId: me.clinic.id, clientId: client.id },
      orderBy: { purchasedAt: "desc" },
      select: {
        id: true,
        name: true,
        purchasedAt: true,
        expiresAt: true,
        canceledAt: true,
        paymentId: true,
        items: { select: { serviceId: true, sessions: true, service: { select: { name: true } } } },
        appointments: { select: { serviceId: true, status: true } },
      },
    }),
    cashier ? db.package.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, price: true } }) : [],
  ]);
  const now = new Date();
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
      <Card>
        <h2 className="text-lg font-semibold">Pacotes</h2>
        {clientPackages.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Nenhum pacote comprado.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3 text-sm">
            {clientPackages.map((cp) => {
              const balance = packageBalance(cp.items, cp.appointments);
              const expired = cp.expiresAt < now;
              return (
                <li key={cp.id} className="rounded-lg border border-line px-4 py-3">
                  <div className="flex flex-col gap-1 sm:flex-row sm:justify-between">
                    <p className="font-medium">{cp.name}</p>
                    <p className={expired || cp.canceledAt ? "text-danger" : "text-ink-soft"}>
                      {cp.canceledAt ? "Cancelado" : expired ? `Venceu em ${when.format(cp.expiresAt)}` : `Vale até ${when.format(cp.expiresAt)}`} · comprado em {when.format(cp.purchasedAt)}
                      {cashier && cp.paymentId && (
                        <>
                          {" · "}
                          <Link href={`/caixa/recibo/${cp.paymentId}`} className="text-brand-700 hover:underline">
                            recibo
                          </Link>
                        </>
                      )}
                    </p>
                  </div>
                  <ul className="mt-2 flex flex-col gap-1">
                    {balance.map((b) => (
                      <li key={b.serviceId} data-testid="saldo-pacote">
                        {cp.items.find((i) => i.serviceId === b.serviceId)?.service.name}: {b.used} de {b.sessions} usadas, <span className="font-medium">restam {b.left}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
        {cashier && forSale.length > 0 && (
          <form action="/caixa/receber" className="mt-4 flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-end">
            <input type="hidden" name="cliente" value={client.id} />
            <div className="flex-1">
              <label htmlFor="pacote" className="text-sm font-medium">
                Vender pacote
              </label>
              <select id="pacote" name="pacote" className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-base sm:text-sm">
                {forSale.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatMoney(p.price)}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
              Ir para o caixa
            </button>
          </form>
        )}
      </Card>
      {access && (
        <Card>
          <h2 className="text-lg font-semibold">Fotos de antes e depois</h2>
          {!storageReady() ? (
            <p className="mt-2 text-sm text-ink-soft">O armazenamento das fotos ainda não foi configurado no servidor.</p>
          ) : photoGroups.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">Nenhuma foto registrada. As fotos entram pela página do atendimento.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-5">
              {photoGroups.map((group) => {
                const ap = group[0].appointment;
                return (
                  <li key={ap.id} data-testid="galeria-atendimento">
                    <Link href={`/agenda/${ap.id}`} className="text-sm font-medium hover:underline">
                      {when.format(ap.startsAt)} · {ap.service.name}
                    </Link>
                    <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {group.map((p) => (
                        <li key={p.id} className="relative">
                          <a href={`/fotos/atendimento/${p.id}`} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-line bg-subtle">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/fotos/atendimento/${p.id}`} alt={`${PHOTO_KIND_LABELS[p.kind as PhotoKind]}${p.caption ? `: ${p.caption}` : ""}`} loading="lazy" className="aspect-square w-full object-cover" />
                          </a>
                          <span className="absolute top-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">{PHOTO_KIND_LABELS[p.kind as PhotoKind]}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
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
