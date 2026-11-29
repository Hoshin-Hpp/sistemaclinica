import "server-only";
import { extractClinicInfo, type SiteSuggestions } from "./extract";
import { fetchSiteHtml } from "./fetch-site";

export { SiteFetchError, normalizeSiteUrl } from "./fetch-site";
export type { SiteSuggestions } from "./extract";

/** Lê o site e, se a página inicial não tiver o "sobre nós", tenta a página "sobre". */
export async function importFromSite(input: string): Promise<{ url: string; suggestions: SiteSuggestions }> {
  const { html, finalUrl } = await fetchSiteHtml(input);
  const suggestions = extractClinicInfo(html, finalUrl);
  if (suggestions.aboutPageUrl && (!suggestions.about || suggestions.about.source === "metatags")) {
    try {
      const about = await fetchSiteHtml(new URL(suggestions.aboutPageUrl));
      const extra = extractClinicInfo(about.html, about.finalUrl);
      if (extra.about && extra.about.source === "texto da página") suggestions.about = extra.about;
      for (const key of Object.keys(extra) as (keyof SiteSuggestions)[]) {
        if (suggestions[key] === undefined) (suggestions as Record<string, unknown>)[key] = extra[key];
      }
    } catch {
      // A página "sobre" é opcional.
    }
  }
  return { url: finalUrl, suggestions };
}
