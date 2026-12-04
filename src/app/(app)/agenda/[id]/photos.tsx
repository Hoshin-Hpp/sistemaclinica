"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { MAX_PHOTOS_PER_SEND } from "@/lib/photo-validation";
import { uploadPhotos } from "./photo-actions";

/** Reduz a foto no próprio aparelho (lado maior até 2000 px, JPEG) antes de enviar: sobe mais rápido no celular. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1_500_000 && file.type === "image/jpeg") return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

export function PhotoUpload({ id }: { id: string }) {
  const [state, action, pending] = useActionState(uploadPhotos, undefined);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState({ state, round: 0 });
  if (state !== seen.state) setSeen({ state, round: seen.round + 1 });
  const form = useRef<HTMLFormElement>(null);
  return (
    <form
      key={seen.round}
      ref={form}
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const data = new FormData(e.currentTarget);
        const files = data.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
        data.delete("photos");
        for (const f of await Promise.all(files.map(shrink))) data.append("photos", f);
        setBusy(false);
        startTransition(() => action(data));
      }}
    >
      <input type="hidden" name="id" value={id} />
      {state?.message &&
        (state.ok ? (
          <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">
            {state.message}
          </p>
        ) : (
          <Alert>{state.message}</Alert>
        ))}
      <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
        <Field label="Foto de" name="kind" error={state?.errors?.kind}>
          <Select name="kind" defaultValue="BEFORE">
            <option value="BEFORE">Antes</option>
            <option value="AFTER">Depois</option>
          </Select>
        </Field>
        <Field label={`Fotos (até ${MAX_PHOTOS_PER_SEND} por vez)`} name="photos" error={state?.errors?.photos}>
          <input
            id="photos"
            name="photos"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/*"
            multiple
            className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-subtle file:px-3 file:py-1.5 file:text-sm file:font-medium"
          />
        </Field>
      </div>
      <Field label="Legenda (opcional)" name="caption">
        <Input name="caption" maxLength={200} placeholder="Ex.: região malar, lado direito" />
      </Field>
      <label className="flex min-h-11 items-start gap-2 text-sm">
        <input type="checkbox" name="consent" className="mt-1 size-4 shrink-0" />
        <span>
          O cliente autorizou o registro destas fotos para acompanhamento do tratamento.
          {state?.errors?.consent && <span className="block text-xs text-danger">{state.errors.consent[0]}</span>}
        </span>
      </label>
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={pending || busy} className="w-full sm:w-auto">
          {busy ? "Preparando..." : pending ? "Enviando..." : "Enviar fotos"}
        </Button>
      </div>
    </form>
  );
}
