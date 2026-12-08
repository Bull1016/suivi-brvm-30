import { toVercelHandler } from "../../lib/brvm/adapters.js";

/** Returns the current BRVM stock state and synchronization metadata. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelHandler("/api/brvm30/stocks");

export const config = {
  maxDuration: 60,
};
