import { toVercelHandler } from "../../../lib/brvm/adapters.js";

/** Synchronizes dividend history for the requested BRVM symbol. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/sync-dividends/:symbol");

export const config = {
  maxDuration: 60,
};
