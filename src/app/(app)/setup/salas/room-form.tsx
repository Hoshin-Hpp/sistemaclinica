"use client";

import { useActionState, useEffect, useRef } from "react";
import { saveRoom } from "../actions";
import { Alert, Button, Field, Input, Select } from "@/components/ui";

type Values = Partial<Record<"unitId" | "name" | "areaM2" | "capacity" | "equipment" | "tourUrl" | "photoUrls" | "notes", string>>;

const area = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-base focus:border-brand-600 focus:outline-2 focus:outline-brand-600/20 sm:text-sm";

export function RoomForm({ roomId, units, initial }: { roomId: string | null; units: { value: string; label: string }[]; initial: Values }) {
  const [state, action, pending] = useActionState(saveRoom.bind(null, roomId), undefined);
  const ref = useRef<HTMLFormElement>(null);
  const isNew = roomId === null;
  useEffect(() => {
    if (state?.ok && isNew) ref.current?.reset();
  }, [state, isNew]);

  const v: Values = state && !state.ok && state.values ? state.values : initial;
  const id = (name: string) => `${name}-${roomId ?? "nova"}`;
  const e = state?.errors;

  return (
    <form ref={ref} action={action} className="flex flex-col gap-4">
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome da sala" name={id("name")} error={e?.name}>
          <Input id={id("name")} name="name" defaultValue={v.name} required placeholder="Sala 1, Sala Laser..." />
        </Field>
        {units.length > 1 ? (
          <Field label="Unidade" name={id("unitId")} error={e?.unitId}>
            <Select id={id("unitId")} name="unitId" defaultValue={v.unitId}>
              {units.map((u) => (
                <option key={u.value} value={u.value}>{u.label}</option>
              ))}
            </Select>
          </Field>
        ) : (
          <input type="hidden" name="unitId" value={v.unitId ?? units[0]?.value ?? ""} />
        )}
        <Field label="Metragem (m²)" name={id("areaM2")} error={e?.areaM2}>
          <Input id={id("areaM2")} name="areaM2" defaultValue={v.areaM2} inputMode="decimal" placeholder="12,5" />
        </Field>
        <Field label="Atendimentos simultâneos" name={id("capacity")} error={e?.capacity} hint="Quantos clientes a sala atende ao mesmo tempo.">
          <Input id={id("capacity")} name="capacity" type="number" min={1} max={20} defaultValue={v.capacity ?? "1"} required />
        </Field>
      </div>
      <Field label="Equipamentos" name={id("equipment")} error={e?.equipment} hint='Separe por vírgula. Para quantidade, use "2x Maca".'>
        <Input id={id("equipment")} name="equipment" defaultValue={v.equipment} placeholder="Maca, Laser de diodo, 2x Cadeira" />
      </Field>
      <Field label="Link do tour virtual" name={id("tourUrl")} error={e?.tourUrl}>
        <Input id={id("tourUrl")} name="tourUrl" defaultValue={v.tourUrl} inputMode="url" placeholder="https://..." />
      </Field>
      <Field label="Fotos (links, um por linha)" name={id("photoUrls")} error={e?.photoUrls} hint="O envio de arquivos de foto chega junto com o armazenamento de arquivos.">
        <textarea id={id("photoUrls")} name="photoUrls" rows={2} defaultValue={v.photoUrls} className={area} />
      </Field>
      <Field label="Observações" name={id("notes")} error={e?.notes}>
        <textarea id={id("notes")} name="notes" rows={2} defaultValue={v.notes} className={area} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant={isNew ? "primary" : "secondary"} disabled={pending} className="w-full sm:w-auto">
          {pending ? "Salvando..." : isNew ? "Adicionar sala" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}
