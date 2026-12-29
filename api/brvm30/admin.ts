import { toVercelGroupHandler } from "../../lib/brvm/adapters.js";

/** Operator routes sharing one function (corporate actions, journal, qualitative review). Behavior is declared in lib/brvm/routes.ts. */
export default toVercelGroupHandler("/api/brvm30/admin");

export const config = {
  maxDuration: 60,
};
