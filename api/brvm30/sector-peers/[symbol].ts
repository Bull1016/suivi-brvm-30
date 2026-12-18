import { toVercelHandler } from "../../../lib/brvm/adapters.js";

/** GET: the stocks of the same sector with their PER and beta. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/sector-peers/:symbol");

export const config = {
  maxDuration: 60,
};
