import { toVercelGroupHandler } from "../../lib/brvm/adapters.js";

/** Member account routes sharing one function (sign-in, profile). Behavior is declared in lib/brvm/routes.ts. */
export default toVercelGroupHandler("/api/community/account");

export const config = {
  maxDuration: 60,
};
