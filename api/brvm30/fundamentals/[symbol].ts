import { toVercelHandler } from "../../../lib/brvm/adapters.js";

/** GET: fundamental analysis data of one stock; POST: operator manual entry. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/fundamentals/:symbol");

export const config = {
  maxDuration: 60,
};
