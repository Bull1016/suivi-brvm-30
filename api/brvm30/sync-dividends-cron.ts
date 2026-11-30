import { toVercelHandler } from "../../lib/brvm/adapters.js";

/** Synchronizes the next dividend batch (authorized cron or manual call). Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/sync-dividends-cron");

export const config = {
  maxDuration: 60,
};
