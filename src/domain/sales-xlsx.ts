import { parseSalesWorksheet, verifySalesWorkbook, salesImportSchema } from "./agne-sales";
import { MAX_AGNE_PAYLOAD_BYTES } from "./agne-catalog";
const MAX_FILE = 20 * 1024 * 1024;
const MAX_XML = 24 * 1024 * 1024;
const wanted = new Set([
  "xl/workbook.xml",
  "xl/_rels/workbook.xml.rels",
  "xl/worksheets/sheet1.xml",
]);
function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const b of data) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export async function readSalesZip(bytes: Uint8Array) {
  const fail = (): never => {
    throw new Error("Arquivo XLSX inválido ou não suportado.");
  };
  if (bytes.length < 22 || bytes.length > MAX_FILE) fail();
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    u16 = (o: number) => v.getUint16(o, true),
    u32 = (o: number) => v.getUint32(o, true);
  let end = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
    if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === bytes.length) {
      end = p;
      break;
    }
  }
  if (end < 0 || u16(end + 4) !== 0 || u16(end + 6) !== 0 || u16(end + 8) !== u16(end + 10)) fail();
  const count = u16(end + 10),
    central = u32(end + 16),
    size = u32(end + 12);
  if (count < 1 || count > 200 || central + size !== end) fail();
  const entries = new Map<string, string>(),
    seen = new Set<string>(),
    decoder = new TextDecoder("utf-8", { fatal: true });
  let pos = central;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) fail();
    const flags = u16(pos + 8),
      method = u16(pos + 10),
      crc = u32(pos + 16),
      compressed = u32(pos + 20),
      uncompressed = u32(pos + 24),
      names = u16(pos + 28),
      extra = u16(pos + 30),
      comment = u16(pos + 32),
      offset = u32(pos + 42);
    const next = pos + 46 + names + extra + comment;
    if (next > end || names === 0) fail();
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + names));
    if (seen.has(name) || name.includes("..") || name.includes("\\") || name.startsWith("/"))
      fail();
    seen.add(name);
    pos = next;
    if (!wanted.has(name)) continue;
    if (
      (flags & ~0x808) !== 0 ||
      (method !== 0 && method !== 8) ||
      uncompressed > MAX_XML ||
      compressed > MAX_FILE ||
      offset + 30 > central ||
      u32(offset) !== 0x04034b50
    )
      fail();
    const localName = u16(offset + 26),
      localExtra = u16(offset + 28),
      start = offset + 30 + localName + localExtra;
    if (
      start + compressed > central ||
      u16(offset + 6) !== flags ||
      u16(offset + 8) !== method ||
      decoder.decode(bytes.subarray(offset + 30, offset + 30 + localName)) !== name
    )
      fail();
    const body = bytes.slice(start, start + compressed);
    let raw: Uint8Array;
    if (method === 0) {
      raw = body;
    } else {
      const stream = new Blob([body]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader(),
        output = new Uint8Array(uncompressed);
      let length = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (length + value.length > uncompressed) {
            await reader.cancel();
            fail();
          }
          output.set(value, length);
          length += value.length;
        }
      } finally {
        reader.releaseLock();
      }
      if (length !== uncompressed) fail();
      raw = output;
    }
    if (raw.length !== uncompressed || crc32(raw) !== crc) fail();
    entries.set(name, decoder.decode(raw));
  }
  if (pos !== end || [...wanted].some((n) => !entries.has(n))) fail();
  return entries;
}
export async function readSalesXlsx(file: File, companyId: string) {
  if (file.size < 1 || file.size > MAX_FILE) throw new Error("Selecione um XLSX de até 20 MiB.");
  const buffer = await file.arrayBuffer();
  const sourceHash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  const entries = await readSalesZip(new Uint8Array(buffer));
  verifySalesWorkbook(entries.get("xl/workbook.xml")!, entries.get("xl/_rels/workbook.xml.rels")!);
  const parsed = salesImportSchema.parse({
    companyId,
    sourceHash,
    ...parseSalesWorksheet(entries.get("xl/worksheets/sheet1.xml")!),
  });
  if (new TextEncoder().encode(JSON.stringify(parsed)).length > MAX_AGNE_PAYLOAD_BYTES)
    throw new Error("Relatório excede o limite de dados.");
  return parsed;
}
