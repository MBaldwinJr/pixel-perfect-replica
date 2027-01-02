import { describe, it, expect } from "vitest";
import { parseAgnePage, analyzeAgneRows, agneImportSchema, type PdfText } from "./agne-catalog";

const cell = (text: string, x: number, y: number, end = x + 20): PdfText => ({ text, x, y, end });
function sample() {
  return [
    cell("Empresa Teste", 14.17, 567),
    cell("Relação de Produtos", 255, 552.8),
    cell("Filtro: (Todos)", 538, 552.8),
    ...(
      [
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
      ] as const
    ).map(([x, t]) => cell(t, x, 538.6)),
    cell("Relatório: [ 5067 ]", 14, 25),
    cell("Pág.: 1", 780, 25),
    cell("001", 14.17, 521),
    cell("123", 51.07, 521),
    cell("Produto exemplo", 127.56, 521),
    cell("12345678", 453.56, 521, 493.56),
    cell("0123456", 504.57, 521),
    cell("S", 552.76, 521),
    cell("17,00", 572.8, 521, 595.28),
    cell("100,00", 596, 521, 623.62),
    cell("0,00", 643, 521, 660.47),
    cell("1.234,56", 670, 521, 705.83),
    cell("-1,25", 735, 521, 759.69),
    cell("2.345,67", 769, 521, 807.87),
    cell("002", 14.17, 509),
    cell("Outro produto 00000000", 127.56, 509, 493.56),
    cell("N", 552.76, 509),
    cell("17,00100,00", 572.8, 509, 623.62),
    cell("0,00 11.336,00", 642.9, 509, 705.83),
    cell("0,00", 742, 509, 759.69),
    cell("0,00", 790, 509, 807.87),
  ];
}
const parse = (items = sample()) => parseAgnePage(items, 1, 841.92, 595.32);
describe("AGNE report 5067 layout", () => {
  it("preserves leading zeros, missing fields, joined cells and signed Brazilian decimals", () => {
    const result = parse();
    expect(result.rows).toHaveLength(2);
    expect(result.joinedFields).toBe(3);
    expect(result.rows[0]).toMatchObject({
      sku: "001",
      barcode: "123",
      ncm: "12345678",
      cest: "0123456",
      last_purchase: "1234.56",
      real_cost: "-1.25",
      sale_price: "2345.67",
    });
    expect(result.rows[1]).toMatchObject({
      description: "Outro produto",
      ncm: "00000000",
      barcode: null,
      cest: null,
      icms_rate: "17.00",
      mva_rate: "100.00",
      last_purchase: "11336.00",
    });
    expect(analyzeAgneRows(result.rows)).toMatchObject({
      products: 2,
      zeroNcm: 1,
      negativeCost: 1,
      zeroCost: 1,
      zeroSale: 1,
      missingBarcode: 1,
    });
  });
  it("rejects another report, unsupported columns, missing and stray fragments", () => {
    expect(() => parse(sample().filter((i) => i.text !== "Relatório: [ 5067 ]"))).toThrow(
      /cabeçalho/,
    );
    expect(() => parse(sample().filter((i) => i.text !== "CEST"))).toThrow(/colunas/);
    expect(() => parse(sample().filter((i) => i.text !== "-1,25"))).toThrow();
    expect(() => parse([...sample(), cell("fragment", 350, 521)])).toThrow(/fragmentos/);
    expect(() => parseAgnePage(sample(), 2, 841.92, 595.32)).toThrow();
  });
  it("refuses duplicate codes and out-of-range pages before upload", () => {
    const rows = parse().rows;
    const input = {
      companyId: "30000000-0000-4000-8000-000000000001",
      sourceHash: "a".repeat(64),
      reportCompany: "Empresa Teste",
      pageCount: 1,
      rows,
    };
    expect(agneImportSchema.safeParse(input).success).toBe(true);
    expect(agneImportSchema.safeParse({ ...input, rows: [rows[0], rows[0]] }).success).toBe(false);
    expect(
      agneImportSchema.safeParse({ ...input, rows: [{ ...rows[0], source_page: 2 }] }).success,
    ).toBe(false);
    expect(
      agneImportSchema.safeParse({ ...input, rows: [{ ...rows[0], real_cost: "1.123" }] }).success,
    ).toBe(false);
  });
});
