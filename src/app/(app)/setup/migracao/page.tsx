import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import {
  FIELDS,
  guessMapping,
  IMPORT_KINDS,
  KIND_LABELS,
  KIND_SLUGS,
  type ImportKind,
} from "@/lib/migration/fields";
import type { RowError } from "@/lib/migration/run";
import { cancelImport, deleteDocument, finishMigration } from "./actions";
import { DocumentUploadForm, MappingForm, SheetUploadForm } from "./forms";

export const metadata: Metadata = { title: "Setup: migração de dados" };

const date = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
const kb = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

export default async function MigracaoPage(
  props: PageProps<"/setup/migracao">,
) {
  const me = await requirePermission("setup:manage");
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 9)
    redirect("/setup");
  const params = await props.searchParams;
  const runId =
    typeof params.importacao === "string" ? params.importacao : null;
  const [run, history, unlinked, linkedCount, clientCount] = await Promise.all([
    runId
      ? db.importRun.findFirst({ where: { id: runId, clinicId: me.clinic.id } })
      : null,
    db.importRun.findMany({
      where: { clinicId: me.clinic.id, status: "DONE" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        kind: true,
        fileName: true,
        total: true,
        created: true,
        updated: true,
        failed: true,
        finishedAt: true,
      },
    }),
    db.clientDocument.findMany({
      where: { clinicId: me.clinic.id, clientId: null },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, fileName: true, size: true, text: true },
    }),
    db.clientDocument.count({
      where: { clinicId: me.clinic.id, clientId: { not: null } },
    }),
    db.client.count({ where: { clinicId: me.clinic.id } }),
  ]);
  const step9Done = (me.clinic.setupStep ?? 99) > 9;
  const rows =
    run?.status === "MAPPING" && Array.isArray(run.rows)
      ? (run.rows as string[][])
      : null;
  const kind = run?.kind as ImportKind | undefined;

  return (
    <div className="flex flex-col gap-6">
      {params.ok && (
        <p
          role="status"
          className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok"
        >
          Etapa de migração concluída.{" "}
          <Link href="/setup/revisao" className="font-medium underline">
            Seguir para a revisão final
          </Link>
        </p>
      )}

      <Card>
        <h2 className="text-lg font-semibold">Planilhas</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Traga clientes, serviços e profissionais de planilhas do Excel (.xlsx)
          ou CSV. Pode usar a planilha que a clínica já tem: na tela seguinte
          você escolhe qual coluna vai para cada campo. Se preferir, baixe um
          modelo pronto. Esta etapa é opcional.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {IMPORT_KINDS.map((k) => (
            <a
              key={k}
              href={`/setup/migracao/modelo/${KIND_SLUGS[k]}`}
              className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 text-sm font-medium hover:bg-subtle"
              download
            >
              Modelo de {KIND_LABELS[k].toLowerCase()}
            </a>
          ))}
        </div>
        {!rows && (
          <div className="mt-6">
            <SheetUploadForm />
          </div>
        )}
      </Card>

      {run && rows && kind && (
        <Card>
          <h2 className="text-lg font-semibold">
            Ligar as colunas: {KIND_LABELS[kind].toLowerCase()}
          </h2>
          <p className="mt-1 text-sm text-ink-soft">
            {run.fileName}, {run.total} linha(s). Confira as primeiras linhas e
            escolha a coluna de cada campo. As que reconhecemos já vêm marcadas.
          </p>
          <div className="mt-4 max-w-full overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-left text-sm">
              <thead className="bg-subtle">
                <tr>
                  <th className="px-3 py-2 font-medium text-ink-soft">Linha</th>
                  {rows[0].map((h, i) => (
                    <th
                      key={i}
                      className="px-3 py-2 font-medium whitespace-nowrap"
                    >
                      {h || `Coluna ${i + 1}`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows
                  .slice(1)
                  .map((r, i) => ({ r, line: run.headerLine + 1 + i }))
                  .filter(({ r }) => r.some((c) => c !== ""))
                  .slice(0, 5)
                  .map(({ r, line }) => (
                    <tr key={line} className="border-t border-line">
                      <td className="px-3 py-2 text-ink-soft">{line}</td>
                      {r.map((c, j) => (
                        <td
                          key={j}
                          className="max-w-48 truncate px-3 py-2 whitespace-nowrap"
                        >
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div className="mt-6">
            <MappingForm
              runId={run.id}
              fields={FIELDS[kind]}
              headers={rows[0]}
              guess={guessMapping(kind, rows[0])}
            />
          </div>
          <form action={cancelImport} className="mt-2 flex justify-end">
            <input type="hidden" name="runId" value={run.id} />
            <Button type="submit" variant="ghost" className="w-full sm:w-auto">
              Cancelar e enviar outra planilha
            </Button>
          </form>
        </Card>
      )}

      {run && run.status === "DONE" && (
        <Card>
          <h2 className="text-lg font-semibold">Resultado: {run.fileName}</h2>
          <p className="mt-1 text-sm" role="status">
            {KIND_LABELS[run.kind as ImportKind]}: {run.created} novo(s),{" "}
            {run.updated} atualizado(s)
            {run.failed
              ? `, ${run.failed} linha(s) com erro`
              : ", nenhuma linha com erro"}
            .
          </p>
          {run.failed > 0 && (
            <>
              <p className="mt-3 text-sm text-ink-soft">
                Corrija essas linhas na planilha e envie de novo: as que já
                entraram são atualizadas, sem duplicar.
              </p>
              <ul className="mt-3 flex max-h-96 flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm">
                {(run.errors as RowError[]).slice(0, 300).map((e) => (
                  <li key={e.line} className="flex gap-3 px-3 py-2">
                    <span className="w-16 shrink-0 text-ink-soft">
                      Linha {e.line}
                    </span>
                    <span className="min-w-0 text-danger">{e.message}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {history.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold">Importações feitas</h2>
          <ul className="mt-3 flex flex-col divide-y divide-line text-sm">
            {history.map((h) => (
              <li
                key={h.id}
                className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <Link
                  href={`/setup/migracao?importacao=${h.id}`}
                  className="min-w-0 font-medium break-all text-brand-700 hover:underline"
                >
                  {KIND_LABELS[h.kind as ImportKind]}: {h.fileName}
                </Link>
                <span className="text-ink-soft">
                  {h.finishedAt ? date.format(h.finishedAt) : ""} · {h.created}{" "}
                  novo(s), {h.updated} atualizado(s), {h.failed} com erro
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold">Fichas e documentos em Word</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Envie as fichas dos clientes em .docx. Cada uma é ligada ao cliente
          pelo CPF escrito na ficha ou pelo nome completo no nome do arquivo, e
          o texto fica disponível na busca de clientes. Importe a planilha de
          clientes antes, para as fichas encontrarem seus donos.
        </p>
        <p className="mt-2 text-sm">
          {clientCount} cliente(s) cadastrado(s), {linkedCount} ficha(s)
          ligada(s)
          {clientCount > 0 && (
            <>
              {" · "}
              <Link
                href="/clientes"
                className="font-medium text-brand-700 hover:underline"
              >
                Ver clientes
              </Link>
            </>
          )}
        </p>
        <div className="mt-4">
          <DocumentUploadForm />
        </div>
        {unlinked.length > 0 && (
          <div className="mt-6">
            <h3 className="font-semibold">
              Fichas sem cliente ({unlinked.length})
            </h3>
            <ul className="mt-2 flex flex-col divide-y divide-line text-sm">
              {unlinked.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-medium break-all">{d.fileName}</p>
                    <p className="truncate text-ink-soft">
                      {kb(d.size)} · {d.text.slice(0, 120) || "sem texto"}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Link
                      href={`/clientes?ligar=${d.id}`}
                      className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-line px-4 font-medium hover:bg-subtle sm:flex-none"
                    >
                      Escolher cliente
                    </Link>
                    <form
                      action={deleteDocument}
                      className="flex flex-1 sm:flex-none"
                    >
                      <input type="hidden" name="documentId" value={d.id} />
                      <Button
                        type="submit"
                        variant="ghost"
                        className="w-full"
                        aria-label={`Remover ${d.fileName}`}
                      >
                        Remover
                      </Button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {!step9Done && (
        <form action={finishMigration} className="flex justify-end">
          <Button type="submit" className="w-full sm:w-auto">
            {history.length || linkedCount
              ? "Concluir etapa de migração"
              : "Pular: não tenho dados para trazer"}
          </Button>
        </form>
      )}
    </div>
  );
}
