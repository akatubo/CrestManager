import { z } from "zod";
import { lagosDate, type RentFrequency } from "./rent.js";

/** Rules for checking a possible tenant. Shared by their form, the company's screens and the server. */

export const LINK_DAYS = 7, KEEP_DAYS = 90, MAX_CORRECTIONS = 2, MAX_ID_TRIES = 3, MAX_FILES = 12, MAX_FILE_BYTES = 4 * 1024 * 1024;

export type ApplicationStatus = "invited" | "changes" | "submitted" | "approved" | "rejected" | "cancelled" | "expired";
/** These hold the unit. */
export const OPEN_STATUSES = ["invited", "changes", "submitted"] as const;
export const isOpen = (status: ApplicationStatus) => (OPEN_STATUSES as readonly string[]).includes(status);

export const CHECKS = { identity: "Identity", work: "Work or income", guarantor: "Guarantor" } as const;
export type CheckKind = keyof typeof CHECKS;
export type CheckResult = "passed" | "failed" | "review";

export const FILE_KINDS = {
  id_front: "Front of ID", id_back: "Back of ID", selfie: "Photo of you",
  employment: "Employment letter or staff ID", registration: "Business registration", bank_statement: "Bank statement",
} as const;
export type FileKind = keyof typeof FILE_KINDS;
export const ID_FILES: FileKind[] = ["id_front", "id_back", "selfie"];

/** Someone to answer for the rent, unless it is paid month by month. */
export const needsGuarantor = (frequency: RentFrequency) => frequency !== "monthly";

/** Raise this whenever CONSENT changes, so it's clear what each person agreed to. */
export const CONSENT_VERSION = "2027-01-01";
export const consentPoints = (company: string, outside: boolean) => [
  `${company} will use your details to decide whether to rent you this home, and for your tenancy if you're approved.`,
  outside ? "Didit, an identity checking company, will check your ID and compare it with a live photo of your face. Didit keeps its records in the European Union."
    : `${company} will look at your ID and compare it with your photo.`,
  `${company} will contact your employer, and your guarantor if you name one, to confirm what you tell us.`,
  "The landlord is told only that you've been approved. They never see your ID.",
  `If you aren't approved, your details and documents are deleted after ${KEEP_DAYS} days. You can withdraw at any time before a decision, and they're deleted straight away.`,
];

const text = (message: string, max = 200) => z.string({ message }).trim().min(1, message).max(max, `Keep this under ${max} characters`);
const phone = z.string({ message: "Enter a full phone number, such as 0803 000 0000" }).trim().regex(/^\+?[\d\s()-]{7,20}$/, "Enter a full phone number, such as 0803 000 0000");
const email = z.string().trim().email("Enter a full email address, such as name@example.com").max(200);
const optional = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((value) => (value === "" || value === null ? undefined : value), schema.optional());
const adult = (date: string) => {
  const today = lagosDate();
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date)) && date > "1900-01-01" && date <= `${Number(today.slice(0, 4)) - 18}${today.slice(4)}`;
};

export const aboutSchema = z.object({
  fullName: text("Enter your full name"), dateOfBirth: z.string({ message: "Enter your date of birth" }).refine(adult, "Enter your date of birth. You must be 18 or older"),
  phone, address: text("Enter where you live now", 500),
});
export const workSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("employed"), employer: text("Enter your employer's name"), jobTitle: text("Enter your job title"), address: text("Enter your office address", 500), contactName: text("Name someone who can confirm you work there"), contactPhone: phone, contactEmail: optional(email) }),
  z.object({ kind: z.literal("self_employed"), business: text("Enter your business name"), activity: text("Say what the business does", 500), address: text("Enter where you work from", 500) }),
  z.object({ kind: z.literal("other"), explanation: text("Say how you'll pay the rent", 1000) }),
], { message: "Choose how you earn a living" });
export const guarantorSchema = z.object({
  name: text("Enter your guarantor's full name"), relationship: text("Say how you know them"), phone, email: optional(email), address: text("Enter your guarantor's address", 500),
  agreed: z.literal(true, { message: "Ask your guarantor first, then tick the box" }),
});
export type Answers = { about?: Partial<z.input<typeof aboutSchema>>; work?: Record<string, string> & { kind?: string }; guarantor?: Partial<Record<keyof z.input<typeof guarantorSchema>, unknown>> };

// What a draft may hold. Only known names, all short, so a link can't be used to store anything else.
const draft = (...names: string[]) => z.object(Object.fromEntries(names.map((name) => [name, z.string().max(1000).optional()])));
export const draftSchema = z.object({
  about: draft("fullName", "dateOfBirth", "phone", "address").optional(),
  work: draft("kind", "employer", "jobTitle", "address", "contactName", "contactPhone", "contactEmail", "business", "activity", "explanation").optional(),
  guarantor: draft("name", "relationship", "phone", "email", "address").extend({ agreed: z.boolean().optional() }).optional(),
});

/** Messages for each field of a part, by name. Empty when it is complete. */
export function problems(schema: z.ZodTypeAny, value: unknown): Record<string, string> {
  const checked = schema.safeParse(value ?? {});
  if (checked.success) return {};
  return Object.fromEntries([...checked.error.issues].reverse().map((issue) => [String(issue.path[0] ?? "kind"), /^Invalid input|^Required/.test(issue.message) ? "Fill this in" : issue.message]));
}
export const hasGuarantor = (answers: Answers) => Object.values(answers.guarantor ?? {}).some(Boolean);

/** What is still missing before it can be sent, in the order of the form. */
export function unfinished(answers: Answers, files: FileKind[], frequency: RentFrequency, identityDone: boolean): ("about" | "work" | "identity" | "guarantor")[] {
  const has = (kind: FileKind) => files.includes(kind), kind = answers.work?.kind;
  const proof = kind === "employed" || (kind === "self_employed" && has("registration")) || has("bank_statement");
  return [
    ...(Object.keys(problems(aboutSchema, answers.about)).length ? ["about" as const] : []),
    ...(Object.keys(problems(workSchema, answers.work)).length || !proof ? ["work" as const] : []),
    ...(identityDone || (has("id_front") && has("selfie")) ? [] : ["identity" as const]),
    ...((needsGuarantor(frequency) || hasGuarantor(answers)) && Object.keys(problems(guarantorSchema, answers.guarantor)).length ? ["guarantor" as const] : []),
  ];
}

/** The checks a person must pass before they can be approved without a written reason. */
export const neededChecks = (answers: Answers, frequency: RentFrequency): CheckKind[] =>
  ["identity", "work", ...(needsGuarantor(frequency) || hasGuarantor(answers) ? ["guarantor" as const] : [])];

/** Where the company found the contact it used. Never "the applicant told us". */
export const SOURCES = { website: "Their official website", directory: "A public or business directory", visit: "We visited in person", known: "We already knew them" } as const;

/** Names are written in any order, and often with a middle name missing. */
export function sameName(a: string, b: string) {
  const parts = (name: string) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z]+/).filter((part) => part.length > 1);
  const [few, many] = [parts(a), parts(b)].sort((x, y) => x.length - y.length);
  return few.length > 1 && few.every((part) => many.includes(part));
}
