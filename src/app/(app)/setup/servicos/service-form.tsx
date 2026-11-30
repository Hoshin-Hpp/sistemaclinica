"use client";

import { useActionState, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { saveService } from "./actions";
import { Alert, Button, Field, Input } from "@/components/ui";

export type Option = { id: string; label: string; detail?: string };
type Values = Record<string, string | undefined>;

const area = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-base focus:border-brand-600 focus:outline-2 focus:outline-brand-600/20 sm:text-sm";
const check = "flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 text-sm has-checked:border-brand-600 has-checked:bg-brand-600/5";

export function ServiceForm({
  serviceId,
  initial,
  professionals,
  rooms,
  equipment,
  categories,
}: {
  serviceId: string | null;
  initial: Values;
  professionals: Option[];
  rooms: Option[];
  equipment: Option[];
  categories: string[];
}) {
  const [state, action, pending] = useActionState(saveService.bind(null, serviceId), undefined);
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const isNew = serviceId === null;
  useEffect(() => {
    if (state?.ok && isNew) {
      ref.current?.reset();
      router.replace(pathname, { scroll: false }); // tira a sugestão usada da barra de endereço
    }
  }, [state, isNew, router, pathname]);

  const v: Values = state && !state.ok && state.values ? state.values : initial;
  const id = (name: string) => `${name}-${serviceId ?? "novo"}`;
  const e = state?.errors;
  const on = (key: string) => v[key] === "on";

  return (
    <form ref={ref} action={action} className="flex flex-col gap-5">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome do serviço" name={id("name")} error={e?.name}>
          <Input id={id("name")} name="name" defaultValue={v.name} required placeholder="Limpeza de pele profunda" />
        </Field>
        <Field label="Categoria" name={id("category")} error={e?.category} hint="Agrupa o catálogo, por exemplo Facial, Corporal, Laser.">
          <Input id={id("category")} name="category" defaultValue={v.category} list={id("categorias")} />
        </Field>
        <datalist id={id("categorias")}>
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <Field label="Duração (minutos)" name={id("durationMin")} error={e?.durationMin}>
          <Input id={id("durationMin")} name="durationMin" type="number" min={5} max={600} step={5} defaultValue={v.durationMin ?? "60"} required />
        </Field>
        <Field label="Preparo da sala depois (minutos)" name={id("prepMin")} error={e?.prepMin} hint="Tempo de limpeza e arrumação antes do próximo cliente.">
          <Input id={id("prepMin")} name="prepMin" type="number" min={0} max={120} step={5} defaultValue={v.prepMin ?? "0"} required />
        </Field>
        <Field label="Preço (R$)" name={id("price")} error={e?.price}>
          <Input id={id("price")} name="price" defaultValue={v.price} inputMode="decimal" required placeholder="150,00" />
        </Field>
        <Field label="Custo de insumos por atendimento (R$)" name={id("supplyCost")} error={e?.supplyCost} hint="Opcional. Pode ser descontado antes da comissão.">
          <Input id={id("supplyCost")} name="supplyCost" defaultValue={v.supplyCost} inputMode="decimal" placeholder="0,00" />
        </Field>
        <label className={`${check} self-end sm:col-span-2`}>
          <input type="checkbox" name="bookable" defaultChecked={v.bookable === "on"} className="size-5 accent-brand-600" />
          O cliente pode agendar sozinho (WhatsApp e link)
        </label>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Profissionais que fazem este serviço</legend>
        {professionals.length === 0 && <p className="text-sm text-ink-soft">Cadastre profissionais na etapa 4 primeiro.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {professionals.map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <label className={`${check} min-w-0 flex-1`}>
                <input type="checkbox" name={`pro-${p.id}`} defaultChecked={on(`pro-${p.id}`)} className="size-5 shrink-0 accent-brand-600" />
                <span className="truncate">{p.label}</span>
              </label>
              <input
                name={`pro-price-${p.id}`}
                defaultValue={v[`pro-price-${p.id}`]}
                inputMode="decimal"
                aria-label={`Preço diferenciado para ${p.label}`}
                placeholder="Preço próprio"
                className="min-h-11 w-28 rounded-lg border border-line bg-surface px-2 text-base sm:text-sm"
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-ink-soft">O preço próprio é opcional. Em branco, vale o preço do serviço.</p>
        {e?.professionals?.map((m) => (
          <p key={m} className="text-xs text-danger">{m}</p>
        ))}
      </fieldset>

      {rooms.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Salas onde pode ser feito</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {rooms.map((r) => (
              <label key={r.id} className={check}>
                <input type="checkbox" name={`room-${r.id}`} defaultChecked={on(`room-${r.id}`)} className="size-5 shrink-0 accent-brand-600" />
                <span className="min-w-0 truncate">{r.label}</span>
                {r.detail && <span className="ml-auto shrink-0 text-xs text-ink-soft">{r.detail}</span>}
              </label>
            ))}
          </div>
          <p className="text-xs text-ink-soft">Sem nenhuma marcada, qualquer sala serve.</p>
        </fieldset>
      )}

      {equipment.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Equipamentos necessários</legend>
          <div className="flex flex-wrap gap-2">
            {equipment.map((q) => (
              <label key={q.id} className={check}>
                <input type="checkbox" name={`eq-${q.id}`} defaultChecked={on(`eq-${q.id}`)} className="size-5 accent-brand-600" />
                {q.label}
              </label>
            ))}
          </div>
          <p className="text-xs text-ink-soft">A agenda só oferece salas que têm esses equipamentos.</p>
        </fieldset>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Descrição para o cliente" name={id("description")} error={e?.description}>
          <textarea id={id("description")} name="description" rows={3} defaultValue={v.description} className={area} />
        </Field>
        <Field label="Materiais usados" name={id("materials")} error={e?.materials} hint="Por enquanto é só anotação; vira baixa de estoque com o módulo de compras.">
          <textarea id={id("materials")} name="materials" rows={3} defaultValue={v.materials} className={area} placeholder="Luvas, gaze, sérum..." />
        </Field>
      </div>

      <div className="flex justify-end">
        <Button type="submit" variant={isNew ? "primary" : "secondary"} disabled={pending} className="w-full sm:w-auto">
          {pending ? "Salvando..." : isNew ? "Adicionar serviço" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}
