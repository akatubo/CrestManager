import type { Express, Request, RequestHandler, Response } from "express";
import multer from "multer";
import { z } from "zod";
import * as applications from "./applications.js";
import { isFromDidit } from "./didit.js";
import { FinanceError } from "./finance.js";
import { forOwnersAndManagers, handle } from "./finance-routes.js";
import { allowAttempt } from "./throttle.js";
import { detectImage, isPdf } from "./uploads.js";
import { CHECKS, draftSchema, FILE_KINDS, ID_FILES, MAX_FILE_BYTES, SOURCES, type CheckKind, type FileKind } from "../shared/application.js";
import { calendarDateSchema, optionalNonNegativeMoneySchema, positiveMoneySchema, rentTermsSchema } from "../shared/schema.js";
import { lagosDate } from "../shared/rent.js";

const keys = <T extends string>(record: Record<T, string>) => Object.keys(record) as [T, ...T[]];
const blank = (value: unknown) => (value === "" ? undefined : value);
const inviteSchema = rentTermsSchema.extend({
  name: z.string().trim().min(1, "Enter their name").max(200), email: z.string().trim().email("Enter a full email address").max(200), phone: z.string().trim().max(30).nullish(),
  unitId: z.string().min(1, "Choose a unit"), leaseStart: calendarDateSchema, leaseEnd: z.preprocess(blank, calendarDateSchema.nullish()), rentAmount: positiveMoneySchema, depositAmount: optionalNonNegativeMoneySchema,
});
const note = z.string().trim().max(1000);
const checkSchema = z.object({
  kind: z.enum(keys(CHECKS)), passed: z.boolean(), note: note.optional(),
  contact: z.object({
    spokeTo: z.string().trim().min(1, "Say who you spoke to").max(200), contact: z.string().trim().min(1, "Enter the number or email you used").max(200),
    source: z.enum(keys(SOURCES), { message: "Say where you found their contact details" }), date: calendarDateSchema.refine((date) => date <= lagosDate(), "This date is in the future"),
  }).optional(),
});
const moreSchema = z.object({ parts: z.array(z.enum(keys(CHECKS))).max(3).transform((parts) => Array.from(new Set(parts))), note: note.min(5, "Say what they need to change") });
const HOUR = 3600;

/** Documents are only ever shown to the people checking them, and never kept by the browser. */
function sendFile(res: Response, file: { kind: FileKind; contentType: string; data: Buffer }) {
  const pdf = file.contentType === "application/pdf";
  res.set({ "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Disposition": `${pdf ? "attachment" : "inline"}; filename="${file.kind}${pdf ? ".pdf" : ""}"` });
  res.type(file.contentType).send(file.data);
}

export function registerApplicationRoutes(app: Express) {
  const guard = forOwnersAndManagers;
  const limited = (scope: string, subject: (req: Request) => string, max: number): RequestHandler => async (req, res, next) => {
    try { if (await allowAttempt(res, { scope, subject: subject(req), max, windowSeconds: HOUR })) next(); } catch (error) { next(error); }
  };
  app.get("/api/applications", guard, handle((_req, user) => applications.list(user)));
  app.post("/api/applications", guard, limited("applicant-invite", (req) => req.user!.id, 30), handle((req, user) => applications.invite(user, inviteSchema.parse(req.body)), 201));
  app.get("/api/applications/:id", guard, handle((req, user) => applications.details(user, req.params.id)));
  app.get("/api/applications/:id/files/:fileId", guard, async (req, res, next) => {
    try { sendFile(res, await applications.file(req.user!, req.params.id, req.params.fileId)); } catch (error) {
      if (error instanceof FinanceError) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  });
  app.post("/api/applications/:id/link", guard, limited("applicant-link", (req) => req.params.id, 5), handle((req, user) => applications.sendAgain(user, req.params.id)));
  app.post("/api/applications/:id/checks", guard, handle((req, user) => {
    const { kind, passed, note, contact } = checkSchema.parse(req.body);
    return applications.recordCheck(user, req.params.id, { kind: kind as CheckKind, passed, note, details: kind === "identity" ? {} : contact ?? {} });
  }));
  app.post("/api/applications/:id/more", guard, handle((req, user) => { const { parts, note } = moreSchema.parse(req.body); return applications.askForMore(user, req.params.id, parts as CheckKind[], note); }));
  app.post("/api/applications/:id/approve", guard, handle((req, user) => applications.approve(user, req.params.id, z.object({ overrideReason: note.optional() }).parse(req.body ?? {}).overrideReason)));
  app.post("/api/applications/:id/reject", guard, handle((req, user) => applications.reject(user, req.params.id, z.object({ reason: note.min(5, "Say why, for your own records") }).parse(req.body).reason)));
  app.post("/api/applications/:id/reopen", guard, handle((req, user) => applications.reopen(user, req.params.id)));
  app.post("/api/applications/:id/cancel", guard, handle((req, user) => applications.cancel(user, req.params.id)));
}

const oneFile = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } }).single("file");

