import * as cheerio from "cheerio";

// Lê o HTML do site da clínica e sugere dados para a etapa 1 do setup.
// Cada sugestão traz a origem, para o gestor saber de onde veio antes de confirmar.

export type Source = "dados estruturados" | "metatags" | "link da página" | "texto da página";
export type Suggestion<T = string> = { value: T; source: Source };

export type Hours = { weekday: number; opensAt: string; closesAt: string };

export type SiteSuggestions = {
  name?: Suggestion;
  about?: Suggestion;
  phone?: Suggestion;
  whatsapp?: Suggestion;
  email?: Suggestion;
  instagram?: Suggestion;
  facebook?: Suggestion;
  logoUrl?: Suggestion;
  street?: Suggestion;
  number?: Suggestion;
  district?: Suggestion;
  city?: Suggestion;
  state?: Suggestion;
  zipCode?: Suggestion;
  hours?: Suggestion<Hours[]>;
  services?: Suggestion<string[]>;
  /** Link da página "sobre", quando a principal não traz o texto. */
  aboutPageUrl?: string;
};

type Json = Record<string, unknown>;

const BUSINESS_TYPES = /LocalBusiness|BeautySalon|HealthAndBeautyBusiness|DaySpa|MedicalBusiness|MedicalClinic|Dermatology|Organization|Physician|HairSalon|NailSalon/i;

const DAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  su: 0, mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6,
};

const clean = (text: string | undefined | null) => (text ?? "").replace(/\s+/g, " ").trim();
const str = (v: unknown) => (typeof v === "string" ? clean(v) : undefined);
const time = (v: string) => {
  const m = v.match(/(\d{1,2}):(\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : undefined;
};

function absolute(href: string | undefined, base: string) {
  if (!href) return undefined;
  try {
    return new URL(href, base).toString();
  } catch {
    return undefined;
  }
}

/** Formata um telefone brasileiro: (11) 98765-4321. */
export function formatPhone(raw: string) {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return raw.trim();
}

function jsonLdBlocks($: cheerio.CheerioAPI): Json[] {
  const out: Json[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node && typeof node === "object") {
      const obj = node as Json;
      out.push(obj);
      if (obj["@graph"]) visit(obj["@graph"]);
    }
  };
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      visit(JSON.parse($(el).text()));
    } catch {
      // JSON-LD inválido: ignora.
    }
  });
  return out;
}

function typeOf(obj: Json) {
  const t = obj["@type"];
  return Array.isArray(t) ? t.join(" ") : String(t ?? "");
}

function dayNumbers(v: unknown): number[] {
  const list = Array.isArray(v) ? v : [v];
  return list
    .map((d) => String(d ?? "").split("/").pop()!.toLowerCase())
    .map((d) => DAYS[d])
    .filter((d): d is number => d !== undefined);
}

/** "Mo-Fr 09:00-19:00" (formato openingHours do schema.org). */
function parseOpeningHoursText(text: string): Hours[] {
  const result: Hours[] = [];
  for (const part of text.split(/[,;]/)) {
    const m = part.trim().match(/^([A-Za-z]{2})(?:-([A-Za-z]{2}))?\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/);
    if (!m) continue;
    const from = DAYS[m[1].toLowerCase()];
    const to = m[2] ? DAYS[m[2].toLowerCase()] : from;
    if (from === undefined || to === undefined) continue;
    for (let d = from; d <= to; d++) result.push({ weekday: d, opensAt: time(m[3])!, closesAt: time(m[4])! });
  }
  return result;
}

function hoursFromJsonLd(biz: Json): Hours[] {
  const result: Hours[] = [];
  const specs = biz.openingHoursSpecification;
  for (const spec of (Array.isArray(specs) ? specs : specs ? [specs] : []) as Json[]) {
    const opens = time(String(spec.opens ?? ""));
    const closes = time(String(spec.closes ?? ""));
    if (!opens || !closes) continue;
    for (const weekday of dayNumbers(spec.dayOfWeek)) result.push({ weekday, opensAt: opens, closesAt: closes });
  }
  const text = biz.openingHours;
  for (const t of Array.isArray(text) ? text : text ? [text] : []) result.push(...parseOpeningHoursText(String(t)));
  // Um registro por dia da semana, em ordem.
  const byDay = new Map(result.map((h) => [h.weekday, h]));
  return [...byDay.values()].sort((a, b) => a.weekday - b.weekday);
}

