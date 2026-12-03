import { toVercelHandler } from "../../lib/brvm/adapters.js";

/** Adds or removes a corporate action (operator token). Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/corporate-actions");

export const config = {
  maxDuration: 60,
};
