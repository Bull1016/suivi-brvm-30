import { toVercelHandler } from "../../lib/brvm/adapters.js";

/** Synchronizes quotations: GET for the authorized cron, POST for the "Actualiser" button. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/sync");

export const config = {
  maxDuration: 60,
};