/** The applicant's own form. The link in their email is sent as a header, so it is never in an address or a log. */
export function registerApplicantRoutes(app: Express) {
  const opened = new WeakMap<Request, Awaited<ReturnType<typeof applications.byToken>>>();
  const withLink: RequestHandler = async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { opened.set(req, await applications.byToken(req.get("x-application"))); next(); } catch (error) {
      if (error instanceof FinanceError) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  };
  const limited = (scope: string, max: number): RequestHandler => async (req, res, next) => {
    try { if (await allowAttempt(res, { scope, subject: opened.get(req)!.application.id, max, windowSeconds: HOUR })) next(); } catch (error) { next(error); }
  };
  const mine = (work: (at: Awaited<ReturnType<typeof applications.byToken>>, req: Request) => Promise<unknown>) => handle((req) => work(opened.get(req)!, req));

  app.get("/api/apply", withLink, mine(applications.openForm));
  app.put("/api/apply", withLink, mine((at, req) => applications.saveAnswers(at, draftSchema.parse(req.body) as any)));
  app.post("/api/apply/consent", withLink, mine((at, req) => { z.object({ agree: z.literal(true, { message: "Tick the box to agree" }) }).parse(req.body); return applications.consent(at); }));
  app.post("/api/apply/files", withLink, limited("applicant-files", 60), (req, res, next) => oneFile(req, res, (error?: unknown) => {
    if (error) return res.status(400).json({ error: (error as { code?: string }).code === "LIMIT_FILE_SIZE" ? "This file is over 4 MB. Choose a smaller one." : "This file couldn't be read" });
    next();
  }), mine(async (at, req) => {
    const kind = z.enum(keys(FILE_KINDS)).parse(req.body.kind) as FileKind;
    if (!req.file) throw new FinanceError(400, "Choose a file");
    const type = detectImage(req.file.buffer)?.mime ?? (isPdf(req.file.buffer) && !ID_FILES.includes(kind) ? "application/pdf" : null);
    if (!type) throw new FinanceError(400, ID_FILES.includes(kind) ? "Send a photo: JPG, PNG or WebP" : "Send a photo (JPG, PNG or WebP) or a PDF");
    return applications.addFile(at, kind, type, req.file.buffer);
  }));
  app.delete("/api/apply/files/:id", withLink, mine((at, req) => applications.removeFile(at, req.params.id)));
  app.post("/api/apply/identity", withLink, limited("applicant-identity", 10), mine(applications.startIdentity));
  app.post("/api/apply/submit", withLink, mine(applications.submit));
  app.post("/api/apply/withdraw", withLink, mine(applications.withdraw));
  app.post("/api/apply/review", withLink, mine((at, req) => applications.askAgain(at, z.object({ message: note.min(5, "Say what they should look at again") }).parse(req.body).message)));

  app.post("/api/didit/webhook", async (req, res, next) => {
    try {
      if (!isFromDidit((req as Request & { rawBody?: Buffer }).rawBody, (name) => req.get(name))) return res.sendStatus(401);
      const session = req.body?.session_id;
      if (typeof session === "string" && session.length <= 100) await applications.identityChanged(session);
      res.json({ received: true });
    } catch (error) {
      next(error); // Didit tries again
    }
  });
}
