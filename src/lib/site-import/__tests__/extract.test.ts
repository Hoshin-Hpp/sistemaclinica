import { describe, expect, it } from "vitest";
import { extractClinicInfo, formatPhone } from "../extract";

const COM_JSONLD = `<!doctype html><html><head>
<title>Bella Pele | Estética avançada</title>
<meta name="description" content="Clínica de estética em Campinas.">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Site"},
{"@type":"BeautySalon","name":"Clínica Bella Pele","telephone":"+55 19 3232-1010","email":"contato@bellapele.com.br",
"logo":{"@type":"ImageObject","url":"/img/logo.png"},
"address":{"@type":"PostalAddress","streetAddress":"Rua das Flores, 120","addressLocality":"Campinas","addressRegion":"SP","postalCode":"13010-100"},
"openingHoursSpecification":[{"dayOfWeek":["Monday","Tuesday","Wednesday","Thursday","Friday"],"opens":"09:00","closes":"19:00"},
{"dayOfWeek":"https://schema.org/Saturday","opens":"9:00","closes":"13:00"}],
"sameAs":["https://instagram.com/bellapele"]}]}</script>
</head><body>
<a href="https://wa.me/5519998887777">WhatsApp</a>
<section id="servicos"><h2>Nossos serviços</h2><ul><li>Limpeza de pele</li><li>Depilação a laser</li><li>Botox</li></ul></section>
<a href="/sobre-nos">Sobre</a>
</body></html>`;

const SEM_JSONLD = `<html><head><meta property="og:site_name" content="Estética Lumi"></head><body>
<header><img src="/assets/lumi-logo.svg" alt="Logo Lumi"></header>
<section class="quem-somos"><p>Somos uma clínica dedicada ao cuidado da pele há mais de 10 anos, com equipe especializada.</p></section>
<footer>Av. Brasil, 500 - Centro - CEP 01000-000 · <a href="tel:1133334444">(11) 3333-4444</a> · lumi@estetica.com
<a href="https://www.facebook.com/esteticalumi">Facebook</a><a href="https://www.facebook.com/sharer.php?u=x">compartilhar</a></footer>
</body></html>`;

describe("importação de dados do site", () => {
  it("lê dados estruturados (JSON-LD) e links", () => {
    const s = extractClinicInfo(COM_JSONLD, "https://bellapele.com.br/");
    expect(s.name).toEqual({ value: "Clínica Bella Pele", source: "dados estruturados" });
    expect(s.phone?.value).toBe("(19) 3232-1010");
    expect(s.whatsapp).toEqual({ value: "(19) 99888-7777", source: "link da página" });
    expect(s.email?.value).toBe("contato@bellapele.com.br");
    expect(s.logoUrl?.value).toBe("https://bellapele.com.br/img/logo.png");
    expect(s.street?.value).toBe("Rua das Flores");
    expect(s.number?.value).toBe("120");
    expect(s.city?.value).toBe("Campinas");
    expect(s.state?.value).toBe("SP");
    expect(s.zipCode?.value).toBe("13010-100");
    expect(s.instagram?.value).toBe("https://instagram.com/bellapele");
    expect(s.hours?.value).toEqual([
      { weekday: 1, opensAt: "09:00", closesAt: "19:00" },
      { weekday: 2, opensAt: "09:00", closesAt: "19:00" },
      { weekday: 3, opensAt: "09:00", closesAt: "19:00" },
      { weekday: 4, opensAt: "09:00", closesAt: "19:00" },
      { weekday: 5, opensAt: "09:00", closesAt: "19:00" },
      { weekday: 6, opensAt: "09:00", closesAt: "13:00" },
    ]);
    expect(s.services?.value).toEqual(["Limpeza de pele", "Depilação a laser", "Botox"]);
    expect(s.aboutPageUrl).toBe("https://bellapele.com.br/sobre-nos");
  });

  it("usa metatags e o texto da página quando não há dados estruturados", () => {
    const s = extractClinicInfo(SEM_JSONLD, "https://lumi.com.br");
    expect(s.name).toEqual({ value: "Estética Lumi", source: "metatags" });
    expect(s.about?.source).toBe("texto da página");
    expect(s.about?.value).toMatch(/^Somos uma clínica/);
    expect(s.phone?.value).toBe("(11) 3333-4444");
    expect(s.email?.value).toBe("lumi@estetica.com");
    expect(s.zipCode?.value).toBe("01000-000");
    expect(s.logoUrl?.value).toBe("https://lumi.com.br/assets/lumi-logo.svg");
    expect(s.facebook?.value).toBe("https://www.facebook.com/esteticalumi");
  });

  it("aceita openingHours em texto", () => {
    const html = `<script type="application/ld+json">{"@type":"DaySpa","name":"Spa","openingHours":"Mo-We 10:00-18:00, Sa 08:00-12:00"}</script>`;
    expect(extractClinicInfo(html, "https://x.com").hours?.value.map((h) => h.weekday)).toEqual([1, 2, 3, 6]);
  });

  it("formata telefones brasileiros", () => {
    expect(formatPhone("+55 (11) 98765-4321")).toBe("(11) 98765-4321");
    expect(formatPhone("011 3333 4444")).toBe("(11) 3333-4444");
  });
});
