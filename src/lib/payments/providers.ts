import "server-only";

// Adaptadores dos provedores de pagamento (a proposta pede provedores trocáveis).
// Por enquanto só o teste de conexão; cobranças Pix com baixa automática entram com o caixa.
// PAYMENTS_ASAAS_URL e PAYMENTS_MP_URL permitem apontar para servidores de teste.

export class ProviderError extends Error {}

async function getJson(url: string, headers: Record<string, string>) {
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": "SistemaClinica", ...headers }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  } catch {
    throw new ProviderError("Não foi possível falar com o provedor agora. Tente de novo em instantes.");
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) throw new ProviderError("Chave recusada pelo provedor. Confira se copiou a chave inteira e se é do ambiente certo (testes ou produção).");
  if (!res.ok) throw new ProviderError(`O provedor recusou a consulta (HTTP ${res.status}).`);
  return json;
}

function asaasBase(environment: string) {
  return (
    process.env.PAYMENTS_ASAAS_URL || (environment === "SANDBOX" ? "https://api-sandbox.asaas.com" : "https://api.asaas.com")
  ).replace(/\/$/, "");
}

/** Confere a chave e devolve o nome da conta no provedor. */
export async function testProvider(provider: string, environment: string, apiKey: string): Promise<string> {
  if (provider === "ASAAS") {
    const sandboxKey = apiKey.includes("_hmlg_");
    if (sandboxKey !== (environment === "SANDBOX")) {
      throw new ProviderError(sandboxKey ? "Esta é uma chave do ambiente de testes (sandbox) do Asaas." : "Esta chave é de produção; escolha o ambiente Produção.");
    }
    const info = await getJson(`${asaasBase(environment)}/v3/myAccount/commercialInfo`, { access_token: apiKey });
    return String(info.companyName || info.name || "Conta Asaas");
  }
  if (provider === "MERCADO_PAGO") {
    const testToken = apiKey.startsWith("TEST-");
    if (testToken !== (environment === "SANDBOX")) {
      throw new ProviderError(testToken ? "Este é um token de testes do Mercado Pago; escolha o ambiente Testes." : "Este token é de produção; escolha o ambiente Produção.");
    }
    const base = (process.env.PAYMENTS_MP_URL || "https://api.mercadopago.com").replace(/\/$/, "");
    const me = await getJson(`${base}/users/me`, { Authorization: `Bearer ${apiKey}` });
    const name = [me.first_name, me.last_name].filter(Boolean).join(" ") || me.nickname;
    return String(name || "Conta Mercado Pago");
  }
  throw new ProviderError("Provedor desconhecido.");
}
