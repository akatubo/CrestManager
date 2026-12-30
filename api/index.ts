import type { IncomingMessage, ServerResponse } from "http";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let appPromise: Promise<Handler> | undefined;

// Imported lazily so that a missing setting (DATABASE_URL, SESSION_SECRET) is
// reported in the logs and answered with a clear error, rather than crashing
// the function before it can respond.
async function loadApp(): Promise<Handler> {
  const { createApp } = await import("../server/index.js");
  return (await createApp()).app;
}

/** Vercel Node function entry point — an Express app is itself a valid (req, res) handler. */
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    appPromise ??= loadApp();
    (await appPromise)(req, res);
  } catch (error) {
    appPromise = undefined;
    console.error("CrestManager API failed to start:", error);
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "The service is not available. Check the deployment logs and settings." }));
  }
}
