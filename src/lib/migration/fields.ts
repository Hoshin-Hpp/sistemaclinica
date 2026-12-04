// Campos de cada tipo de planilha da migração (etapa 9 do setup), com a ligação
// automática das colunas e a validação de cada linha. Sem dependências de servidor.
import { isValidCpf, onlyDigits, parseMoney, UFS } from "../br";

export const IMPORT_KINDS = ["CLIENTS", "SERVICES", "PROFESSIONALS"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export const KIND_LABELS: Record<ImportKind, string> = {
  CLIENTS: "Clientes",
  SERVICES: "Serviços",
  PROFESSIONALS: "Profissionais",
};

/** Nome do tipo na URL do modelo para baixar. */
export const KIND_SLUGS: Record<ImportKind, string> = { CLIENTS: "clientes", SERVICES: "servicos", PROFESSIONALS: "profissionais" };

export type FieldDef = {
  key: string;
  label: string;
  required?: boolean;
  /** Nomes de coluna comuns nas planilhas das clínicas, já sem acento e em minúsculas. */
  synonyms: string[];
  example: string;
};

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  CLIENTS: [
    { key: "name", label: "Nome", required: true, synonyms: ["nome", "nome completo", "cliente", "paciente", "nome do cliente", "nome da cliente", "nome do paciente"], example: "Maria Aparecida Souza" },
    { key: "cpf", label: "CPF", synonyms: ["cpf", "documento", "cpf do cliente"], example: "529.982.247-25" },
    { key: "birthDate", label: "Data de nascimento", synonyms: ["nascimento", "data de nascimento", "data nascimento", "dt nascimento", "aniversario", "data de aniversario", "nasc"], example: "15/03/1988" },
    { key: "phone", label: "Telefone / WhatsApp", synonyms: ["telefone", "celular", "whatsapp", "fone", "tel", "contato", "telefone celular", "whats"], example: "(11) 98765-4321" },
    { key: "email", label: "E-mail", synonyms: ["email", "e-mail", "e mail", "correio eletronico"], example: "maria@exemplo.com" },
    { key: "zipCode", label: "CEP", synonyms: ["cep"], example: "01310-100" },
    { key: "street", label: "Endereço (rua)", synonyms: ["endereco", "rua", "logradouro", "avenida"], example: "Av. Paulista" },
    { key: "number", label: "Número", synonyms: ["numero", "n", "no", "nº"], example: "1000" },
    { key: "district", label: "Bairro", synonyms: ["bairro"], example: "Bela Vista" },
    { key: "city", label: "Cidade", synonyms: ["cidade", "municipio"], example: "São Paulo" },
    { key: "state", label: "UF", synonyms: ["uf", "estado"], example: "SP" },
    { key: "source", label: "Como conheceu", synonyms: ["origem", "como conheceu", "indicacao", "canal", "fonte"], example: "Instagram" },
    { key: "notes", label: "Observações", synonyms: ["observacoes", "observacao", "obs", "anotacoes", "notas"], example: "Prefere horários de manhã" },
  ],
  SERVICES: [
    { key: "name", label: "Nome do serviço", required: true, synonyms: ["servico", "nome", "nome do servico", "procedimento", "tratamento"], example: "Limpeza de pele" },
    { key: "category", label: "Categoria", synonyms: ["categoria", "tipo", "grupo", "area"], example: "Facial" },
    { key: "durationMin", label: "Duração", required: true, synonyms: ["duracao", "tempo", "duracao (min)", "duracao min", "minutos", "tempo de atendimento"], example: "1h30" },
    { key: "price", label: "Preço", required: true, synonyms: ["preco", "valor", "preco (r$)", "valor (r$)", "preco r$", "valor r$"], example: "180,00" },
    { key: "prepMin", label: "Preparo da sala", synonyms: ["preparo", "intervalo", "preparo da sala", "limpeza da sala"], example: "15" },
    { key: "description", label: "Descrição", synonyms: ["descricao", "detalhes", "observacoes", "obs"], example: "Extração, máscara e hidratação" },
  ],
  PROFESSIONALS: [
    { key: "name", label: "Nome", required: true, synonyms: ["nome", "profissional", "nome completo", "colaborador", "funcionario"], example: "Daniela Lima" },
    { key: "email", label: "E-mail", synonyms: ["email", "e-mail", "e mail"], example: "daniela@exemplo.com" },
    { key: "phone", label: "Telefone", synonyms: ["telefone", "celular", "whatsapp", "fone", "tel"], example: "(11) 91234-5678" },
    { key: "cpf", label: "CPF", synonyms: ["cpf", "documento"], example: "390.533.447-05" },
    { key: "birthDate", label: "Data de nascimento", synonyms: ["nascimento", "data de nascimento", "data nascimento", "aniversario"], example: "02/07/1992" },
    { key: "registry", label: "Registro de classe", synonyms: ["registro", "conselho", "crbm", "crm", "coren", "registro profissional", "registro de classe"], example: "CRBM-SP 12345" },
    { key: "specialties", label: "Especialidades", synonyms: ["especialidades", "especialidade", "area", "areas", "funcao", "cargo"], example: "Facial, Laser" },
  ],
};

