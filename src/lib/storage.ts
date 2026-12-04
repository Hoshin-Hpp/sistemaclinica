import "server-only";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// Armazenamento privado de arquivos (fotos do atendimento), pela API do S3: serve para Cloudflare R2 e Amazon S3.
// Nada é público: a tela abre cada arquivo por um link assinado que vale poucos minutos.
//   R2:  STORAGE_ENDPOINT=https://<conta>.r2.cloudflarestorage.com  STORAGE_REGION=auto
//   S3:  sem STORAGE_ENDPOINT, STORAGE_REGION=sa-east-1 (ou a região do bucket)

type Config = { bucket: string; client: S3Client };
let cached: Config | null | undefined;

function config(): Config | null {
  if (cached !== undefined) return cached;
  const bucket = process.env.STORAGE_BUCKET;
  const accessKeyId = process.env.STORAGE_ACCESS_KEY_ID;
  const secretAccessKey = process.env.STORAGE_SECRET_ACCESS_KEY;
  if (!bucket || !accessKeyId || !secretAccessKey) return (cached = null);
  const endpoint = process.env.STORAGE_ENDPOINT || undefined;
  cached = {
    bucket,
    client: new S3Client({
      region: process.env.STORAGE_REGION || (endpoint ? "auto" : "sa-east-1"),
      endpoint,
      forcePathStyle: !!endpoint,
      credentials: { accessKeyId, secretAccessKey },
      // Somas de verificação só quando a operação exige: provedores compatíveis (como o R2) não aceitam todas as novas.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    }),
  };
  return cached;
}

export const storageReady = () => config() !== null;

export class StorageError extends Error {}

function need() {
  const c = config();
  if (!c) throw new StorageError("Armazenamento de arquivos não configurado (variáveis STORAGE_*).");
  return c;
}

export async function putFile(key: string, body: Uint8Array, contentType: string) {
  const c = need();
  try {
    await c.client.send(new PutObjectCommand({ Bucket: c.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: "private, max-age=0" }));
  } catch {
    throw new StorageError("Não foi possível guardar o arquivo agora. Tente de novo em instantes.");
  }
}

/** Link temporário (padrão 5 minutos) para ver o arquivo. */
export async function fileUrl(key: string, seconds = 300) {
  const c = need();
  return getSignedUrl(c.client, new GetObjectCommand({ Bucket: c.bucket, Key: key }), { expiresIn: seconds });
}

export async function deleteFile(key: string) {
  const c = need();
  await c.client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key }));
}
