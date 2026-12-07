// IRS Publication 78: every organization eligible to receive tax-deductible gifts, from the IRS's own free
// download (apps.irs.gov/pub/epostcard/data-download-pub78.zip, refreshed by the IRS about monthly). A US charity's
// EIN is checked against it, so "verified charity" means the IRS lists it, not just that the company exists.
//
// Lines look like `000587764|Iglesia Bethesda Inc.|Lowell|MA|United States|PC`. The file is ~1.4M lines, so it is
// kept on disk (C4C_DATA_DIR, default ~/c4c-data) with a small sorted index of EIN -> byte offset (~11 MB in memory)
// instead of loading every line.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";

export const PUB78_URL = "https://apps.irs.gov/pub/epostcard/data-download-pub78.zip";
const dataDir = () => process.env.C4C_DATA_DIR ?? join(homedir(), "c4c-data");
const txtPath = () => join(dataDir(), "pub78.txt");
const REFRESH_MS = 7 * 24 * 3_600_000;

export interface IrsRecord { ein: string; name: string; city: string; state: string; country: string; codes: string }

const US = new Set(["us", "usa", "u.s.", "u.s.a.", "united states", "united states of america", "america"]);
export const isUS = (country: string) => US.has(country.trim().toLowerCase());

/** "12-3456789", "123456789" -> "123456789"; anything else -> null. */
export function normalizeEin(v: unknown): string | null {
  const d = String(v ?? "").replace(/[\s-]/g, "");
  return /^\d{9}$/.test(d) ? d : null;
}

/** The single file inside a zip (stored or deflated), read through the central directory. */
export function unzipSingle(zip: Buffer): Buffer {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file");
  const cd = zip.readUInt32LE(eocd + 16);
  if (zip.readUInt32LE(cd) !== 0x02014b50) throw new Error("bad zip directory");
  const method = zip.readUInt16LE(cd + 10);
  const size = zip.readUInt32LE(cd + 20);
  const local = zip.readUInt32LE(cd + 42);
  if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error("bad zip entry");
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const data = zip.subarray(start, start + size);
  if (method === 0) return Buffer.from(data);
  if (method === 8) return inflateRawSync(data);
  throw new Error(`unsupported zip method ${method}`);
}

const idxPath = () => join(dataDir(), "pub78.idx");
/** Sorted entries, each (EIN << 32) | byte offset of its line. 8 bytes per organization. */
let index: BigUint64Array | null = null;

/** Sorted EIN -> line offset index over the text file, packed one entry per 64-bit number. */
function buildIndex(buf: Buffer): BigUint64Array {
  let n = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 10) n++;
  const out = new BigUint64Array(n + 1);
  let k = 0, lineStart = 0;
  for (let i = 0; i <= buf.length; i++) {
    if (i === buf.length || buf[i] === 10) {
      if (i - lineStart > 10 && buf[lineStart + 9] === 124) {
        let ein = 0, ok = true;
        for (let j = 0; j < 9; j++) { const c = buf[lineStart + j]! - 48; if (c < 0 || c > 9) { ok = false; break; } ein = ein * 10 + c; }
        if (ok) out[k++] = (BigInt(ein) << 32n) | BigInt(lineStart);
      }
      lineStart = i + 1;
    }
  }
  return out.slice(0, k).sort();
}

function loadIndex(): BigUint64Array | null {
  if (index) return index;
  if (existsSync(idxPath())) {
    const b = readFileSync(idxPath());
    index = new BigUint64Array(b.buffer, b.byteOffset, b.byteLength / 8);
    return index;
  }
  if (!existsSync(txtPath())) return null;
  index = buildIndex(readFileSync(txtPath()));
  writeFileSync(idxPath(), Buffer.from(index.buffer, index.byteOffset, index.byteLength));
  return index;
}

/** Download the IRS file if ours is missing or older than a week. Returns the number of organizations. */
export async function refreshPub78(fetcher: typeof fetch = fetch): Promise<number> {
  mkdirSync(dataDir(), { recursive: true });
  if (existsSync(txtPath()) && Date.now() - statSync(txtPath()).mtimeMs < REFRESH_MS) return loadIndex()?.length ?? 0;
  const res = await fetcher(PUB78_URL, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`IRS download HTTP ${res.status}`);
  const text = unzipSingle(Buffer.from(await res.arrayBuffer()));
  const next = buildIndex(text);
  if (next.length < 500_000) throw new Error(`IRS file looks wrong (${next.length} organizations)`);
  writeFileSync(txtPath(), text);
  writeFileSync(idxPath(), Buffer.from(next.buffer, next.byteOffset, next.byteLength));
  index = next;
  return next.length;
}

/** Whether the IRS file has been downloaded (lookups return null for "not listed" only when it has). */
export const irsReady = () => !!loadIndex();

/** The IRS record for an EIN, or null if Publication 78 doesn't list it (or the file isn't downloaded yet). */
export function lookupEin(einRaw: string): IrsRecord | null {
  const ein = normalizeEin(einRaw);
  const ix = loadIndex();
  if (!ein || !ix) return null;
  const target = BigInt(Number(ein));
  let lo = 0, hi = ix.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const e = ix[mid]! >> 32n;
    if (e < target) lo = mid + 1;
    else if (e > target) hi = mid - 1;
    else {
      const fd = openSync(txtPath(), "r");
      try {
        const buf = Buffer.alloc(600);
        const n = readSync(fd, buf, 0, 600, Number(ix[mid]! & 0xffffffffn));
        const line = buf.toString("latin1", 0, n).split(/\r?\n/)[0]!;
        const [e, name, city, state, country, codes] = line.split("|");
        return { ein: e!, name: name ?? "", city: city ?? "", state: state ?? "", country: country ?? "", codes: (codes ?? "").trim() };
      } finally {
        closeSync(fd);
      }
    }
  }
  return null;
}

/** For tests: forget the loaded index (after pointing C4C_DATA_DIR elsewhere). */
export function _resetIndex() { index = null; }