/** "Data de Nascimento:" → "data de nascimento" */
export function normalizeHeader(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[:*_.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Liga cada campo à coluna da planilha com o nome mais parecido. Cada coluna é usada uma vez só. */
export function guessMapping(kind: ImportKind, headers: string[]): Record<string, number> {
  const norm = headers.map(normalizeHeader);
  const used = new Set<number>();
  const mapping: Record<string, number> = {};
  // Primeiro os nomes exatos, depois os que começam com o sinônimo.
  for (const pass of ["exact", "prefix"] as const) {
    for (const field of FIELDS[kind]) {
      if (field.key in mapping) continue;
      const idx = norm.findIndex((h, i) => {
        if (used.has(i) || !h) return false;
        return field.synonyms.some((s) => (pass === "exact" ? h === s || h === normalizeHeader(field.label) : s.length > 3 && h.startsWith(s + " ")));
      });
      if (idx >= 0) {
        mapping[field.key] = idx;
        used.add(idx);
      }
    }
  }
  return mapping;
}

/** Datas: "15/03/1988", "15-03-88", "1988-03-15" ou número de série do Excel. */
export function parseDate(value: string): Date | null {
  const t = value.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  let match = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (match) {
    d = Number(match[1]);
    m = Number(match[2]);
    y = Number(match[3]);
    if (match[3].length === 2) y += y > (new Date().getFullYear() % 100) ? 1900 : 2000;
  } else if ((match = t.match(/^(\d{4})-(\d{2})-(\d{2})/))) {
    y = Number(match[1]);
    m = Number(match[2]);
    d = Number(match[3]);
  } else if (/^\d{4,5}(\.\d+)?$/.test(t)) {
    // Série do Excel: dias desde 30/12/1899.
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000);
    y = date.getUTCFullYear();
    m = date.getUTCMonth() + 1;
    d = date.getUTCDate();
  } else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (y < 1900 || date.getTime() > Date.now()) return null;
  return date;
}

/** Telefone com DDD, só dígitos; aceita +55 na frente. Nulo se não tiver 10 ou 11 dígitos. */
export function parsePhone(value: string): string | null {
  let d = onlyDigits(value);
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  if (d.length > 11 && d.startsWith("0")) d = d.replace(/^0+/, "");
  return d.length === 10 || d.length === 11 ? d : null;
}

/** "90", "90 min", "1h30", "1:30", "1h" ou "1,5h" → minutos. */
export function parseDuration(value: string): number | null {
  const t = value.toLowerCase().replace(/\s/g, "").replace(/minutos?|mins?$/, "");
  if (!t) return null;
  let match;
  if ((match = t.match(/^(\d+)$/))) return Number(match[1]);
  if ((match = t.match(/^(\d+)(?:h|:)(\d{1,2})?$/))) return Number(match[1]) * 60 + Number(match[2] ?? 0);
  if ((match = t.match(/^(\d+)[,.](\d+)h$/))) return Math.round(Number(`${match[1]}.${match[2]}`) * 60);
  return null;
}

const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ClientRow = {
  name: string;
  cpf: string | null;
  birthDate: Date | null;
  phone: string | null;
  email: string | null;
  zipCode: string | null;
  street: string | null;
  number: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  source: string | null;
  notes: string | null;
};
export type ServiceRow = { name: string; category: string | null; durationMin: number; price: number; prepMin: number; description: string | null };
export type ProfessionalRow = {
  name: string;
  email: string | null;
  phone: string | null;
  cpf: string | null;
  birthDate: Date | null;
  registry: string | null;
  specialties: string[];
};

type Result<T> = { data: T; errors?: undefined } | { data?: undefined; errors: string[] };

/** Valores da linha já ligados aos campos (vazio quando a coluna não foi ligada). */
export function pick(row: string[], mapping: Record<string, number>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, idx] of Object.entries(mapping)) out[key] = (row[idx] ?? "").trim();
  return out;
}

