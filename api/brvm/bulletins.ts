import { toVercelHandler } from "../../lib/brvm/adapters.js";

/** Returns the latest official BRVM bulletins discovered on the exchange website. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm/bulletins");

export const config = {
  maxDuration: 60,
};
