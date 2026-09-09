import type { IncomingMessage, ServerResponse } from "http";
import { createApp } from "../server/index";

let appPromise: ReturnType<typeof createApp> | undefined;

/** Vercel Node function entry point — an Express app is itself a valid (req, res) handler. */
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!appPromise) {
    appPromise = createApp();
  }
  const { app } = await appPromise;
  app(req, res);
}