const text = (v: string | undefined, max = 200) => (v ? v.replace(/\s+/g, " ").trim().slice(0, max) || null : null);

function common(v: Record<string, string>, errors: string[]) {
  const name = text(v.name, 120);
  if (!name || name.length < 2) errors.push("Nome vazio.");
  let cpf: string | null = null;
  if (v.cpf) {
    if (isValidCpf(v.cpf)) cpf = onlyDigits(v.cpf);
    else errors.push(`CPF inválido (${v.cpf}).`);
  }
  let birthDate: Date | null = null;
  if (v.birthDate) {
    birthDate = parseDate(v.birthDate);
    if (!birthDate) errors.push(`Data de nascimento não reconhecida (${v.birthDate}). Use dd/mm/aaaa.`);
  }
  let phone: string | null = null;
  if (v.phone) {
    phone = parsePhone(v.phone);
    if (!phone) errors.push(`Telefone precisa de DDD e 8 ou 9 dígitos (${v.phone}).`);
  }
  let mail: string | null = null;
  if (v.email) {
    mail = v.email.trim().toLowerCase();
    if (!email.test(mail)) errors.push(`E-mail inválido (${v.email}).`);
  }
  return { name: name ?? "", cpf, birthDate, phone, email: mail };
}

export function parseClientRow(v: Record<string, string>): Result<ClientRow> {
  const errors: string[] = [];
  const base = common(v, errors);
  let zipCode: string | null = null;
  if (v.zipCode) {
    zipCode = onlyDigits(v.zipCode).padStart(8, "0");
    if (zipCode.length !== 8) errors.push(`CEP inválido (${v.zipCode}).`);
  }
  let state: string | null = null;
  if (v.state) {
    state = v.state.trim().toUpperCase();
    if (!(UFS as readonly string[]).includes(state)) errors.push(`UF inválida (${v.state}).`);
  }
  if (errors.length) return { errors };
  return {
    data: {
      ...base,
      zipCode,
      street: text(v.street),
      number: text(v.number, 20),
      district: text(v.district, 80),
      city: text(v.city, 80),
      state,
      source: text(v.source, 80),
      notes: v.notes ? v.notes.trim().slice(0, 2000) : null,
    },
  };
}

export function parseServiceRow(v: Record<string, string>): Result<ServiceRow> {
  const errors: string[] = [];
  const name = text(v.name, 120);
  if (!name || name.length < 2) errors.push("Nome do serviço vazio.");
  const durationMin = parseDuration(v.durationMin ?? "");
  if (!durationMin || durationMin < 5 || durationMin > 600) errors.push(`Duração não reconhecida (${v.durationMin || "vazia"}). Use minutos ou 1h30.`);
  const price = parseMoney(v.price ?? "");
  if (price === null || price <= 0) errors.push(`Preço inválido (${v.price || "vazio"}).`);
  let prepMin = 0;
  if (v.prepMin) {
    const p = parseDuration(v.prepMin);
    if (p === null || p > 120) errors.push(`Preparo da sala inválido (${v.prepMin}).`);
    else prepMin = p;
  }
  if (errors.length) return { errors };
  return { data: { name: name!, category: text(v.category, 60), durationMin: durationMin!, price: price!, prepMin, description: v.description ? v.description.trim().slice(0, 1000) : null } };
}

export function parseProfessionalRow(v: Record<string, string>): Result<ProfessionalRow> {
  const errors: string[] = [];
  const base = common(v, errors);
  if (errors.length) return { errors };
  const specialties = (v.specialties ?? "")
    .split(/[,;/|]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 10);
  return { data: { ...base, registry: text(v.registry, 60), specialties } };
}
