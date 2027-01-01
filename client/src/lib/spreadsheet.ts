// Reads .xlsx and text files on the person's own device, so the file itself is never uploaded.
import { ReportError, readDelimited } from "@shared/hotel";

const MAX_FILE = 5 * 1024 * 1024;
const MAX_PART = 30 * 1024 * 1024;
const MAX_COLUMNS = 200;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // A small file can unpack into gigabytes.
    if (size > MAX_PART) { await reader.cancel(); throw new ReportError("This spreadsheet is too big"); }
    parts.push(value);
  }
  const result = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { result.set(part, at); at += part.length; }
  return result;
}

/** An .xlsx file is a zip of XML files. This opens the ones asked for. */
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new ReportError("This spreadsheet is damaged");
  const files = new Map<string, { method: number; size: number; at: number }>();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new ReportError("This spreadsheet is damaged");
    const name = view.getUint16(at + 28, true);
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true) });
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (path: string): Promise<string | null> => {
    const file = files.get(path);
    if (!file) return null;
    const start = file.at + 30 + view.getUint16(file.at + 26, true) + view.getUint16(file.at + 28, true);
    const data = bytes.subarray(start, start + file.size);
    return new TextDecoder().decode(file.method === 0 ? data : await inflate(data));
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : number ? String.fromCodePoint(Number(number)) : ENTITIES[name] ?? all);
const attribute = (tag: string, name: string) => { const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag); return match ? decode(match[1]) : undefined; };
/** Each element with this name as [attributes, contents], whatever prefix the file uses. */
const elements = (xml: string, name: string) =>
  Array.from(xml.matchAll(new RegExp(`<(?:\\w+:)?${name}((?:\\s[^>]*?)?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, "g")), (match) => [match[1], match[2] ?? ""] as const);
const textIn = (xml: string) => elements(xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ""), "t").map(([, text]) => decode(text)).join("");

function columnOf(reference: string | undefined, fallback: number) {
  const letters = /^[A-Z]{1,3}/.exec(reference ?? "")?.[0];
  return letters ? Array.from(letters).reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1 : fallback;
}

async function readXlsx(bytes: Uint8Array): Promise<string[][][]> {
  const open = unzip(bytes);
  const workbook = await open("xl/workbook.xml");
  if (!workbook) throw new ReportError("This isn't an Excel spreadsheet");
  const links = new Map(elements((await open("xl/_rels/workbook.xml.rels")) ?? "", "Relationship").map(([tag]) => [attribute(tag, "Id"), attribute(tag, "Target") ?? ""]));
  const shared = elements((await open("xl/sharedStrings.xml")) ?? "", "si").map(([, text]) => textIn(text));
  const sheets: string[][][] = [];
  for (const [tag] of elements(workbook, "sheet")) {
    const target = links.get(attribute(tag, "r:id")) ?? "";
    const xml = await open(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    if (!xml) continue;
    sheets.push(elements(xml, "row").map(([, row]) => {
      const cells: string[] = [];
      let next = 0;
      for (const [cell, contents] of elements(row, "c")) {
        const column = columnOf(attribute(cell, "r"), next);
        next = column + 1;
        if (column >= MAX_COLUMNS) continue;
        const type = attribute(cell, "t"), value = decode(elements(contents, "v")[0]?.[1] ?? "");
        cells[column] = type === "s" ? shared[Number(value)] ?? "" : type === "inlineStr" ? textIn(contents) : value;
      }
      return Array.from(cells, (cell) => cell ?? "");
    }));
  }
  return sheets;
}

/** Every sheet in the file, as rows of text. */
export async function readSheets(file: Blob): Promise<string[][][]> {
  if (file.size > MAX_FILE) throw new ReportError("This file is too big. A daily report is normally well under 5 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...marks: number[]) => marks.every((mark, i) => bytes[i] === mark);
  if (starts(0x50, 0x4b)) return readXlsx(bytes);
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new ReportError("This is an older or password-protected Excel file. Open it in Excel and save it as .xlsx without a password.");
  if (starts(0x25, 0x50, 0x44, 0x46)) throw new ReportError("PDFs can't be read. Export the report as Excel or CSV instead.");
  const text = new TextDecoder(starts(0xff, 0xfe) ? "utf-16le" : "utf-8").decode(bytes);
  if (/^\s*</.test(text)) throw new ReportError("XML and web page files can't be read yet. Export the report as Excel or CSV instead.");
  return [readDelimited(text)];
}
