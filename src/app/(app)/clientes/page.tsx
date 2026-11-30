import type { Metadata } from "next";
import Link from "next/link";
import { Button, Card, Input } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { formatPhone, maskCpf, onlyDigits } from "@/lib/br";
import type { Prisma } from "@/generated/prisma/client";
import { linkDocument } from "./actions";

export const metadata: Metadata = { title: "Clientes" };

const PAGE = 50;

/** Trecho do texto da ficha em volta do termo buscado. */
function snippet(text: string, q: string) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return null;
  const start = Math.max(0, i - 50);
  return `${start ? "…" : ""}${text.slice(start, i + q.length + 70).replace(/\s+/g, " ")}…`;
}

export default async function ClientesPage(props: PageProps<"/clientes">) {
  const me = await requirePermission("clients:basic");
  const sensitive = can(me.role, "clients:sensitive");
  const params = await props.searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const linking = sensitive && typeof params.ligar === "string" ? params.ligar : null;
  const doc = linking
    ? await db.clientDocument.findFirst({ where: { id: linking, clinicId: me.clinic.id, clientId: null }, select: { id: true, fileName: true } })
    : null;

  const digits = onlyDigits(q);
  const or: Prisma.ClientWhereInput[] = [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }];
  if (digits.length >= 3) or.push({ cpf: { contains: digits } }, { phone: { contains: digits } });
  // O texto das fichas só entra na busca para quem pode ver dados sensíveis.
  if (sensitive && q.length >= 3) or.push({ documents: { some: { text: { contains: q, mode: "insensitive" } } } });
  const where: Prisma.ClientWhereInput = { clinicId: me.clinic.id, active: true, ...(q ? { OR: or } : {}) };

  const [clients, total] = await Promise.all([
    db.client.findMany({
      where,
      orderBy: { name: "asc" },
      take: PAGE,
      select: {
        id: true,
        name: true,
        cpf: true,
        phone: true,
        email: true,
        city: true,
        _count: { select: { documents: true } },
        documents: sensitive && q.length >= 3 ? { where: { text: { contains: q, mode: "insensitive" } }, select: { text: true }, take: 1 } : false,
      },
    }),
    db.client.count({ where }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Clientes</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Cadastro básico{sensitive ? " e fichas" : ""}. Busque por nome, CPF, telefone ou e-mail{sensitive ? ", ou por uma palavra escrita nas fichas" : ""}.
        </p>
      </div>

      {doc && (
        <p role="status" className="rounded-lg border border-brand-600/30 bg-brand-600/5 px-4 py-3 text-sm">
          Escolha o cliente da ficha <b className="break-all">{doc.fileName}</b>.{" "}
          <Link href="/setup/migracao" className="font-medium text-brand-700 hover:underline">
            Voltar
          </Link>
        </p>
      )}

      <form className="flex flex-col gap-2 sm:flex-row" role="search">
        {linking && <input type="hidden" name="ligar" value={linking} />}
        <label htmlFor="q" className="sr-only">
          Buscar cliente
        </label>
        <Input name="q" type="search" defaultValue={q} placeholder="Nome, CPF, telefone ou e-mail" className="sm:flex-1" />
        <Button type="submit" variant="secondary">
          Buscar
        </Button>
      </form>

      <Card className="p-0 sm:p-0">
        {clients.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">
            {q ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado ainda. Importe a planilha de clientes no setup, na etapa de migração de dados."}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {clients.map((c) => {
              const hit = c.documents?.[0] ? snippet(c.documents[0].text, q) : null;
              return (
                <li key={c.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <Link href={`/clientes/${c.id}`} className="font-medium text-brand-700 hover:underline">
                      {c.name}
                    </Link>
                    <p className="text-sm break-words text-ink-soft">
                      {[c.phone && formatPhone(c.phone), c.cpf && maskCpf(c.cpf), c.email, c.city].filter(Boolean).join(" · ") || "Sem contato"}
                      {sensitive && c._count.documents > 0 && ` · ${c._count.documents} ficha(s)`}
                    </p>
                    {hit && <p className="mt-1 text-xs break-words text-ink-soft">Na ficha: {hit}</p>}
                  </div>
                  {doc && (
                    <form action={linkDocument}>
                      <input type="hidden" name="documentId" value={doc.id} />
                      <input type="hidden" name="clientId" value={c.id} />
                      <Button type="submit" className="w-full sm:w-auto" aria-label={`Ligar a ficha a ${c.name}`}>
                        Ligar a ficha
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {total > PAGE && <p className="text-sm text-ink-soft">Mostrando {PAGE} de {total}. Refine a busca para achar quem procura.</p>}
    </div>
  );
}
