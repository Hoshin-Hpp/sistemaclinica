"use client";

import { useActionState, useState, useTransition } from "react";
import { importSite, saveClinicData, type ImportState } from "../actions";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { WEEKDAYS } from "@/lib/br";
import type { SiteSuggestions } from "@/lib/site-import/extract";

export type ClinicValues = Record<
  | "name" | "legalName" | "cnpj" | "website" | "phone" | "whatsapp" | "email" | "instagram" | "facebook"
  | "logoUrl" | "about" | "zipCode" | "street" | "number" | "district" | "city" | "state",
  string
>;
type Key = keyof ClinicValues;

const TEXT_KEYS: Key[] = ["name", "phone", "whatsapp", "email", "instagram", "facebook", "logoUrl", "about", "zipCode", "street", "number", "district", "city", "state"];

export function ClinicForm({ initial }: { initial: ClinicValues }) {
  const [values, setValues] = useState(initial);
  const [fromSite, setFromSite] = useState<Partial<Record<Key, string>>>({});
  const [conflicts, setConflicts] = useState<Partial<Record<Key, string>>>({});
  const [importState, setImportState] = useState<ImportState>(undefined);
  const [importing, startImport] = useTransition();
  const [saveState, saveAction, saving] = useActionState(saveClinicData, undefined);
  const suggestions = importState?.suggestions;

  // Ao importar: preenche os campos vazios e mostra, nos já preenchidos, o valor que o site trouxe.
  function runImport(formData: FormData) {
    startImport(async () => {
      const result = await importSite(undefined, formData);
      setImportState(result);
      if (!result?.suggestions) return;
      const origin: Partial<Record<Key, string>> = {};
      const differ: Partial<Record<Key, string>> = {};
      const next = { ...values, website: values.website || result.url || "" };
      for (const key of TEXT_KEYS) {
        const s = result.suggestions[key as keyof SiteSuggestions] as { value: string; source: string } | undefined;
        if (!s) continue;
        if (!values[key]) {
          next[key] = s.value;
          origin[key] = s.source;
        } else if (values[key] !== s.value) {
          differ[key] = s.value;
        }
      }
      setValues(next);
      setFromSite(origin);
      setConflicts(differ);
    });
  }

  const field = (key: Key, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} name={key} error={saveState?.errors?.[key]}>
      <Input
        name={key}
        value={values[key]}
        onChange={(e) => setValues({ ...values, [key]: e.target.value })}
        aria-invalid={!!saveState?.errors?.[key]}
        {...props}
      />
      <Origin source={fromSite[key]} />
      {conflicts[key] && (
        <p className="text-xs text-ink-soft">
          No site: <span className="font-medium">{conflicts[key]}</span>{" "}
          <button
            type="button"
            className="font-medium text-brand-600 underline"
            onClick={() => {
              setValues({ ...values, [key]: conflicts[key]! });
              setConflicts({ ...conflicts, [key]: undefined });
            }}
          >
            usar este
          </button>
        </p>
      )}
    </Field>
  );

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="text-lg font-semibold">Buscar dados no site da clínica</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Lemos endereço, contatos, horários, &quot;sobre nós&quot; e serviços. Você revisa tudo antes de salvar. Sem site? Preencha abaixo.
        </p>
        <form action={runImport} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex-1">
            <label htmlFor="site" className="sr-only">
              Endereço do site
            </label>
            <Input name="site" placeholder="www.suaclinica.com.br" defaultValue={values.website} inputMode="url" />
          </div>
          <Button type="submit" variant="secondary" disabled={importing}>
            {importing ? "Buscando..." : "Buscar dados"}
          </Button>
        </form>
        {importState?.error && <div className="mt-3"><Alert>{importState.error}</Alert></div>}
        {suggestions && !importState?.error && (
          <p role="status" className="mt-3 rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">
            Encontramos {Object.keys(fromSite).length} campos no site
            {suggestions.hours ? ", o horário de funcionamento" : ""}
            {suggestions.services ? ` e ${suggestions.services.value.length} serviços` : ""}. Confira e salve.
          </p>
        )}
      </Card>

      <form action={saveAction} className="flex flex-col gap-6">
        {saveState?.message && <Alert>{saveState.message}</Alert>}
        <input type="hidden" name="website" value={values.website} />
        {suggestions && <input type="hidden" name="imported" value="1" />}
        {suggestions?.hours && <input type="hidden" name="importedHours" value={JSON.stringify(suggestions.hours.value)} />}
        {suggestions?.services && <input type="hidden" name="importedServices" value={JSON.stringify(suggestions.services.value)} />}

        <Card>
          <h2 className="mb-4 text-lg font-semibold">Identificação</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("name", "Nome da clínica", { required: true })}
            {field("legalName", "Razão social")}
            {field("cnpj", "CNPJ", { inputMode: "numeric", placeholder: "00.000.000/0000-00" })}
            {field("logoUrl", "Link do logotipo", { inputMode: "url" })}
          </div>
          <div className="mt-4">
            <Field label="Sobre a clínica" name="about" error={saveState?.errors?.about}>
              <textarea
                id="about"
                name="about"
                rows={4}
                value={values.about}
                onChange={(e) => setValues({ ...values, about: e.target.value })}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-base focus:border-brand-600 focus:outline-2 focus:outline-brand-600/20 sm:text-sm"
              />
              <Origin source={fromSite.about} />
            </Field>
          </div>
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-semibold">Contato e redes sociais</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("phone", "Telefone", { inputMode: "tel", placeholder: "(11) 3333-4444" })}
            {field("whatsapp", "WhatsApp", { inputMode: "tel", placeholder: "(11) 98765-4321" })}
            {field("email", "E-mail", { type: "email" })}
            <Field label="Site" name="website-view">
              <Input name="website-view" value={values.website} onChange={(e) => setValues({ ...values, website: e.target.value })} inputMode="url" />
              {saveState?.errors?.website?.map((m) => <p key={m} className="text-xs text-danger">{m}</p>)}
            </Field>
            {field("instagram", "Instagram (link)", { inputMode: "url" })}
            {field("facebook", "Facebook (link)", { inputMode: "url" })}
          </div>
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-semibold">Endereço da unidade principal</h2>
          <div className="grid gap-4 sm:grid-cols-6">
            <div className="sm:col-span-2">{field("zipCode", "CEP", { inputMode: "numeric" })}</div>
            <div className="sm:col-span-4">{field("street", "Rua")}</div>
            <div className="sm:col-span-2">{field("number", "Número")}</div>
            <div className="sm:col-span-4">{field("district", "Bairro")}</div>
            <div className="sm:col-span-4">{field("city", "Cidade")}</div>
            <div className="sm:col-span-2">{field("state", "UF", { maxLength: 2 })}</div>
          </div>
        </Card>

        {(suggestions?.hours || suggestions?.services) && (
          <Card>
            <h2 className="text-lg font-semibold">Também encontrado no site</h2>
            {suggestions.hours && (
              <div className="mt-3">
                <p className="text-sm font-medium">Horário de funcionamento (vai para a próxima etapa)</p>
                <ul className="mt-1 text-sm text-ink-soft">
                  {suggestions.hours.value.map((h) => (
                    <li key={h.weekday}>
                      {WEEKDAYS[h.weekday]}: {h.opensAt} às {h.closesAt}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {suggestions.services && (
              <div className="mt-3">
                <p className="text-sm font-medium">Serviços (sugeridos na etapa de serviços)</p>
                <p className="mt-1 text-sm text-ink-soft">{suggestions.services.value.join(" · ")}</p>
              </div>
            )}
          </Card>
        )}

        <div className="flex justify-end">
          <Button type="submit" disabled={saving} className="w-full sm:w-auto">
            {saving ? "Salvando..." : "Salvar e continuar"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Origin({ source }: { source?: string }) {
  if (!source) return null;
  return <p className="text-xs text-brand-600">Do site ({source}). Confira.</p>;
}
