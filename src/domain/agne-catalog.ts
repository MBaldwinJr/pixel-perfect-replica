import { z } from "zod";

export const MAX_AGNE_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_AGNE_PAGES = 400;
export const MAX_AGNE_ROWS = 20000;
export const MAX_AGNE_PAYLOAD_BYTES = 8 * 1024 * 1024;

const cleanText = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine((s) => !/\p{Cc}/u.test(s));
const decimal = z.string().regex(/^-?\d{1,13}\.\d{2}$/);
export const agneProductSchema = z.object({
  sku: z.string().regex(/^\d{1,18}$/),
  barcode: cleanText(80).nullable(),
  description: cleanText(200),
  ncm: z.string().regex(/^\d{8}$/),
  cest: z
    .string()
    .regex(/^\d{7}$/)
    .nullable(),
  st_flag: z.enum(["S", "N"]),
  icms_rate: decimal,
  mva_rate: decimal,
  base_reduction: decimal,
  last_purchase: decimal,
  real_cost: decimal,
  sale_price: decimal,
  source_page: z.number().int().min(1).max(MAX_AGNE_PAGES),
});
export type AgneProductInput = z.infer<typeof agneProductSchema>;
export const agneImportSchema = z
  .object({
    companyId: z.string().uuid(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
    reportCompany: cleanText(200),
    pageCount: z.number().int().min(1).max(MAX_AGNE_PAGES),
    rows: z.array(agneProductSchema).min(1).max(MAX_AGNE_ROWS),
  })
  .superRefine((data, ctx) => {
    const codes = new Set<string>();
    for (const row of data.rows) {
      if (codes.has(row.sku) || row.source_page > data.pageCount) {
        ctx.addIssue({
          code: "custom",
          message: "Código interno duplicado ou página inválida.",
          path: ["rows"],
        });
        return;
      }
      codes.add(row.sku);
    }
  });
export type AgneImportInput = z.infer<typeof agneImportSchema>;

export type PdfText = { text: string; x: number; y: number; end: number };
export type AgneParsedPage = { company: string; rows: AgneProductInput[]; joinedFields: number };
const close = (a: number, b: number, tolerance = 0.8) => Math.abs(a - b) < tolerance;
const amountPattern = /^-?\d+(?:\.\d{3})*,\d{2}$/;
const pairPattern = /^(-?\d+(?:\.\d{3})*,\d{2})\s*(-?\d+(?:\.\d{3})*,\d{2})$/;
function decimalBR(s: string) {
  if (!amountPattern.test(s)) throw new Error("Valor decimal não reconhecido.");
  return s.replaceAll(".", "").replace(",", ".");
}

/**
 * Rave/AGNE report 5067, A4 landscape. It uses positioned text, sometimes
 * joining the description with NCM or adjacent monetary cells. Require column
 * anchors and exact right edges for these specific joined cases. Never silently
 * skip a row or infer a missing NCM from arbitrary trailing digits.
 */
export function parseAgnePage(
  items: PdfText[],
  page: number,
  width: number,
  height: number,
): AgneParsedPage {
  const fail = (reason: string): never => {
    throw new Error(`Página ${page}: ${reason}`);
  };
  if (!close(width, 841.92, 2) || !close(height, 595.32, 2))
    fail("formato de página diferente do relatório 5067.");
  const texts = items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text);
  const account = texts.find((i) => close(i.x, 14.17) && close(i.y, 567));
  if (
    !account ||
    !texts.some((i) => i.text === "Relação de Produtos" && close(i.y, 552.8)) ||
    !texts.some((i) => i.text === "Filtro: (Todos)") ||
    !texts.some((i) => /^Relatório:\s*\[\s*5067\s*\]$/.test(i.text)) ||
    !texts.some((i) => /^Pág\.:\s*(\d+)$/.exec(i.text)?.[1] === String(page))
  )
    fail("cabeçalho, filtro ou número do relatório/página não reconhecido.");
  const headers = [
    [14.17, "Código"],
    [51.07, "Cód Barra"],
    [127.56, "Descrição"],
    [453.56, "NCM"],
    [504.57, "CEST"],
    [552.76, "ST"],
    [572.6, "ICMS"],
    [603.8, "MVA"],
    [632.2, "Red.Bs"],
    [669, "Ult.Comp"],
    [714.4, "Custo Real"],
    [768.4, "Vlr.Venda"],
  ] as const;
  if (
    !headers.every(([x, t]) =>
      texts.some((i) => close(i.x, x) && close(i.y, 538.6) && i.text === t),
    )
  )
    fail("colunas do relatório não reconhecidas.");
  const groups: PdfText[][] = [];
  for (const item of texts.filter((i) => i.y < 529 && i.y > 39)) {
    const row = groups.find((g) => close(g[0]!.y, item.y, 0.35));
    if (row) row.push(item);
    else groups.push([item]);
  }
  groups.sort((a, b) => b[0]!.y - a[0]!.y);
  const rows: AgneProductInput[] = [];
  let joinedFields = 0;
  for (const group of groups) {
    const unused = new Set(group);
    const take = (predicate: (i: PdfText) => boolean, required = true): PdfText | undefined => {
      const found = [...unused].filter(predicate);
      if (found.length > 1 || (required && found.length !== 1))
        fail("linha com coluna ambígua ou ausente.");
      if (found[0]) unused.delete(found[0]);
      return found[0];
    };
    const sku = take((i) => close(i.x, 14.17) && /^\d+$/.test(i.text))!.text;
    const barcode = take((i) => close(i.x, 51.07), false)?.text ?? null;
    const desc = take((i) => close(i.x, 127.56))!;
    let description = desc.text,
      ncm = take((i) => close(i.x, 453.56) && /^\d{8}$/.test(i.text), false)?.text;
    if (!ncm) {
      const suffix = /(\d{8})$/.exec(description);
      if (!suffix || !close(desc.end, 493.56, 0.9) || description.length <= 8)
        fail("NCM unido à descrição sem ponto final válido.");
      ncm = suffix![1]!;
      description = description.slice(0, -8).trim();
      joinedFields++;
    }
    const cest = take((i) => close(i.x, 504.57), false)?.text ?? null;
    const st_flag = take((i) => close(i.x, 552.76))!.text;
    const numberAt = (end: number, required = true) =>
      take((i) => close(i.end, end, 0.85) && amountPattern.test(i.text), required)?.text;
    const adjacent = (
      left: number,
      right: number,
      minX: number,
      maxX: number,
    ): [string, string] => {
      const separate1 = numberAt(left, false),
        separate2 = numberAt(right, false);
      if (separate1 && separate2) return [decimalBR(separate1), decimalBR(separate2)];
      if (separate1 || separate2) fail("colunas decimais incompletas.");
      const merged = take(
        (i) => close(i.end, right, 0.85) && i.x >= minX && i.x < maxX && pairPattern.test(i.text),
      )!;
      const pair = pairPattern.exec(merged.text)!;
      joinedFields++;
      return [decimalBR(pair[1]!), decimalBR(pair[2]!)];
    };
    const [icms_rate, mva_rate] = adjacent(595.28, 623.62, 565, 580);
    const [base_reduction, last_purchase] = adjacent(660.47, 705.83, 630, 650);
    const real_cost = decimalBR(numberAt(759.69)!);
    const sale_price = decimalBR(numberAt(807.87)!);
    if (unused.size) fail("linha possui fragmentos adicionais não interpretados.");
    const parsed = agneProductSchema.safeParse({
      sku,
      barcode,
      description,
      ncm,
      cest,
      st_flag,
      icms_rate,
      mva_rate,
      base_reduction,
      last_purchase,
      real_cost,
      sale_price,
      source_page: page,
    });
    if (!parsed.success) fail("registro com campos incompatíveis.");
    rows.push(parsed.data!);
  }
  if (!rows.length) fail("nenhum produto identificado.");
  return { company: account!.text, rows, joinedFields };
}

export function analyzeAgneRows(rows: readonly AgneProductInput[]) {
  const barcodeCounts = new Map<string, number>();
  for (const row of rows)
    if (row.barcode) barcodeCounts.set(row.barcode, (barcodeCounts.get(row.barcode) ?? 0) + 1);
  return {
    products: rows.length,
    st: rows.filter((r) => r.st_flag === "S").length,
    missingBarcode: rows.filter((r) => !r.barcode).length,
    repeatedBarcode: rows.filter((r) => r.barcode && (barcodeCounts.get(r.barcode) ?? 0) > 1)
      .length,
    missingCest: rows.filter((r) => r.cest === null).length,
    zeroNcm: rows.filter((r) => r.ncm === "00000000").length,
    zeroCest: rows.filter((r) => r.cest === "0000000").length,
    zeroCost: rows.filter((r) => Number(r.real_cost) === 0).length,
    negativeCost: rows.filter((r) => Number(r.real_cost) < 0).length,
    zeroSale: rows.filter((r) => Number(r.sale_price) === 0).length,
  };
}
