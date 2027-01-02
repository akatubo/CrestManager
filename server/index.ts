import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes.js";
import { log } from "./log.js";
import { serveStatic } from "./static.js";
import { databaseError, pool } from "./db.js";

/** For logging: the database's own message, never the query values. */
const safeError = (err: unknown) => {
  const cause = databaseError(err);
  return cause ? `${cause.code ?? ""} ${cause.message}`.trim() : err;
};

export async function createApp() {
  const app = express();
  // Didit signs the exact bytes it sends, so those are kept for its one address.
  app.use(express.json({ verify: (req, _res, bytes) => { if (req.url?.startsWith("/api/didit/")) (req as Request & { rawBody?: Buffer }).rawBody = bytes; } }));
  app.use(express.urlencoded({ extended: false }));

  app.disable("x-powered-by");

  // Bodies are never logged: they can contain temporary passwords.
  app.use((req, res, next) => {
    const start = Date.now();
    const path = req.path;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.on("finish", () => {
      if (path.startsWith("/api")) {
        log(`${req.method} ${path} ${res.statusCode} in ${Date.now() - start}ms`);
      }
    });
    next();
  });

  // Registered before sessions so it can report a database outage.
  app.get("/api/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ok" });
    } catch (error) {
      console.error("Health check failed:", error);
      res.status(503).json({ status: "database unavailable" });
    }
  });

  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    // Internal details go to the log, not to the browser.
    if (status >= 500) console.error("Unhandled API error:", safeError(err));
    const message = status >= 500 ? "Internal Server Error" : err.message;

    if (res.headersSent) return;
    res.status(status).json({ message });
  });
  return { app, server };
}

async function start() {
  const { app, server } = await createApp();
  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  // (NODE_ENV is compiled in by `npm run build`, which drops Vite from the bundle.)
  if (process.env.NODE_ENV === "development") {
    const { setupVite } = await import("./vite.js");
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    ...(process.platform !== "win32" ? { reusePort: true } : {}),
  }, () => {
    log(`serving on port ${port}`);
  });
}

// Importing this module is intentionally side-effect free so Supertest (and
// the Vercel serverless entry point in api/index.ts) can use the real route
// stack without opening a production listener.
if (process.env.VITEST !== "true" && process.env.VERCEL !== "1") {
  void start();
}
