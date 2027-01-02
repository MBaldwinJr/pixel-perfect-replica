import { z } from "zod";
import { SaxesParser } from "saxes";
import { MAX_AGNE_ROWS } from "./agne-catalog";

export const SALES_SHEET = "Vendas Por Produto ↓ Quantidade";
export const SALES_COLUMNS = [
  "Código",
  "Produto",
  "Venda Bruta",
  "Desconto",
  "% Desc.",
  "Devolução",
  "Frete",
  "Custo",
  "Resultado",
  "% Result.",
  "Clientes",
  "Ticket Médio",
  "Preço Médio",
  "Quantidade",
  "Venda Líquida",
] as const;
const clean = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/\p{Cc}/u.test(s));
const decimal = z.string().regex(/^-?\d{1,13}\.\d{2}$/);
const quantity = z.string().regex(/^-?\d{1,13}\.\d{3}$/);
const customers = z.string().regex(/^\d{1,12}$/);
const totalsDecimal = z.string().regex(/^-?\d{1,18}\.\d{2}$/);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + "T00:00:00Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
  });
export const salesRowSchema = z
  .object({
    sku: z.string().regex(/^\d{1,18}$/),
    description: clean(250),
    gross_sales: decimal,
    discount: decimal,
    discount_rate: decimal,
    returns: decimal,
    freight: decimal,
    cost: decimal,
    result: decimal,
    result_rate: decimal,
    customer_count: customers,
    avg_ticket: decimal,
    avg_price: decimal,
    quantity,
    net_sales: decimal,
    source_row: z
      .number()
      .int()
      .min(3)
      .max(MAX_AGNE_ROWS + 2),
  })
  .strict();
export const salesSummarySchema = z
  .object({
    gross_sales: totalsDecimal,
    discount: totalsDecimal,
    returns: totalsDecimal,
    freight: totalsDecimal,
    cost: totalsDecimal,
    result: totalsDecimal,
    customer_count: z.string().regex(/^\d{1,18}$/),
    avg_ticket: totalsDecimal,
    avg_price: totalsDecimal,
    quantity: z.string().regex(/^-?\d{1,18}\.\d{3}$/),
    net_sales: totalsDecimal,
  })
  .strict();
export type AgneSalesRow = z.infer<typeof salesRowSchema>;
export type SalesSummary = z.infer<typeof salesSummarySchema>;
export const salesImportSchema = z
  .object({
    companyId: z.string().uuid(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
    periodStart: isoDate,
    periodEnd: isoDate,
    summary: salesSummarySchema,
    rows: z.array(salesRowSchema).min(1).max(MAX_AGNE_ROWS),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.periodStart > d.periodEnd) ctx.addIssue({ code: "custom", message: "Período inválido." });
    const seen = new Set<string>();
    for (const [i, r] of d.rows.entries()) {
      if (seen.has(r.sku) || r.source_row !== i + 3) {
        ctx.addIssue({ code: "custom", message: "Código duplicado ou linha ausente." });
        return;
      }
      seen.add(r.sku);
    }
  });
export type AgneSalesImport = z.infer<typeof salesImportSchema>;

