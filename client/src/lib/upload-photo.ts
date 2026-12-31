import { errorMessage } from "./queryClient";

/** Upload a photo file to the generic upload endpoint and return its stored URL. */
export async function uploadPhoto(file: File): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch("/api/upload", { method: "POST", body, credentials: "include" });
  if (!res.ok) throw new Error(errorMessage(res.status, await res.text()));
  const result = await res.json();
  return String(result.path || result.url || result.filename || "");
}
