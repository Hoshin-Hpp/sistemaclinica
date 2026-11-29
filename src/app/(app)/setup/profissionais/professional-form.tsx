"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { saveProfessional } from "./actions";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { WEEKDAYS } from "@/lib/br";

export type ProfessionalValues = Partial<Record<"name" | "email" | "phone" | "cpf" | "birthDate" | "registry" | "unitId" | "specialties" | "bio", string>>;
type Day = { weekday: number; on: boolean; startsAt: string; endsAt: string; lunchStart: string; lunchEnd: string };

const area = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-base focus:border-brand-600 focus:outline-2 focus:outline-brand-600/20 sm:text-sm";
const time = "min-h-11 rounded-lg border border-line bg-surface px-2 text-sm";

/** Reduz a foto no próprio navegador para 400 px (JPEG), antes de enviar. */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 400;
  const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function ProfessionalForm({
  professionalId,
  units,
  initial,
  schedule,
  hasPhoto,
}: {
  professionalId: string | null;
  units: { value: string; label: string }[];
  initial: ProfessionalValues;
  schedule: Day[];
  hasPhoto: boolean;
}) {
  const [state, action, pending] = useActionState(saveProfessional.bind(null, professionalId), undefined);
  const [days, setDays] = useState(schedule);
  const [photo, setPhoto] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [removePhoto, setRemovePhoto] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  const isNew = professionalId === null;

  useEffect(() => {
    if (state?.ok && isNew) ref.current?.reset();
  }, [state, isNew]);

  // Depois de cadastrar alguém novo, o formulário volta ao início (foto e jornada inclusive).
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.ok && isNew) {
      setPhoto("");
      setDays(schedule);
    }
  }

  const v: ProfessionalValues = state && !state.ok && state.values ? state.values : initial;
  const id = (name: string) => `${name}-${professionalId ?? "novo"}`;
  const e = state?.errors;
  const set = (d: number, patch: Partial<Day>) => setDays(days.map((x) => (x.weekday === d ? { ...x, ...patch } : x)));

  return (
    <form
      ref={ref}
      action={action}
      className="flex flex-col gap-5"
    >
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">{state.message}</p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}

      <div className="flex items-center gap-4">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="Prévia da foto" className="size-20 rounded-full object-cover" />
        ) : hasPhoto && !removePhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/fotos/profissional/${professionalId}`} alt="Foto atual" className="size-20 rounded-full object-cover" />
        ) : (
          <span className="flex size-20 items-center justify-center rounded-full bg-subtle text-xs text-ink-faint">Sem foto</span>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor={id("photo")} className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-line px-4 text-sm font-medium hover:bg-subtle">
            {photo || hasPhoto ? "Trocar foto" : "Escolher foto"}
          </label>
          <input
            id={id("photo")}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={async (ev) => {
              const file = ev.target.files?.[0];
              setPhotoError("");
              if (!file) return;
              try {
                setPhoto(await shrink(file));
                setRemovePhoto(false);
              } catch {
                setPhotoError("Não foi possível ler essa imagem.");
              }
            }}
          />
          {hasPhoto && !photo && !removePhoto && (
            <button type="button" className="text-left text-xs text-ink-soft underline" onClick={() => setRemovePhoto(true)}>
              Remover foto
            </button>
          )}
          {(photoError || e?.photo) && <p className="text-xs text-danger">{photoError || e?.photo?.[0]}</p>}
        </div>
        <input type="hidden" name="photo" value={photo} />
        <input type="hidden" name="removePhoto" value={removePhoto ? "1" : ""} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" name={id("name")} error={e?.name}>
          <Input id={id("name")} name="name" defaultValue={v.name} required autoComplete="off" />
        </Field>
        <Field label="Registro de classe" name={id("registry")} error={e?.registry} hint="Ex.: CRBM-SP 12345">
          <Input id={id("registry")} name="registry" defaultValue={v.registry} />
        </Field>
        <Field label="E-mail" name={id("email")} error={e?.email}>
          <Input id={id("email")} name="email" type="email" defaultValue={v.email} autoComplete="off" />
        </Field>
        <Field label="Celular / WhatsApp" name={id("phone")} error={e?.phone}>
          <Input id={id("phone")} name="phone" defaultValue={v.phone} inputMode="tel" placeholder="(11) 98765-4321" />
        </Field>
        <Field label="CPF" name={id("cpf")} error={e?.cpf}>
          <Input id={id("cpf")} name="cpf" defaultValue={v.cpf} inputMode="numeric" />
        </Field>
        <Field label="Data de nascimento" name={id("birthDate")} error={e?.birthDate}>
          <Input id={id("birthDate")} name="birthDate" type="date" defaultValue={v.birthDate} />
        </Field>
        {units.length > 1 && (
          <Field label="Unidade" name={id("unitId")} error={e?.unitId}>
            <Select id={id("unitId")} name="unitId" defaultValue={v.unitId}>
              {units.map((u) => (
                <option key={u.value} value={u.value}>{u.label}</option>
              ))}
            </Select>
          </Field>
        )}
        {units.length <= 1 && <input type="hidden" name="unitId" value={v.unitId ?? units[0]?.value ?? ""} />}
      </div>
      <Field label="Especialidades" name={id("specialties")} error={e?.specialties} hint="Separe por vírgula.">
        <Input id={id("specialties")} name="specialties" defaultValue={v.specialties} placeholder="Limpeza de pele, Depilação a laser" />
      </Field>
      <Field label="Resumo do perfil" name={id("bio")} error={e?.bio} hint="Aparece para o cliente na hora de escolher o profissional.">
        <textarea id={id("bio")} name="bio" rows={3} defaultValue={v.bio} className={area} />
      </Field>

      <fieldset>
        <legend className="text-sm font-medium">Jornada de trabalho</legend>
        <p className="text-xs text-ink-soft">O almoço deixa o profissional indisponível na agenda.</p>
        {e?.schedule?.map((m) => <p key={m} className="mt-1 text-xs text-danger">{m}</p>)}
        <div className="mt-2 divide-y divide-line rounded-lg border border-line">
          {days.map((d) => (
            <div key={d.weekday} className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
              <label className="flex min-h-11 w-28 items-center gap-2 text-sm">
                <input type="checkbox" name={`work-${d.weekday}`} checked={d.on} onChange={(ev) => set(d.weekday, { on: ev.target.checked })} className="size-5 accent-brand-600" />
                {WEEKDAYS[d.weekday]}
              </label>
              {d.on ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="time" name={`startsAt-${d.weekday}`} aria-label={`${WEEKDAYS[d.weekday]}, entrada`} value={d.startsAt} onChange={(ev) => set(d.weekday, { startsAt: ev.target.value })} required className={time} />
                  <span>às</span>
                  <input type="time" name={`endsAt-${d.weekday}`} aria-label={`${WEEKDAYS[d.weekday]}, saída`} value={d.endsAt} onChange={(ev) => set(d.weekday, { endsAt: ev.target.value })} required className={time} />
                  <span className="ml-1 text-ink-soft">almoço</span>
                  <input type="time" name={`lunchStart-${d.weekday}`} aria-label={`${WEEKDAYS[d.weekday]}, início do almoço`} value={d.lunchStart} onChange={(ev) => set(d.weekday, { lunchStart: ev.target.value })} className={time} />
                  <span>às</span>
                  <input type="time" name={`lunchEnd-${d.weekday}`} aria-label={`${WEEKDAYS[d.weekday]}, fim do almoço`} value={d.lunchEnd} onChange={(ev) => set(d.weekday, { lunchEnd: ev.target.value })} className={time} />
                </div>
              ) : (
                <span className="text-sm text-ink-faint">Folga</span>
              )}
            </div>
          ))}
        </div>
      </fieldset>

      <div className="flex justify-end">
        <Button type="submit" variant={isNew ? "primary" : "secondary"} disabled={pending} className="w-full sm:w-auto">
          {pending ? "Salvando..." : isNew ? "Adicionar profissional" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}
