/**
 * Diagnostic: compares the sectors scraped from brvm.org with the sectors of
 * data/brvm30-composition.json for every stock of the index.
 * Usage: npm run check:sectors
 */
import { fetchBRVMSectors } from "../lib/brvm/scrape.js";
import { DEFAULT_SYMBOL_SECTOR_MAP } from "../lib/brvm/constants.js";

const map = await fetchBRVMSectors();
let problems = 0;
for (const [symbol, coded] of Object.entries(DEFAULT_SYMBOL_SECTOR_MAP)) {
  const scraped = map[symbol];
  const status = !scraped ? "MISSING" : scraped === coded ? "OK" : "MISMATCH";
  if (status !== "OK") problems++;
  console.log(`${symbol}\tcoded=${coded}\tscraped=${scraped ?? "-"}\t${status}`);
}
console.log(`\n${Object.keys(DEFAULT_SYMBOL_SECTOR_MAP).length - problems} OK, ${problems} à vérifier`);
process.exitCode = problems ? 1 : 0;
