/** Upload a photo file to the generic upload endpoint and return its stored path. */
export async function uploadPhoto(file: File): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch("/api/upload", { method: "POST", body, credentials: "include" });
  if (!res.ok) throw new Error("A photo could not be uploaded.");
  const result = await res.json();
  const uploaded = String(result.url || result.path || result.filename || "");
  return uploaded.startsWith("/") ? uploaded : `/${uploaded.replace(/^\/+/, "")}`;
}
