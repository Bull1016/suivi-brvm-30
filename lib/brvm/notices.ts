/**
 * Passages of the bulletin analyses (BOC) that name a stock. Pure functions: they read
 * Markdown already written and cached, and never call an AI model.
 */

/** Countries that may end a company name ("Sonatel Sénégal"), normalized. */
const COUNTRY_SUFFIXES = ["cote d ivoire", "senegal", "burkina faso", "togo", "benin", "mali", "niger", "ci"];

/** Passages kept per bulletin, so that one stock never fills the page. */
const MAX_PASSAGES = 6;

/** Sections of a bulletin analysis that carry announcements; quotes and volumes are left out. */
const NOTICE_HEADING = /dividende|operation|avis|annonce|saillant|evenement/;

/** Lower case, without accents, punctuation turned into spaces. */
function normalize(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Normalized name without its trailing country. */
function withoutCountry(name: string): string {
  const suffix = COUNTRY_SUFFIXES.find((country) => name.endsWith(` ${country}`));
  return suffix ? name.slice(0, -suffix.length - 1) : name;
}

/**
 * Expressions that name a stock without ambiguity: its symbol, its name, its usual acronym
 * ("SAFCA"), and its name without the country unless another stock shares it ("Bank Of Africa").
 */
export function stockAliases(stock: { symbol: string; name: string }, all: readonly { symbol: string; name: string }[]): string[] {
  const [, main, extra] = stock.name.match(/^([^(]*)(?:\((.*)\))?/)!;
  const full = normalize(main);
  const short = withoutCountry(full);
  const isShared = all.some((s) => s.symbol !== stock.symbol && ` ${normalize(s.name)} `.includes(` ${short} `));
  const acronym = extra && !/^ex\b/i.test(extra) ? withoutCountry(normalize(extra)) : null;
  return [...new Set([normalize(stock.symbol), full, ...(isShared ? [] : [short]), ...(acronym ? [acronym] : [])])];
}

/** Lines of the announcement sections of a Markdown analysis that contain one of the aliases. */
export function extractPassages(markdown: string, aliases: readonly string[]): string[] {
  const passages: string[] = [];
  let isNotice = false;
  for (const line of markdown.split(/\r?\n/)) {
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      isNotice = NOTICE_HEADING.test(normalize(heading[1]));
      continue;
    }
    if (!isNotice) continue;
    const words = ` ${normalize(line)} `;
    if (!aliases.some((alias) => words.includes(` ${alias} `))) continue;
    const text = line
      .replace(/^\s*(?:[-*+]|\d+\.)\s+/, "")
      .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
      .replace(/\s*\|\s*/g, " · ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`]/g, "")
      .trim();
    if (text) passages.push(text);
    if (passages.length === MAX_PASSAGES) break;
  }
  return passages;
}
