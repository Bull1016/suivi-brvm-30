import { toVercelHandler } from "../../../lib/brvm/adapters.js";

/** Returns the admin journal of one stock (operator token). Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/audit/:symbol");

export const config = {
  maxDuration: 60,
};
