import { z } from "zod";
import type { PdfText } from "./agne-catalog";

export const MAX_POSITION_BYTES = 65 * 1024 * 1024;
export const MAX_POSITION_PAGES = 500;
export const MAX_POSITION_ROWS = 30000;
const text = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine((s) => !/\p{Cc}/u.test(s));
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + "T00:00:00Z");
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
  });
const timestamp = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  .refine((s) => {
    const d = new Date(s + "Z");
    return Number.isFinite(+d) && d.toISOString().slice(0, 19) === s;
  });
const money = z.string().regex(/^-?\d{1,13}\.\d{2}$/);
const total = z.string().regex(/^-?\d{1,18}\.\d{2}$/);
export const positionRowSchema = z
  .object({
    sku: z.string().regex(/^\d{1,18}$/),
    description: text(250),
    unit: text(10),
    quantity: money,
    unit_value: money,
    reported_total: money,
    joined_fields: z.boolean(),
    source_page: z.number().int().min(1).max(MAX_POSITION_PAGES),
  })
  .strict();
export type PositionRow = z.infer<typeof positionRowSchema>;
export const positionSummarySchema = z
  .object({
    position_date: date,
    valuation: z.enum(["Última Compra", "Custo Médio"]),
    scope: z.literal("Sem Filtro de Empresa"),
    item_count: z.number().int().min(1).max(MAX_POSITION_ROWS),
    declared_quantity: total,
    declared_value: total,
  })
  .strict();
