import "server-only";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

// Busca o HTML do site da clínica com proteções: só http(s), nunca endereços internos,
// no máximo 3 redirecionamentos, 8 segundos e 2 MB.

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 8000;

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [["::1", 128], ["::", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const)
  blocked.addSubnet(net, prefix, "ipv6");

export class SiteFetchError extends Error {}

function isBlockedAddress(address: string) {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blocked.check(mapped[1], "ipv4");
  return blocked.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

/** Normaliza o que o usuário digitou ("minhaclinica.com.br") num URL completo. */
export function normalizeSiteUrl(input: string) {
  const raw = input.trim();
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new SiteFetchError("Endereço de site inválido.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new SiteFetchError("Use um endereço começando com http ou https.");
  if (!url.hostname.includes(".")) throw new SiteFetchError("Endereço de site inválido.");
  return url;
}

async function assertPublicHost(url: URL) {
  // Só para testes automatizados locais; nunca ativo em produção.
  if (process.env.SITE_IMPORT_ALLOW_PRIVATE === "1" && process.env.NODE_ENV !== "production") return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addresses.length) throw new SiteFetchError("Não encontramos esse site. Confira o endereço.");
  if (addresses.some(isBlockedAddress)) throw new SiteFetchError("Esse endereço não pode ser consultado.");
}

export async function fetchSiteHtml(input: string | URL): Promise<{ html: string; finalUrl: string }> {
  let url = typeof input === "string" ? normalizeSiteUrl(input) : input;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(url);
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "user-agent": "SistemaClinica/1.0 (importacao de dados do site)", accept: "text/html" },
      });
    } catch {
      throw new SiteFetchError("Não conseguimos acessar o site agora. Tente de novo ou preencha à mão.");
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      if (!["http:", "https:"].includes(url.protocol)) throw new SiteFetchError("O site redirecionou para um endereço inválido.");
      continue;
    }
    if (!res.ok) throw new SiteFetchError(`O site respondeu com erro (${res.status}).`);
    if (!(res.headers.get("content-type") ?? "").includes("html")) throw new SiteFetchError("O endereço não é uma página de site.");
    return { html: await readLimited(res), finalUrl: url.toString() };
  }
  throw new SiteFetchError("O site redirecionou vezes demais.");
}

async function readLimited(res: Response) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
