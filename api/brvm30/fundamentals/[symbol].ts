import { toVercelHandler } from "../../../lib/brvm/adapters.js";

/** Returns the fundamental analysis data of one BRVM 30 stock. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/fundamentals/:symbol");

export const config = {
  maxDuration: 60,
};
