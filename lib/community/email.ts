import { CODE_MINUTES } from "./auth.js";
import type { EmailDelivery } from "./config.js";

const RESEND_URL = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 10_000;

/** Sends a sign-in code; throws when the message was not accepted for delivery. */
export async function sendSignInCode(delivery: EmailDelivery, to: string, code: string): Promise<void> {
  if (delivery.kind === "console") {
    console.log(`[local development] Sign-in code for ${to}: ${code}`);
    return;
  }
  const notice = `Il est valable ${CODE_MINUTES} minutes et ne sert qu'une fois. Ne le communiquez à personne.`;
  const ignore = "Si vous n'avez pas demandé ce code, ignorez ce message.";
  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${delivery.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: delivery.from,
      to: [to],
      subject: "Votre code de connexion à Suivi BRVM 30",
      text: `Votre code de connexion : ${code}\n\n${notice}\n\n${ignore}`,
      html:
        `<div lang="fr" style="font-family:sans-serif;color:#111"><p>Votre code de connexion à Suivi BRVM 30 :</p>` +
        `<p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p><p>${notice}</p><p>${ignore}</p></div>`,
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  // The response may repeat the address: only the status is reported.
  if (!response.ok) throw new Error(`Resend refused the sign-in e-mail (HTTP ${response.status}).`);
}
