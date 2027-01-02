import { describe, it, expect } from "vitest";
import { parseAgneStockPage, agneStockImportSchema, analyzeAgneStock } from "./agne-stock";
import type { PdfText } from "./agne-catalog";
const cell = (text: string, x: number, y: number, end = x + 20): PdfText => ({ text, x, y, end });
const number = (text: string, end: number, y: number) => cell(text, end - text.length * 5, y, end);
function fixture() {
  const y = 515.9499,
    z = y - 11.3386,
    t = z - 28.3465;
  return [
    cell("1 - EMPRESA TESTE", 14.2, 566.97),
    cell("Relatório Estoque Produto", 14.2, 552.8),
    cell("Data", 425.22, 566.97),
    cell(": 01/12/2026 às 12:00:00", 460.25, 566.97),
    ...(
      [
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
      ] as const
    ).map(([x, s]) => cell(s, x, 535.79)),
    cell("Relatório : [ 5055 ]", 14.2, 17.05),
    cell("Página : 1", 510.27, 17.05),
    cell("001", 14.2, y),
    cell("Produto referência unida ABC", 51.05, y, 326.01),
    cell("UN", 411.05, y),
    cell("L", 788.06, y),
    number("-2,00", 481.9138, y),
    cell("3,00 -6,00", 507.25, y, 569.7878),
    number("0,00", 626.4807, y),
    number("0,00", 669.0004, y),
    number("4,50", 725.6933, y),
    number("-9,00", 768.213, y),
    cell("002", 14.2, z),
    cell("Produto sem custo", 51.05, z),
    cell("ABC", 310, z, 326.01),
    cell("MT", 411.05, z),
    cell("L", 788.06, z),
    number("3,00", 481.9138, z),
    number("0,00", 527.2681, z),
    number("0,00", 569.7878, z),
    number("0,00", 626.4807, z),
    number("0,00", 669.0004, z),
    number("5,00", 725.6933, z),
    number("15,00", 768.213, z),
    cell("Totais", 425.22, t),
    number("-5,99", 569.7908, t),
    number("0,00", 654.8301, t),
    number("6,00", 751.2081, t),
    cell("Totais Estoque Por Loja", 425.22, t - 17.0078),
    number("1", 14.2, t - 28.3464),
    cell("Empresa teste", 51.05, t - 28.3464),
    number("1,00", 481.9168, t - 28.3464),
  ];
}
const parse = (items = fixture()) => parseAgneStockPage(items, 1, 841.92, 595.32);
function input() {
  const result = parse();
  return {
    companyId: "30000000-0000-4000-8000-000000000001",
    sourceHash: "a".repeat(64),
    reportCompany: result.company,
    pageCount: 1,
    pageDates: [result.date],
    rows: result.rows,
    summary: result.summary!,
  };
}
describe("AGNE estoque 5055", () => {
  it("parses signed balances, merged amount cells, merged reference and exact printed totals", () => {
    const p = parse();
    expect(p.rows[0]).toMatchObject({
      sku: "001",
      quantity: "-2.00",
      unit_cost: "3.00",
      total_cost: "-6.00",
      reference: null,
      reference_joined: true,
    });
    expect(p.rows[1]).toMatchObject({ reference: "ABC", reference_joined: false, unit: "MT" });
    expect(p.summary).toMatchObject({
      store_code: "1",
      reported_cost: "-5.99",
      reported_quantity: "1.00",
    });
    expect(analyzeAgneStock(p.rows)).toMatchObject({
      cost: "-6.00",
      retail: "6.00",
      quantity: "1.00",
      positive: 1,
      negative: 1,
      zeroCost: 1,
      joined: 1,
    });
    expect(agneStockImportSchema.safeParse(input()).success).toBe(true);
  });
  it("rejects missing and displaced columns", () => {
    expect(() => parse(fixture().filter((i) => i.text !== "-2,00"))).toThrow();
    expect(() =>
      parse(fixture().map((i) => (i.text === "3,00 -6,00" ? { ...i, x: 600 } : i))),
    ).toThrow();
    expect(() =>
      parse(fixture().map((i) => (i.text === "Página : 1" ? { ...i, text: "Página : 2" } : i))),
    ).toThrow();
  });
  it("rejects duplicate codes, invalid store, invalid page dates and unexpected keys", () => {
    const d = input();
    expect(agneStockImportSchema.safeParse({ ...d, rows: [...d.rows, d.rows[0]] }).success).toBe(
      false,
    );
    expect(
      agneStockImportSchema.safeParse({ ...d, summary: { ...d.summary, store_code: "2" } }).success,
    ).toBe(false);
    expect(
      agneStockImportSchema.safeParse({ ...d, pageDates: ["2026-02-30T12:00:00"] }).success,
    ).toBe(false);
    expect(
      agneStockImportSchema.safeParse({ ...d, rows: [{ ...d.rows[0], unknown: "a" }] }).success,
    ).toBe(false);
    expect(
      agneStockImportSchema.safeParse({
        ...d,
        pageCount: 2,
        pageDates: [d.pageDates[0], d.pageDates[0]],
      }).success,
    ).toBe(false);
  });
  it("rejects malformed summary layout and preserves absent summary for nonfinal pages", () => {
    expect(() => parse(fixture().filter((i) => i.text !== "Totais Estoque Por Loja"))).toThrow();
    const p = parse(fixture().filter((i) => i.y > 480 || i.y < 25));
    expect(p.summary).toBeUndefined();
  });
});
