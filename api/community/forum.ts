import { toVercelGroupHandler } from "../../lib/brvm/adapters.js";

/** Post and comment routes sharing one function. Behavior is declared in lib/brvm/routes.ts. */
export default toVercelGroupHandler("/api/community/forum");

export const config = {
  maxDuration: 60,
};
