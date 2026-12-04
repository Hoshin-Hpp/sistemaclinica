// Regras das fotos do atendimento, sem dependências de servidor.

export const PHOTO_KINDS = ["BEFORE", "AFTER"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export const PHOTO_KIND_LABELS: Record<PhotoKind, string> = { BEFORE: "Antes", AFTER: "Depois" };
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_PHOTOS_PER_SEND = 10;

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Confere o tipo pelo conteúdo (assinatura do arquivo), não pelo nome. */
export function sniffImage(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export const extensionFor = (type: string) => TYPES[type] ?? "bin";

/** Caminho no armazenamento, separado por clínica e cliente. */
export function photoKey(clinicId: string, clientId: string, appointmentId: string, id: string, type: string) {
  return `clinicas/${clinicId}/clientes/${clientId}/atendimentos/${appointmentId}/${id}.${extensionFor(type)}`;
}
