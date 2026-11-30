import { toVercelHandler } from "../../../../lib/brvm/adapters.js";

/** Returns a cached, generated, or fallback description for a listed company. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/company-description/:symbol/:country");

export const config = {
  maxDuration: 60,
};
