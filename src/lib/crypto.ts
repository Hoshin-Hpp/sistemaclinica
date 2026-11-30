import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Criptografia de segredos guardados no banco (tokens de integrações), com AES-256-GCM.
// A chave vem de DATA_KEY (32 bytes em base64). Sem ela, é derivada do SESSION_SECRET,
// o que serve para desenvolvimento; em produção, configure DATA_KEY à parte.

function key() {
  const raw = process.env.DATA_KEY;
  if (raw) {
    const k = Buffer.from(raw, "base64");
    if (k.length !== 32) throw new Error("DATA_KEY deve ter 32 bytes em base64 (gere com: openssl rand -base64 32).");
    return k;
  }
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("Configure DATA_KEY ou SESSION_SECRET.");
  return createHash("sha256").update(`dados:${secret}`).digest();
}

/** Texto → "v1.<iv>.<tag>.<cifrado>" (base64url). */
export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decryptSecret(sealed: string) {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Segredo em formato desconhecido.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

/** Mostra só o fim do segredo: "••••a1b2". */
export function maskSecret(plain: string) {
  return `••••${plain.slice(-4)}`;
}