export function extractClinicInfo(html: string, pageUrl: string): SiteSuggestions {
  const $ = cheerio.load(html);
  const s: SiteSuggestions = {};
  const set = <K extends keyof SiteSuggestions>(key: K, value: SiteSuggestions[K]) => {
    if (s[key] === undefined && value !== undefined) s[key] = value;
  };
  const sd = <T,>(value: T | undefined): Suggestion<T> | undefined =>
    value === undefined || value === "" ? undefined : { value, source: "dados estruturados" };

  // 1. Dados estruturados (JSON-LD): a fonte mais confiável.
  const blocks = jsonLdBlocks($);
  const biz =
    blocks.find((b) => /LocalBusiness|BeautySalon|HealthAndBeauty|DaySpa|Medical|Salon|Dermatology|Physician/i.test(typeOf(b))) ??
    blocks.find((b) => BUSINESS_TYPES.test(typeOf(b)));
  if (biz) {
    set("name", sd(str(biz.name)));
    set("about", sd(str(biz.description)));
    const tel = str(biz.telephone);
    set("phone", sd(tel ? formatPhone(tel) : undefined));
    set("email", sd(str(biz.email)?.replace(/^mailto:/i, "")));
    const logo = biz.logo;
    set("logoUrl", sd(absolute(typeof logo === "object" && logo ? str((logo as Json).url) : str(logo), pageUrl)));
    const addr = (Array.isArray(biz.address) ? biz.address[0] : biz.address) as Json | string | undefined;
    if (addr && typeof addr === "object") {
      const streetLine = str(addr.streetAddress);
      if (streetLine) {
        const m = streetLine.match(/^(.*?)[,\s]+(?:n[º°o.]?\s*)?(\d+[A-Za-z]?)\b(.*)$/i);
        set("street", sd(m ? clean(m[1]) : streetLine));
        set("number", sd(m ? m[2] : undefined));
      }
      set("district", sd(str(addr.addressNeighborhood)));
      set("city", sd(str(addr.addressLocality)));
      const uf = str(addr.addressRegion);
      set("state", sd(uf && uf.length === 2 ? uf.toUpperCase() : undefined));
      set("zipCode", sd(str(addr.postalCode)));
    }
    const hours = hoursFromJsonLd(biz);
    if (hours.length) set("hours", sd(hours));
    for (const link of (Array.isArray(biz.sameAs) ? biz.sameAs : [biz.sameAs]).map((l) => String(l ?? ""))) {
      if (/instagram\.com/i.test(link)) set("instagram", sd(link));
      if (/facebook\.com/i.test(link)) set("facebook", sd(link));
    }
  }

  // 2. Metatags.
  const meta = (sel: string) => clean($(sel).attr("content"));
  const siteName = meta('meta[property="og:site_name"]') || clean($("title").first().text()).split(/\s[|\-–—]\s/)[0];
  if (siteName) set("name", { value: siteName, source: "metatags" });
  const desc = meta('meta[name="description"]') || meta('meta[property="og:description"]');
  if (desc) set("about", { value: desc, source: "metatags" });

  // 3. Links da página.
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href")!.trim();
    const wa = href.match(/(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=|whatsapp:\/\/send\?phone=)\+?(\d{10,13})/i);
    if (wa) set("whatsapp", { value: formatPhone(wa[1]), source: "link da página" });
    if (/^tel:/i.test(href)) set("phone", { value: formatPhone(href.slice(4)), source: "link da página" });
    if (/^mailto:/i.test(href)) set("email", { value: href.slice(7).split("?")[0], source: "link da página" });
    if (/instagram\.com\/[^/?#]+/i.test(href)) set("instagram", { value: absolute(href, pageUrl)!, source: "link da página" });
    if (/facebook\.com\/[^/?#]+/i.test(href) && !/sharer/i.test(href)) set("facebook", { value: absolute(href, pageUrl)!, source: "link da página" });
    if (!s.aboutPageUrl && /sobre|quem-somos|about/i.test(href)) {
      const url = absolute(href, pageUrl);
      if (url && new URL(url).origin === new URL(pageUrl).origin && url !== pageUrl) s.aboutPageUrl = url;
    }
  });
  const logoImg = $('img[src*="logo" i], img[alt*="logo" i], img[class*="logo" i], img[id*="logo" i]').first().attr("src");
  if (logoImg) set("logoUrl", { value: absolute(logoImg, pageUrl)!, source: "link da página" });

  // 4. Texto da página.
  const aboutSection = $('[id*="sobre" i], [class*="sobre" i], [id*="about" i], [id*="quem-somos" i], [class*="quem-somos" i]')
    .first()
    .find("p")
    .map((_, el) => clean($(el).text()))
    .get()
    .filter(Boolean)
    .join(" ");
  if (aboutSection.length > 40) {
    // O texto da seção "sobre" é mais completo que a metatag: tem prioridade sobre ela.
    if (!s.about || s.about.source === "metatags") s.about = { value: aboutSection.slice(0, 1200), source: "texto da página" };
  }

  const bodyText = clean($("body").text());
  if (!s.zipCode) {
    const cep = bodyText.match(/\b(\d{5})-?(\d{3})\b/);
    if (cep && /cep|endere|rua|av\./i.test(bodyText)) set("zipCode", { value: `${cep[1]}-${cep[2]}`, source: "texto da página" });
  }
  if (!s.email) {
    const mail = bodyText.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
    if (mail) set("email", { value: mail[0], source: "texto da página" });
  }

  const services = new Set<string>();
  $('[id*="servic" i], [class*="servic" i], [id*="tratament" i], [class*="tratament" i], [id*="procediment" i], [class*="procediment" i]')
    .find("h2, h3, h4, li")
    .each((_, el) => {
      const t = clean($(el).text());
      if (t.length >= 3 && t.length <= 60 && !/^(nossos )?servi[çc]os$/i.test(t)) services.add(t);
    });
  if (services.size) set("services", { value: [...services].slice(0, 40), source: "texto da página" });

  return s;
}
