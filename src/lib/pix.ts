import { isValidCnpj, isValidCpf, onlyDigits } from "./br";

// Pix: validação de chave e geração do "Pix copia e cola" (BR Code, padrão EMV do Banco Central).
// Serve para cobrar pela chave da clínica mesmo sem provedor de pagamento: a recepção confere o recebimento.

export const PIX_KEY_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

export const PIX_KEY_LABELS: Record<PixKeyType, string> = {
  CPF: "CPF",
  CNPJ: "CNPJ",
  EMAIL: "E-mail",
  PHONE: "Celular",
  EVP: "Chave aleatória",
};

/** Normaliza a chave no formato que o Pix espera; nulo se for inválida para o tipo. */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const v = raw.trim();
  switch (type) {
    case "CPF":
      return isValidCpf(v) ? onlyDigits(v) : null;
    case "CNPJ":
      return isValidCnpj(v) ? onlyDigits(v) : null;
    case "EMAIL":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 77 ? v.toLowerCase() : null;
    case "PHONE": {
      let d = onlyDigits(v);
      if (d.length === 13 && d.startsWith("55")) d = d.slice(2);
      return /^[1-9]{2}9\d{8}$/.test(d) ? `+55${d}` : null;
    }
    case "EVP":
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null;
  }
}

/** Tira acentos e símbolos (o BR Code aceita só ASCII simples) e corta no tamanho máximo. */
export function pixText(v: string, max: number) {
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 .\-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .toUpperCase();
}

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), exigido no fim do BR Code. */
export function crc16(payload: string) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(payload)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

const field = (id: string, value: string) => `${id}${String(new TextEncoder().encode(value).length).padStart(2, "0")}${value}`;

/** Monta o Pix copia e cola estático. Sem valor, a pessoa digita o valor no app do banco. */
export function brCode(input: { key: string; name: string; city: string; amount?: number | null; txid?: string; description?: string }) {
  const account = field("00", "br.gov.bcb.pix") + field("01", input.key) + (input.description ? field("02", pixText(input.description, 40)) : "");
  const txid = (input.txid ?? "***").replace(/[^A-Za-z0-9*]/g, "").slice(0, 25) || "***";
  const payload =
    field("00", "01") +
    field("26", account) +
    field("52", "0000") +
    field("53", "986") +
    (input.amount ? field("54", input.amount.toFixed(2)) : "") +
    field("58", "BR") +
    field("59", pixText(input.name, 25) || "CLINICA") +
    field("60", pixText(input.city, 15) || "BRASIL") +
    field("62", field("05", txid)) +
    "6304";
  return payload + crc16(payload);
}
