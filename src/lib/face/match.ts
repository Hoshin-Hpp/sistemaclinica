// Comparação de rostos. Cada rosto vira um vetor de 128 números (descritor) no navegador;
// aqui só se mede a distância entre vetores, sem nenhuma imagem.

export const FACE_MODEL = "face-api-1.7-resnet34";
export const DESCRIPTOR_LENGTH = 128;
/** Distância máxima para aceitar o rosto como a mesma pessoa (0,6 é o padrão da biblioteca; usamos mais rigor). */
export const MATCH_THRESHOLD = 0.5;
/** Se o segundo colocado (outra pessoa) estiver tão perto quanto o primeiro, não dá para ter certeza. */
export const AMBIGUITY_MARGIN = 0.06;
export const MIN_SAMPLES = 3;
export const MAX_SAMPLES = 8;

export type Descriptor = number[];

export function isDescriptor(v: unknown): v is Descriptor {
  return (
    Array.isArray(v) &&
    v.length === DESCRIPTOR_LENGTH &&
    v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 2)
  );
}

/** Lê um JSON de descritores enviado pelo navegador; nulo se o formato não for o esperado. */
export function parseDescriptors(json: unknown, min = 1, max = MAX_SAMPLES): Descriptor[] | null {
  let value = json;
  if (typeof value === "string") {
    if (value.length > 40_000) return null;
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(value) || value.length < min || value.length > max || !value.every(isDescriptor)) return null;
  return value;
}

export function distance(a: Descriptor, b: Descriptor) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

/** Menor distância entre o rosto lido e as amostras de um cadastro. */
export function distanceToTemplate(probe: Descriptor, samples: Descriptor[]) {
  return Math.min(...samples.map((s) => distance(probe, s)));
}

export type Template = { professionalId: string; samples: Descriptor[] };
export type MatchResult =
  | { ok: true; professionalId: string; distance: number }
  | { ok: false; reason: "no-templates" | "no-match" | "ambiguous"; distance?: number };

/** Procura o cadastro mais parecido, exigindo distância baixa e sem empate com outra pessoa. */
export function bestMatch(probe: Descriptor, templates: Template[]): MatchResult {
  if (!templates.length) return { ok: false, reason: "no-templates" };
  const ranked = templates
    .map((t) => ({ professionalId: t.professionalId, distance: distanceToTemplate(probe, t.samples) }))
    .sort((a, b) => a.distance - b.distance);
  const [first, second] = ranked;
  if (first.distance > MATCH_THRESHOLD) return { ok: false, reason: "no-match", distance: first.distance };
  if (second && second.distance - first.distance < AMBIGUITY_MARGIN) return { ok: false, reason: "ambiguous", distance: first.distance };
  return { ok: true, professionalId: first.professionalId, distance: first.distance };
}

/** As amostras do cadastro precisam ser da mesma pessoa (evita cadastrar dois rostos juntos). */
export function samplesAreConsistent(samples: Descriptor[]) {
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) if (distance(samples[i], samples[j]) > MATCH_THRESHOLD) return false;
  }
  return true;
}
