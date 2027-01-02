import { z } from "zod";
import { MAX_AGNE_PAGES, MAX_AGNE_ROWS, type PdfText } from "./agne-catalog";

const clean = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/\p{Cc}/u.test(s));
const amount = z.string().regex(/^-?\d{1,13}\.\d{2}$/);
const total = z.string().regex(/^-?\d{1,18}\.\d{2}$/);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  .refine((s) => {
    const d = new Date(s + "Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 19) === s;
  });
export const agneStockRowSchema = z
  .object({
    sku: z.string().regex(/^\d{1,18}$/),
    description: clean(250),
    reference: clean(100).nullable(),
    reference_joined: z.boolean(),
    barcode: clean(80).nullable(),
    unit: clean(10),
    quantity: amount,
    unit_cost: amount,
    total_cost: amount,
    wholesale_price: amount,
    total_wholesale: amount,
    retail_price: amount,
    total_retail: amount,
    flag: clean(10),
    source_page: z.number().int().min(1).max(MAX_AGNE_PAGES),
  })
  .strict()
  .refine((r) => !r.reference_joined || r.reference === null);
export type AgneStockRow = z.infer<typeof agneStockRowSchema>;
export const stockSummarySchema = z
  .object({
    store_code: z.string().regex(/^\d{1,18}$/),
    store_name: clean(200),
    reported_quantity: total,
    reported_cost: total,
    reported_wholesale: total,
    reported_retail: total,
  })
  .strict();
export type StockSummary = z.infer<typeof stockSummarySchema>;
export const agneStockImportSchema = z
  .object({
    companyId: z.string().uuid(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
    reportCompany: clean(200),
    pageCount: z.number().int().min(1).max(MAX_AGNE_PAGES),
    pageDates: z.array(date).min(1).max(MAX_AGNE_PAGES),
    summary: stockSummarySchema,
    rows: z.array(agneStockRowSchema).min(1).max(MAX_AGNE_ROWS),
  })
  .strict()
  .superRefine((d, ctx) => {
    const reject = (message: string) => ctx.addIssue({ code: "custom", message });
    if (
      d.pageDates.length !== d.pageCount ||
      d.pageDates.some(
        (v, i) =>
          v.slice(0, 10) !== d.pageDates[0]?.slice(0, 10) || (i > 0 && v < d.pageDates[i - 1]!),
      )
    )
      reject("Datas das páginas inconsistentes.");
    if (/^(\d+)\s*-/.exec(d.reportCompany)?.[1] !== d.summary.store_code)
      reject("Código de loja inconsistente.");
    const seen = new Set<string>(),
      counts = new Map<number, number>();
    for (const r of d.rows) {
      if (seen.has(r.sku) || r.source_page > d.pageCount) {
        reject("Código duplicado ou página inválida.");
        return;
      }
      seen.add(r.sku);
      counts.set(r.source_page, (counts.get(r.source_page) ?? 0) + 1);
    }
    for (let p = 1; p <= d.pageCount; p++) {
      const n = counts.get(p) ?? 0;
      if (n < 1 || n > 43 || (p < d.pageCount && n !== 43)) {
        reject("Página incompleta.");
        return;
      }
    }
  });
export type AgneStockImport = z.infer<typeof agneStockImportSchema>;
const br = /^-?\d+(?:\.\d{3})*,\d{2}$/;
const pair = /^(-?\d+(?:\.\d{3})*,\d{2})\s+(-?\d+(?:\.\d{3})*,\d{2})$/;
const toDecimal = (s: string) => s.replaceAll(".", "").replace(",", ".");
const close = (a: number, b: number, t = 0.8) => Math.abs(a - b) < t;

/** AGNE/Rave 5055: preserve reported totals, even when displayed unit values round differently. */
export function parseAgneStockPage(items: PdfText[], page: number, width: number, height: number) {
  const fail = (msg: string): never => {
    throw new Error(`Página ${page}: ${msg}`);
  };
  if (!close(width, 841.92, 2) || !close(height, 595.32, 2))
    fail("Formato diferente do relatório 5055.");
  const texts = items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text);
  const at = (x: number, y: number) => texts.find((i) => close(i.x, x) && close(i.y, y))?.text;
  const company = at(14.2, 566.97);
  const rawDate = at(460.25, 566.97);
  const m = /^:\s*(\d{2})\/(\d{2})\/(\d{4})\s+às\s+(\d{2}:\d{2}:\d{2})$/.exec(rawDate ?? "");
  if (
    !company ||
    !m ||
    at(14.2, 552.8) !== "Relatório Estoque Produto" ||
    at(425.22, 566.97) !== "Data" ||
    !texts.some((i) => close(i.y, 17.05) && /^Relatório\s*:\s*\[\s*5055\s*\]$/.test(i.text)) ||
    Number(/^Página\s*:\s*(\d+)$/.exec(at(510.27, 17.05) ?? "")?.[1]) !== page
  )
    fail("Cabeçalho ou numeração inválida.");
  const timestamp = `${m![3]}-${m![2]}-${m![1]}T${m![4]}`;
  if (!date.safeParse(timestamp).success) fail("Data inválida.");
  const headings = [
    [14.2, "Código Descrição"],
    [277.66, "Referencia"],
    [340.19, "Cod.Barra"],
    [411.05, "UND"],
    [442.4, "Estoque"],
    [498.32, "Custo"],
    [534.8, "Total C"],
    [586.96, "Atacado"],
    [634.61, "Total A"],
    [693.96, "Varejo"],
    [733.82, "Total V"],
    [779.56, "Flag"],
  ] as const;
  if (!headings.every(([x, v]) => at(x, 535.79) === v)) fail("Colunas não reconhecidas.");
  const groups: PdfText[][] = [];
  for (const i of texts.filter((i) => i.y > 25 && i.y < 530)) {
    const g = groups.find((g) => close(g[0]!.y, i.y, 0.35));
    if (g) g.push(i);
    else groups.push([i]);
  }
  groups.sort((a, b) => b[0]!.y - a[0]!.y);
  const rows: AgneStockRow[] = [];
  const summaryIndex = groups.findIndex((g) =>
    g.some((i) => i.text === "Totais" && close(i.x, 425.22)),
  );
  const dataGroups = summaryIndex < 0 ? groups : groups.slice(0, summaryIndex);
  if (dataGroups.length < 1 || dataGroups.length > 43) fail("Quantidade de linhas inválida.");
  function consume(g: PdfText[]) {
    const unused = new Set(g);
    const take = (p: (i: PdfText) => boolean, required = true) => {
      const found = [...unused].filter(p);
      if (found.length > 1 || (required && found.length !== 1)) fail("Coluna ausente ou ambígua.");
      if (found[0]) unused.delete(found[0]);
      return found[0];
    };
    const left = (x: number, required = true) => take((i) => close(i.x, x), required);
    const right = (x: number, required = true) =>
      take((i) => close(i.end, x, 0.85) && br.test(i.text), required)?.text;
    const adjacent = (a: number, b: number, min: number, max: number) => {
      const v = right(a, false),
        w = right(b, false);
      if (v && w) return [toDecimal(v), toDecimal(w)];
      if (v || w) fail("Valores decimais incompletos.");
      const merged = take(
        (i) => close(i.end, b, 0.85) && i.x >= min && i.x < max && pair.test(i.text),
      )!;
      const match = pair.exec(merged.text)!;
      return [toDecimal(match[1]!), toDecimal(match[2]!)];
    };
    return { unused, take, left, right, adjacent };
  }
  for (const [idx, g] of dataGroups.entries()) {
    if (!close(g[0]!.y, 515.9499 - idx * 11.3386, 0.55)) fail("Linha fora da posição esperada.");
    const { unused, take, left, right, adjacent } = consume(g);
    const sku = left(14.2)!.text;
    const desc = left(51.05)!;
    const reference = take((i) => close(i.end, 326.01), false)?.text ?? null;
    const reference_joined = reference === null && close(desc.end, 326.01);
    const barcode = left(340.18, false)?.text ?? null;
    const unit = left(411.05)!.text,
      flag = left(788.06)!.text;
    const quantity = toDecimal(right(481.9138)!);
    const [unit_cost, total_cost] = adjacent(527.2681, 569.7878, 480, 527.27);
    const [wholesale_price, total_wholesale] = adjacent(626.4807, 669.0004, 570, 626.49);
    const [retail_price, total_retail] = adjacent(725.6933, 768.213, 670, 725.7);
    if (unused.size) fail("Campo não reconhecido.");
    const parsed = agneStockRowSchema.safeParse({
      sku,
      description: desc.text,
      reference,
      reference_joined,
      barcode,
      unit,
      flag,
      quantity,
      unit_cost,
      total_cost,
      wholesale_price,
      total_wholesale,
      retail_price,
      total_retail,
      source_page: page,
    });
    if (!parsed.success) fail("Registro inválido.");
    rows.push(parsed.data!);
  }
  let summary: StockSummary | undefined;
  if (summaryIndex >= 0) {
    const tail = groups.slice(summaryIndex);
    if (
      tail.length !== 3 ||
      !close(tail[0]![0]!.y, dataGroups.at(-1)![0]!.y - 28.3465, 0.55) ||
      !close(tail[1]![0]!.y, tail[0]![0]!.y - 17.0078, 0.55) ||
      !close(tail[2]![0]!.y, tail[1]![0]!.y - 11.3386, 0.55)
    )
      fail("Totais do relatório fora da posição esperada.");
    const t = consume(tail[0]!),
      s = consume(tail[1]!),
      l = consume(tail[2]!);
    if (t.left(425.22)!.text !== "Totais" || s.left(425.22)!.text !== "Totais Estoque Por Loja")
      fail("Totais inválidos.");
    const reported_cost = toDecimal(t.right(569.7908)!);
    const reported_wholesale = toDecimal(t.right(654.8301)!);
    const reported_retail = toDecimal(t.right(751.2081)!);
    const store_code = l.take((i) => close(i.end, 14.2) && /^\d+$/.test(i.text))!.text;
    const store_name = l.left(51.05)!.text;
    const reported_quantity = toDecimal(l.right(481.9168)!);
    if (t.unused.size || s.unused.size || l.unused.size) fail("Resumo de loja não reconhecido.");
    summary = stockSummarySchema.parse({
      store_code,
      store_name,
      reported_quantity,
      reported_cost,
      reported_wholesale,
      reported_retail,
    });
  }
  return { company: company!, date: timestamp, rows, summary };
}
export const minor = (s: string) => BigInt(s.replace(".", ""));
export function decimalFromMinor(n: bigint) {
  const digits = (n < 0n ? -n : n).toString().padStart(3, "0");
  return (n < 0n ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2);
}
export function analyzeAgneStock(rows: readonly AgneStockRow[]) {
  let cost = 0n,
    wholesale = 0n,
    retail = 0n,
    quantity = 0n,
    positive = 0,
    negative = 0,
    zeroCost = 0,
    joined = 0;
  for (const r of rows) {
    const q = minor(r.quantity);
    quantity += q;
    cost += minor(r.total_cost);
    wholesale += minor(r.total_wholesale);
    retail += minor(r.total_retail);
    if (q > 0n) {
      positive++;
      if (minor(r.unit_cost) === 0n) zeroCost++;
    }
    if (q < 0n) negative++;
    if (r.reference_joined) joined++;
  }
  return {
    cost: decimalFromMinor(cost),
    wholesale: decimalFromMinor(wholesale),
    retail: decimalFromMinor(retail),
    quantity: decimalFromMinor(quantity),
    positive,
    negative,
    zero: rows.length - positive - negative,
    zeroCost,
    joined,
  };
}
