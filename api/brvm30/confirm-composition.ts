import { toVercelHandler } from "../../lib/brvm/adapters.js";

/** Activates a composition candidate; operator token (ADMIN_TOKEN) required. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/confirm-composition");

export const config = {
  maxDuration: 60,
};
