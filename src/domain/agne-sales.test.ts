import { describe, it, expect } from "vitest";
import {
  SALES_COLUMNS,
  parseSalesRows,
  parseSalesWorksheet,
  verifySalesWorkbook,
  salesImportSchema,
  analyzeAgneSales,
  classifySales,
} from "./agne-sales";
const header = ["📆 01/01/2026 até 30/12/2026 - Vendas Por Produto ↓ Quantidade"];
const one = [
  "00123",
  "Produto sintético",
  "R$ 100,00",
  "R$ 10,00",
  "10 %",
  "R$ 5,00",
  "R$ 2,00",
  "R$ 50,00",
  "R$ 36,00",
  "41.86 %",
  "2",
  "R$ 43,00",
  "R$ 10,00",
  "8,125",
  "R$ 86,00",
];
const two = [
  "002",
  "Outro produto",
  "R$ 12,00",
  "R$ 0,00",
  "0 %",
  "R$ 0,00",
  "R$ 0,00",
  "R$ 14,00",
  "-R$ 2,00",
  "-16.67 %",
  "1",
  "R$ 12,00",
  "R$ 12,00",
  "1",
  "R$ 12,00",
];
const footer = [
  "Totalizadores:",
  "TOTAL",
  "R$ 112,00",
  "R$ 10,00",
  "-",
  "R$ 5,00",
  "R$ 2,00",
  "R$ 64,00",
  "R$ 34,00",
  "-",
  "3",
  "R$ 55,00",
  "R$ 22,00",
  "9,13",
  "R$ 98,00",
];
const rows = () => [header, [...SALES_COLUMNS], one, two, footer];
const data = () => ({
  companyId: "30000000-0000-4000-8000-000000000001",
  sourceHash: "a".repeat(64),
  ...parseSalesRows(rows()),
});
const xml = (raw: string[][]) =>
  '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
  raw
    .map(
      (r, i) =>
        '<row r="' +
        (i + 1) +
        '">' +
        r
          .map(
            (v, c) =>
              '<c r="' + String.fromCharCode(65 + c) + (i + 1) + '" t="str"><v>' + v + "</v></c>",
          )
          .join("") +
        "</row>",
    )
    .join("") +
  "</sheetData></worksheet>";
describe("AGNE sales workbook", () => {
  it("preserves source totals, signed results and 3-decimal quantity", () => {
    const d = data();
    expect(d.rows[0]).toMatchObject({
      sku: "00123",
      quantity: "8.125",
      net_sales: "86.00",
      discount_rate: "10.00",
    });
    expect(d.rows[1]).toMatchObject({ result: "-2.00", result_rate: "-16.67" });
    expect(d.summary.quantity).toBe("9.130");
    expect(salesImportSchema.safeParse(d).success).toBe(true);
    expect(analyzeAgneSales(d.rows)).toMatchObject({
      gross: "112.00",
      net: "98.00",
      result: "34.00",
      quantity: "9.125",
      netMismatch: 1,
      resultMismatch: 0,
      netDifference: "1.00",
      negative: 1,
    });
  });
  it("assigns ABC using positive revenue and prior cumulative; zero or negative separate", () => {
    const a = data().rows[0]!;
    expect(
      classifySales([
        { ...a, sku: "a", net_sales: "80.00" },
        { ...a, sku: "b", net_sales: "15.00" },
        { ...a, sku: "c", net_sales: "5.00" },
        { ...a, sku: "d", net_sales: "0.00" },
        { ...a, sku: "e", net_sales: "-50.00" },
      ]).map((r) => r.abc),
    ).toEqual(["A", "B", "C", "N", "N"]);
    expect(classifySales([{ ...a, sku: "a", net_sales: "0.00" }])[0]?.abc).toBe("N");
  });
  it("checks duplicates, source order and invalid period", () => {
    const d = data();
    expect(
      salesImportSchema.safeParse({ ...d, rows: [d.rows[0], { ...d.rows[1], sku: "00123" }] })
        .success,
    ).toBe(false);
    expect(salesImportSchema.safeParse({ ...d, rows: [...d.rows].reverse() }).success).toBe(false);
    expect(salesImportSchema.safeParse({ ...d, periodStart: "2027-01-01" }).success).toBe(false);
    expect(() => parseSalesRows([header, [...SALES_COLUMNS], one])).toThrow();
  });
  it("rejects formulas, missing cells and DTD", () => {
    const x = xml(rows());
    expect(parseSalesWorksheet(x).rows).toHaveLength(2);
    expect(() => parseSalesWorksheet(x.replace("<v>00123", "<f>1+1</f><v>00123"))).toThrow();
    expect(() => parseSalesWorksheet(x.replace('r="B3"', 'r="B4"'))).toThrow();
    expect(() =>
      parseSalesWorksheet('<!DOCTYPE worksheet [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + x),
    ).toThrow();
  });
  it("verifies the exact report sheet and rejects external relationship", () => {
    const workbook =
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Vendas Por Produto ↓ Quantidade" r:id="rId1"/></sheets></workbook>';
    const rels =
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
    expect(() => verifySalesWorkbook(workbook, rels)).not.toThrow();
    expect(() =>
      verifySalesWorkbook(workbook, rels.replace("worksheets/sheet1.xml", "https://example.com")),
    ).toThrow();
  });
});