export const positionImportSchema = z
  .object({
    companyId: z.string().uuid(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
    companyName: text(200),
    reportCnpj: z.string().regex(/^\d{14}$/),
    emittedAt: timestamp,
    pageCount: z.number().int().min(1).max(MAX_POSITION_PAGES),
    summary: positionSummarySchema,
    rows: z.array(positionRowSchema).min(1).max(MAX_POSITION_ROWS),
  })
  .strict()
  .superRefine((d, ctx) => {
    const reject = (message: string) => ctx.addIssue({ code: "custom", message });
    if (
      d.summary.item_count !== d.rows.length ||
      d.summary.position_date > d.emittedAt.slice(0, 10)
    )
      reject("Contagem ou data da posição inválida.");
    const seen = new Set<string>(),
      pages = new Map<number, number>();
    for (const row of d.rows) {
      if (seen.has(row.sku) || row.source_page > d.pageCount) {
        reject("Código duplicado ou página inválida.");
        return;
      }
      seen.add(row.sku);
      pages.set(row.source_page, (pages.get(row.source_page) ?? 0) + 1);
    }
    for (let p = 1; p <= d.pageCount; p++) {
      const n = pages.get(p) ?? 0,
        limit = p === 1 ? 64 : 66;
      if (n < 1 || n > limit || (p < d.pageCount && n !== limit)) {
        reject("Página incompleta.");
        return;
      }
    }
    if (
      d.rows.reduce((sum, r) => sum + cents(r.quantity), 0n) !== cents(d.summary.declared_quantity)
    )
      reject("Quantidade total não confere.");
    // Totals printed by Fortes can differ by row rounding; preserve independently and reject
    // a discrepancy larger than one cent per printed line.
    const difference =
      d.rows.reduce((sum, r) => sum + cents(r.reported_total), 0n) -
      cents(d.summary.declared_value);
    if (abs(difference) > BigInt(d.rows.length))
      reject("Total monetário diverge além da tolerância de arredondamento.");
  });
export type PositionImport = z.infer<typeof positionImportSchema>;
export type PositionSummary = z.infer<typeof positionSummarySchema>;
const cents = (s: string) => BigInt(s.replace(".", ""));
const abs = (v: bigint) => (v < 0n ? -v : v);
function decimal(n: bigint) {
  const x = abs(n).toString().padStart(3, "0");
  return (n < 0n ? "-" : "") + x.slice(0, -2) + "." + x.slice(-2);
}
const brSource = "-?(?:\\d{1,3}(?:\\.\\d{3})*|\\d+),\\d{2}";
const br = new RegExp("^" + brSource + "$");
const merged = new RegExp("^(" + brSource + ")\\s*(" + brSource + ")$");
const suffix = new RegExp("(" + brSource + ")$");
function readDecimal(s: string) {
  if (!br.test(s)) throw new Error("Número inválido.");
  return s.replaceAll(".", "").replace(",", ".");
}
function parseDate(s: string) {
  const v = s.split("/").reverse().join("-");
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(s) || !date.safeParse(v).success)
    throw new Error("Data inválida.");
  return v;
}
const near = (a: number, b: number, t = 0.75) => Math.abs(a - b) < t;
function roundProduct(q: bigint, v: bigint) {
  const p = q * v;
  return (p < 0n ? -1n : 1n) * ((abs(p) + 50n) / 100n);
}
export const POSITION_QUANTITY_REVIEW = 5000000n; // 50,000 in hundredths
export const POSITION_VALUE_REVIEW = 100000000n; // BRL 1m in cents
export function positionFlags(r: PositionRow) {
  const q = cents(r.quantity),
    v = cents(r.unit_value),
    t = cents(r.reported_total);
  return {
    large: abs(q) >= POSITION_QUANTITY_REVIEW || abs(t) >= POSITION_VALUE_REVIEW,
    negative: q < 0n || v < 0n,
    zeroCost: q > 0n && v === 0n,
    arithmetic: abs(roundProduct(q, v) - t) > 1n,
  };
}
export function analyzePosition(rows: PositionRow[]) {
  const counts = { negative: 0, zero_cost: 0, large: 0, arithmetic: 0, joined: 0, review: 0 };
  let raw = 0n,
    review = 0n,
    large = 0n,
    clean = 0n;
  for (const r of rows) {
    const f = positionFlags(r),
      n = cents(r.reported_total);
    raw += n;
    if (f.large) {
      counts.large++;
      large += n;
    }
    if (f.negative) counts.negative++;
    if (f.zeroCost) counts.zero_cost++;
    if (f.arithmetic) counts.arithmetic++;
    if (r.joined_fields) counts.joined++;
    if (f.large || f.negative || f.zeroCost || f.arithmetic) {
      counts.review++;
      review += n;
    } else clean += n;
  }
  return {
    ...counts,
    row_value: decimal(raw),
    review_value: decimal(review),
    large_value: decimal(large),
    without_large: decimal(raw - large),
    without_review: decimal(clean),
  };
}
export function parsePositionPage(
  items: PdfText[],
  page: number,
  pages: number,
  width: number,
  height: number,
) {
  const fail = (msg: string): never => {
    throw new Error("Página " + page + ": " + msg);
  };
  if (!near(width, 595.5, 1) || !near(height, 842.25, 1))
    fail("Formato diferente da posição de estoque Fortes.");
  const t = items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text);
  const one = (fields: PdfText[], pred: (i: PdfText) => boolean, required = true) => {
    const list = fields.filter(pred);
    if (list.length > 1 || (required && list.length !== 1)) fail("Campo ausente ou ambíguo.");
    return list[0];
  };
  const at = (x: number, y: number, txt?: string) =>
    one(t, (i) => near(i.x, x) && near(i.y, y, 0.2) && (txt === undefined || i.text === txt))!.text;
  const companyName = at(102.75, 803.25),
    cnpj = at(129, 791.25).replace(/\D/g, "");
  const emittedAt = parseDate(at(443.25, 755.25)) + "T" + at(515.25, 755.25);
  if (
    at(102, 792) !== "CNPJ:" ||
    at(387.75, 755.25) !== "Emitido em:" ||
    !/^\d{14}$/.test(cnpj) ||
    !timestamp.safeParse(emittedAt).success
  )
    fail("Identificação ou emissão inválida.");
  if (page === 1) at(226.5, 737.25, "Relatório de Posição de Estoque");
  const h = page === 1 ? 718.5 : 742.5;
  for (const [x, s] of [
    [36, "Código"],
    [72, "Nome Produto"],
    [357.75, "UN"],
    [390, "Estoque"],
    [444.75, "Valor"],
    [493.5, "Total"],
  ] as const)
    at(x, h, s);
  const footer = t.filter((i) => near(i.y, 32.25, 0.2)).sort((a, b) => a.x - b.x);
  if (
    footer[0]?.text !== "AGNE - www.agne.com.br" ||
    footer
      .slice(1)
      .map((i) => i.text)
      .join("")
      .replace(/\s/g, "") !==
      page + "/" + pages
  )
    fail("Rodapé ou sequência de páginas inválida.");
  // Last page has a footer-summary block; consume all row fields strictly.
  const labels = t.filter((i) => i.text === "Total Itens:" && near(i.x, 39.75));
  if ((page === pages) !== (labels.length === 1)) fail("Resumo final ausente ou inesperado.");
  const summaryY = labels[0]?.y;
  const body = t.filter(
    (i) => i.y < h - 1 && i.y > 33 && (summaryY === undefined || i.y > summaryY + 0.5),
  );
  const byY = new Map<number, PdfText[]>();
  for (const i of body) {
    const list = byY.get(i.y) ?? [];
    list.push(i);
    byY.set(i.y, list);
  }
  const groups = [...byY.entries()].sort((a, b) => b[0] - a[0]);
  const rows: PositionRow[] = [];
  for (const [idx, [y, g]] of groups.entries()) {
    if (!near(y, h - 12.75 - idx * 10.5, 0.2)) fail("Linha fora da posição esperada.");
    const unused = new Set(g);
    const take = (test: (i: PdfText) => boolean, req = true) => {
      const r = one([...unused], test, req);
      if (r) unused.delete(r);
      return r;
    };
    const sku = take((i) => i.x >= 30 && i.x < 52 && /^\d+$/.test(i.text))!.text;
    const firstDescription = take((i) => near(i.x, 72))!;
    const continuation = [...unused]
      .filter((i) => i.x > 72.75 && i.x < 350)
      .sort((a, b) => a.x - b.x);
    for (const i of continuation) unused.delete(i);
    let description = [firstDescription, ...continuation].map((i) => i.text).join(" ");
    const unit = take((i) => i.x > 350 && i.x < 371 && i.end < 383 && !br.test(i.text))!.text;
    const qty = take((i) => near(i.end, 424.3, 0.8) && br.test(i.text), false);
    const v = take((i) => near(i.end, 473.8, 0.8) && br.test(i.text), false);
    const amount = take((i) => near(i.end, 520.9, 0.9) && br.test(i.text), false);
    let unitValue: string,
      reportedTotal: string,
      quantity: string,
      joined = false;
    if (v && amount) {
      unitValue = readDecimal(v.text);
      reportedTotal = readDecimal(amount.text);
    } else {
      if (v || amount) fail("Colunas de valor incompletas.");
      const both = take((i) => near(i.end, 520.9, 0.9) && i.x >= 430 && merged.test(i.text))!;
      const m = merged.exec(both.text)!;
      unitValue = readDecimal(m[1]!);
      reportedTotal = readDecimal(m[2]!);
      joined = true;
    }
    if (qty) quantity = readDecimal(qty.text);
    else {
      const desc = continuation.at(-1) ?? firstDescription;
      const m = suffix.exec(description);
      if (!m || !near(desc.end, 424.3, 0.8) || m.index === 0)
        fail("Quantidade ausente ou descrição ambígua.");
      // Values physically merged with descriptions in PDF.js; require independently
      // printed value to corroborate when nonzero, and keep a flag.
      const candidates: { index: number; quantity: string }[] = [];
      for (let i = m!.index; i < description.lastIndexOf(","); i++) {
        const part = description.slice(i);
        if (!br.test(part) || /^-?0\d/.test(part)) continue;
        const q = readDecimal(part);
        if (abs(roundProduct(cents(q), cents(unitValue)) - cents(reportedTotal)) <= 1n)
          candidates.push({ index: i, quantity: q });
      }
      if (candidates.length !== 1)
        fail("Quantidade mesclada ambígua ou sem confirmação pelo valor impresso.");
      quantity = candidates[0]!.quantity;
      description = description.slice(0, candidates[0]!.index).trim();
      joined = true;
    }
    if (unused.size) fail("Campo não reconhecido.");
    const parsed = positionRowSchema.safeParse({
      sku,
      description,
      unit,
      quantity,
      unit_value: unitValue,
      reported_total: reportedTotal,
      joined_fields: joined,
      source_page: page,
    });
    if (!parsed.success) fail("Registro inválido.");
    rows.push(parsed.data!);
  }
  let summary: PositionSummary | undefined;
  if (summaryY !== undefined) {
    const tail = t.filter((i) => i.y <= summaryY + 0.5 && i.y > 33);
    const f = (pred: (i: PdfText) => boolean) => one(tail, pred)!.text;
    if (!near(summaryY, groups.at(-1)![0] - 14.25, 0.7)) fail("Totalizador deslocado.");
    f((i) => i.text === "Tot Estoque" && near(i.x, 357.75));
    f((i) => i.text === "Total" && near(i.x, 444.75));
    const c = Number(f((i) => /^\d+$/.test(i.text) && i.x > 65 && i.x < 90));
    const totalQuantity = readDecimal(f((i) => br.test(i.text) && i.x > 330 && i.x < 410));
    const totalValue = readDecimal(f((i) => i.text.startsWith("R$ ") && i.x > 410).slice(3));
    f((i) => i.text === "Filtros:" && near(i.x, 30));
    f((i) => i.text === "Listar Geral" && near(i.x, 30));
    const valuation = f((i) => i.text.startsWith("Valor utilizado: ") && near(i.x, 30)).slice(17);
    const positionDate = parseDate(
      f((i) => i.text.startsWith("Data da Posição:: ") && near(i.x, 30)).slice(18),
    );
    const scope = f((i) => i.text === "Sem Filtro de Empresa" && near(i.x, 30));
    if (tail.length !== 11) fail("Filtros ou totalizadores não reconhecidos.");
    summary = positionSummarySchema.parse({
      position_date: positionDate,
      valuation,
      scope,
      item_count: c,
      declared_quantity: totalQuantity,
      declared_value: totalValue,
    });
  }
  return { companyName, cnpj, emittedAt, rows, summary };
}
