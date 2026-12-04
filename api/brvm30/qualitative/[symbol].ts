import { toVercelHandler } from "../../../lib/brvm/adapters.js";

/** GET: AI qualitative proposal and published profile; POST: generate, validate or reject (operator token). Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/qualitative/:symbol");

export const config = {
  maxDuration: 60,
};
