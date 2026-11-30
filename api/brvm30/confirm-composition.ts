import type { VercelRequest, VercelResponse } from "@vercel/node";
import { checkConfirmRateLimit, isAdminAuthorized } from "../../lib/brvm/http.js";
import { confirmComposition } from "../../lib/brvm/service.js";

/**
 * Activates a composition candidate extracted from an official avis.
 * Never triggered by the public "Actualiser" button: it requires the ADMIN_TOKEN
 * operator token (distinct from CRON_SECRET) and is rate limited against guessing.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Méthode non autorisée." });
  }

  const platformIp = req.headers["x-vercel-forwarded-for"];
  const callerIp = (Array.isArray(platformIp) ? platformIp[0] : platformIp) || req.socket.remoteAddress;
  if (!(await checkConfirmRateLimit(callerIp))) {
    return res.status(429).json({ success: false, message: "Trop de tentatives. Réessayez dans 15 minutes." });
  }

  if (!isAdminAuthorized(req)) {
    console.warn("Composition confirmation unauthorized: invalid operator token.");
    return res.status(401).json({ success: false, message: "Non autorisé. Jeton opérateur invalide." });
  }

  const rawId = req.body?.id;
  const id = typeof rawId === "string" ? rawId.trim() : "";

  try {
    const result = await confirmComposition(id);
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error("Composition confirmation error:", error);
    return res.status(500).json({ success: false, message: "Erreur lors de la confirmation de la composition." });
  }
}

export const config = {
  maxDuration: 60,
};
