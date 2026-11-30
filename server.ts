import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { mountExpressRoutes } from "./lib/brvm/adapters.js";
import { warnIfRedisMissingInProduction } from "./lib/brvm/http.js";
import { securityHeaders } from "./lib/brvm/security-headers.js";

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const HOST = process.env.HOST || "127.0.0.1";
const TRUST_PROXY = Number(process.env.TRUST_PROXY ?? "0");

// Opt in only behind a trusted proxy that sanitizes X-Forwarded-For.
// REVERSE_PROXY=true confirms that deployment requirement; otherwise fail closed.
app.set("trust proxy",
  process.env.REVERSE_PROXY === "true" && Number.isSafeInteger(TRUST_PROXY) && TRUST_PROXY > 0
    ? TRUST_PROXY
    : false,
);

// Security headers (audit M-10); the same values are declared in vercel.json.
app.use(securityHeaders(process.env.NODE_ENV === "production"));

// Same routes, auth, rate limits and error format as the Vercel functions (lib/brvm/routes.ts).
// JSON bodies are parsed only by the routes that read one.
mountExpressRoutes(app, express.json());

async function startServer() {
  warnIfRedisMissingInProduction();
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
