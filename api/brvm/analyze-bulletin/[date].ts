import { toVercelHandler } from "../../../lib/brvm/adapters.js";

/** Returns a cached or newly generated analysis for the requested BRVM bulletin. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm/analyze-bulletin/:date");

export const config = {
  maxDuration: 60,
};
