import type { RequestHandler } from "express";
import helmet from "helmet";

/**
 * Content-Security-Policy of the application (audit M-10). The same directives are
 * declared in vercel.json, maintained separately; tests/security-headers.test.ts checks both.
 * Google Fonts stays allowed; `'unsafe-inline'` styles are required by `motion`.
 * https://tonen.app serves the Tonen feedback bar (script, styles, fonts, API and websocket).
 */
export const CSP_DIRECTIVES: Record<string, string[]> = {
  "default-src": ["'self'"],
  "script-src": ["'self'", "https://tonen.app"],
  "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://tonen.app"],
  "font-src": ["'self'", "https://fonts.gstatic.com", "https://tonen.app"],
  "img-src": ["'self'", "data:"],
  "connect-src": ["'self'", "https://tonen.app", "wss://tonen.app"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
};

/** Disabled browser features, sent as Permissions-Policy. */
export const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=()";

/** Serializes CSP_DIRECTIVES as a Content-Security-Policy header value. */
export function cspHeaderValue(): string {
  return Object.entries(CSP_DIRECTIVES)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/**
 * Security headers for Express. The CSP is only sent in production: the Vite dev
 * middleware needs inline scripts and its HMR WebSocket. HSTS is production-only too.
 */
export function securityHeaders(isProduction: boolean): RequestHandler[] {
  return [
    helmet({
      contentSecurityPolicy: isProduction
        ? { useDefaults: false, directives: CSP_DIRECTIVES }
        : false,
      strictTransportSecurity: isProduction ? { maxAge: 63072000, includeSubDomains: true } : false,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      xFrameOptions: { action: "deny" },
      // Cross-origin isolation headers would block Google Fonts and the Vercel scripts.
      crossOriginEmbedderPolicy: false,
    }),
    (_req, res, next) => {
      res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
      next();
    },
  ];
}