const brNumber = /^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,3})?$/;
function brDecimal(s: string, scale: number) {
  if (!brNumber.test(s)) throw new Error("Número do relatório inválido.");
  const [base, fraction = ""] = s.replaceAll(".", "").split(",");
  if (fraction.length > scale) throw new Error("Precisão incompatível.");
  return scale === 0 ? base! : base + "." + fraction.padEnd(scale, "0");
}
function money(s: string) {
  const m = /^(-?)R\$ (-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})$/.exec(s);
  if (!m || (m[1] && m[2]!.startsWith("-"))) throw new Error("Valor monetário inválido.");
  return brDecimal(m[1]! + m[2]!, 2);
}
function percent(s: string) {
  const m = /^(-?\d+)(?:\.(\d{1,2}))? %$/.exec(s);
  if (!m) throw new Error("Percentual inválido.");
  return m[1] + "." + (m[2] ?? "").padEnd(2, "0");
}
const str = (r: string[], i: number) => r[i]!;
function values(r: string[]) {
  return {
    gross_sales: money(str(r, 2)),
    discount: money(str(r, 3)),
    returns: money(str(r, 5)),
    freight: money(str(r, 6)),
    cost: money(str(r, 7)),
    result: money(str(r, 8)),
    customer_count: brDecimal(str(r, 10), 0),
    avg_ticket: money(str(r, 11)),
    avg_price: money(str(r, 12)),
    quantity: brDecimal(str(r, 13), 3),
    net_sales: money(str(r, 14)),
  };
}
export function parseSalesRows(raw: string[][]) {
  if (raw.length < 4 || raw.length > MAX_AGNE_ROWS + 3)
    throw new Error("Quantidade de linhas incompatível.");
  const title =
    /^(?:📆\s*)?(\d{2})\/(\d{2})\/(\d{4}) até (\d{2})\/(\d{2})\/(\d{4}) - Vendas Por Produto ↓ Quantidade$/.exec(
      raw[0]?.[0] ?? "",
    );
  if (!title || raw[0]?.length !== 1)
    throw new Error("Título ou período de vendas não reconhecido.");
  const periodStart = isoDate.parse(`${title[3]}-${title[2]}-${title[1]}`),
    periodEnd = isoDate.parse(`${title[6]}-${title[5]}-${title[4]}`);
  if (
    raw[1]?.length !== 15 ||
    !SALES_COLUMNS.every((v, i) => raw[1]?.[i]?.replace(/\s+/g, " ") === v)
  )
    throw new Error("Colunas do relatório não reconhecidas.");
  const footer = raw.at(-1)!;
  if (
    footer.length !== 15 ||
    footer[0] !== "Totalizadores:" ||
    footer[1] !== "TOTAL" ||
    footer[4] !== "-" ||
    footer[9] !== "-"
  )
    throw new Error("Totalizadores ausentes ou inválidos.");
  const rows = raw.slice(2, -1).map((r, i) => {
    if (r.length !== 15) throw new Error(`Linha ${i + 3} incompleta.`);
    return salesRowSchema.parse({
      sku: r[0],
      description: r[1],
      ...values(r),
      discount_rate: percent(str(r, 4)),
      result_rate: percent(str(r, 9)),
      source_row: i + 3,
    });
  });
  return { periodStart, periodEnd, rows, summary: salesSummarySchema.parse(values(footer)) };
}
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
function xmlParser() {
  const p = new SaxesParser({ xmlns: true });
  p.on("doctype", () => {
    throw new Error("DTD não permitido.");
  });
  p.on("error", () => {
    throw new Error("XML incompatível.");
  });
  return p;
}
/** The exact single-sheet export from AGNE, not a general XLSX engine. */
export function verifySalesWorkbook(workbook: string, rels: string) {
  const p = xmlParser();
  let sheetCount = 0,
    id = "",
    root = false,
    depth = 0;
  p.on("opentag", (t) => {
    if (++depth > 32) throw new Error("Estrutura de pasta excessiva.");
    if (depth === 1) {
      root = t.local === "workbook" && t.uri === NS;
      if (!root) throw new Error("Pasta de trabalho inválida.");
    }
    if (t.local === "sheet" && t.uri === NS) {
      sheetCount++;
      const name = t.attributes["name"]?.value;
      id =
        Object.values(t.attributes).find((a) => a.local === "id" && a.uri === REL_NS)?.value ?? "";
      if (name !== SALES_SHEET || !/^rId\d+$/.test(id))
        throw new Error("Planilha de vendas não reconhecida.");
    }
  });
  p.on("closetag", () => {
    depth--;
  });
  p.write(workbook).close();
  if (!root || sheetCount !== 1)
    throw new Error("Envie a exportação original de uma única planilha.");
  const q = xmlParser();
  let matches = 0;
  q.on("opentag", (t) => {
    if (t.local === "Relationship" && t.uri === PKG_NS && t.attributes["Id"]?.value === id) {
      if (
        t.attributes["Type"]?.value !== REL_NS + "/worksheet" ||
        t.attributes["Target"]?.value !== "worksheets/sheet1.xml" ||
        t.attributes["TargetMode"]?.value
      )
        throw new Error("Vínculo de planilha inválido.");
      matches++;
    }
  });
  q.write(rels).close();
  if (matches !== 1) throw new Error("Vínculo de planilha ausente.");
}
export function parseSalesWorksheet(xml: string) {
  const p = xmlParser(),
    stack: string[] = [],
    rows: string[][] = [];
  let table = false,
    tableCount = 0,
    row: string[] | null = null,
    cell = false,
    valueCount = 0,
    value = "",
    type = "",
    nodes = 0;
  const fail = () => {
    throw new Error("Estrutura do relatório de vendas inválida.");
  };
  p.on("opentag", (t) => {
    if (++nodes > 1000000 || stack.length > 32) fail();
    const parent = stack.at(-1);
    if (!stack.length && (t.local !== "worksheet" || t.uri !== NS)) fail();
    if (t.local === "sheetData" && t.uri === NS) {
      if (parent !== "worksheet" || ++tableCount !== 1) fail();
      table = true;
    } else if (table) {
      if (t.uri !== NS) fail();
      if (t.local === "row" && parent === "sheetData") {
        if (
          rows.length >= MAX_AGNE_ROWS + 3 ||
          t.attributes["r"]?.value !== String(rows.length + 1)
        )
          fail();
        row = [];
      } else if (t.local === "c" && parent === "row" && row) {
        if (
          row.length >= 15 ||
          t.attributes["r"]?.value !==
            String.fromCharCode(65 + row.length) + String(rows.length + 1)
        )
          fail();
        type = t.attributes["t"]?.value ?? "n";
        if (type !== "n" && type !== "str") fail();
        cell = true;
        valueCount = 0;
        value = "";
      } else if (t.local === "v" && parent === "c" && cell) {
        if (++valueCount !== 1) fail();
      } else fail(); // formulas, inline rich text, blank cells and unknown data rejected
    }
    stack.push(t.local);
  });
  p.on("text", (text) => {
    if (table && stack.at(-1) === "v") {
      value += text;
      if (value.length > 1000) fail();
    } else if (table && text.trim()) fail();
  });
  p.on("closetag", (t) => {
    if (table && t.local === "c") {
      if (!cell || !row || valueCount !== 1 || !value.trim()) fail();
      row!.push(value.trim());
      cell = false;
    }
    if (table && t.local === "row") {
      if (!row) fail();
      rows.push(row!);
      row = null;
    }
    if (table && t.local === "sheetData") table = false;
    stack.pop();
  });
  p.write(xml).close();
  if (tableCount !== 1) fail();
  return parseSalesRows(rows);
}
const cents = (s: string) => BigInt(s.replace(".", ""));
function decimalFrom(n: bigint, scale = 2) {
  const t = (n < 0n ? -n : n).toString().padStart(scale + 1, "0");
  return (n < 0n ? "-" : "") + t.slice(0, -scale) + "." + t.slice(-scale);
}
export function analyzeAgneSales(rows: readonly AgneSalesRow[]) {
  let gross = 0n,
    discount = 0n,
    returns = 0n,
    net = 0n,
    cost = 0n,
    result = 0n,
    freight = 0n,
    quantity = 0n,
    customerCount = 0n,
    avgTicket = 0n,
    avgPrice = 0n,
    negative = 0,
    zeroNet = 0,
    positiveZeroCost = 0,
    netMismatch = 0,
    resultMismatch = 0;
  for (const r of rows) {
    const g = cents(r.gross_sales),
      d = cents(r.discount),
      v = cents(r.returns),
      n = cents(r.net_sales),
      c = cents(r.cost),
      p = cents(r.result);
    gross += g;
    discount += d;
    returns += v;
    net += n;
    cost += c;
    result += p;
    freight += cents(r.freight);
    quantity += cents(r.quantity);
    customerCount += BigInt(r.customer_count);
    avgTicket += cents(r.avg_ticket);
    avgPrice += cents(r.avg_price);
    if (p < 0n) negative++;
    if (n === 0n) zeroNet++;
    if (n > 0n && c === 0n) positiveZeroCost++;
    if (g - d - v !== n) netMismatch++;
    if (n - c !== p) resultMismatch++;
  }
  return {
    gross: decimalFrom(gross),
    discount: decimalFrom(discount),
    returns: decimalFrom(returns),
    net: decimalFrom(net),
    cost: decimalFrom(cost),
    result: decimalFrom(result),
    freight: decimalFrom(freight),
    quantity: decimalFrom(quantity, 3),
    customerCount: customerCount.toString(),
    avgTicket: decimalFrom(avgTicket),
    avgPrice: decimalFrom(avgPrice),
    negative,
    zeroNet,
    positiveZeroCost,
    netMismatch,
    resultMismatch,
    netDifference: decimalFrom(net - (gross - discount - returns)),
    resultDifference: decimalFrom(result - (net - cost)),
  };
}
export type AbcClass = "A" | "B" | "C" | "N";
export function classifySales(rows: readonly AgneSalesRow[]) {
  const ranked = [...rows].sort((a, b) => {
    const diff = cents(b.net_sales) - cents(a.net_sales);
    return diff > 0n ? 1 : diff < 0n ? -1 : a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0;
  });
  const total = ranked.reduce(
    (n, r) => n + (cents(r.net_sales) > 0n ? cents(r.net_sales) : 0n),
    0n,
  );
  let cumulative = 0n;
  return ranked.map((r) => {
    const n = cents(r.net_sales);
    const abc: AbcClass =
      n <= 0n
        ? "N"
        : cumulative * 100n < total * 80n
          ? "A"
          : cumulative * 100n < total * 95n
            ? "B"
            : "C";
    if (n > 0n) cumulative += n;
    return { sku: r.sku, abc, net_sales: r.net_sales };
  });
}
