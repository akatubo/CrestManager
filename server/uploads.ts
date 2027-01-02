import path from "path";
import fs from "fs";
import { randomBytes } from "crypto";
import { put as putBlob } from "@vercel/blob";

export const uploadsDir = path.resolve(import.meta.dirname, "..", "uploads");

export interface ImageType {
  mime: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
  ext: ".jpg" | ".png" | ".gif" | ".webp";
}

/**
 * Identify an image from its leading bytes. The browser-supplied filename and
 * MIME type are attacker-controlled, so neither is ever used. SVG is excluded
 * on purpose: it can carry scripts.
 */
export function detectImage(buffer: Buffer): ImageType | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: ".jpg" };
  }
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: "image/png", ext: ".png" };
  }
  const head = buffer.toString("latin1", 0, 12);
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return { mime: "image/gif", ext: ".gif" };
  if (head.startsWith("RIFF") && head.endsWith("WEBP")) return { mime: "image/webp", ext: ".webp" };
  return null;
}

export const isPdf = (buffer: Buffer) => buffer.subarray(0, 5).toString("latin1") === "%PDF-";

export const NOT_AN_IMAGE = "Only JPG, PNG, GIF or WebP images are allowed";

/**
 * Store a property or repair photo. Uses Vercel Blob when a store is connected
 * (OIDC via BLOB_STORE_ID, or BLOB_READ_WRITE_TOKEN), otherwise local disk.
 * Identity documents must NOT go through here; see storage.submitKycDocument.
 */
export async function storePhoto(buffer: Buffer, type: ImageType): Promise<{ filename: string; path: string }> {
  const filename = `${randomBytes(16).toString("hex")}${type.ext}`;

  if (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN) {
    const blob = await putBlob(filename, buffer, { access: "public", contentType: type.mime });
    return { filename: blob.pathname, path: blob.url };
  }

  await fs.promises.mkdir(uploadsDir, { recursive: true });
  await fs.promises.writeFile(path.join(uploadsDir, filename), buffer);
  return { filename, path: `/uploads/${filename}` };
}
