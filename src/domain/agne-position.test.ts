import { describe, it, expect } from "vitest";
import {
  parsePositionPage,
  positionImportSchema,
  analyzePosition,
  positionFlags,
  type PositionRow,
} from "./agne-position";
import type { PdfText } from "./agne-catalog";
const c = (text: string, x: number, y: number, end = x + 20): PdfText => ({ text, x, y, end });
const header = [
  c("Empresa sintética", 102.75, 803.25),
  c("CNPJ:", 102, 792),
  c("12.345.678/0001-95", 129, 791.25),
  c("Emitido em:", 387.75, 755.25),
  c("31/12/2026", 443.25, 755.25),
  c("15:00:00", 515.25, 755.25),
  c("Relatório de Posição de Estoque", 226.5, 737.25),
  ...[
    [36, "Código"],
    [72, "Nome Produto"],
    [357.75, "UN"],
    [390, "Estoque"],
    [444.75, "Valor"],
    [493.5, "Total"],
  ].map(([x, s]) => c(String(s), Number(x), 718.5)),
];
const footer = [
  c("AGNE - www.agne.com.br", 30.75, 32.25),
  c("1 /", 235.5, 32.25),
  c("1", 249.75, 32.25),
];
function row(sku: string, desc: string, q: string, v: string, t: string, n: number) {
  const y = 705.75 - n * 10.5;
  return [
    c(sku, 38.25, y),
    c(desc, 72, y, 300),
    c("UN", 364.5, y, 376),
    c(q, 400, y, 424.3),
    c(v, 455, y, 473.8),
    c(t, 490, y, 520.9),
  ];
}
function totals(n: number, q: string, t: string) {
  const y = 705.75 - (n - 1) * 10.5 - 14.25;
  return [
    c("Total Itens:", 39.75, y),
    c("Tot Estoque", 357.75, y),
    c("Total", 444.75, y),
    c(String(n), 79.5, y - 9),
    c(q, 350.25, y - 9.75),
    c("R$ " + t, 421.5, y - 9),
    c("Filtros:", 30, y - 25.5),
    c("Listar Geral", 30, y - 35.25),
    c("Valor utilizado: Última Compra", 30, y - 45),
    c("Data da Posição:: 31/12/2025", 30, y - 54.75),
    c("Sem Filtro de Empresa", 30, y - 64.5),
  ];
}
const parse = (a: PdfText[]) => parsePositionPage(a, 1, 1, 595.5, 842.25);
function input(a: PdfText[]) {
  const r = parse(a);
  return {
    companyId: "00000000-0000-4000-8000-000000000001",
    sourceHash: "a".repeat(64),
    companyName: r.companyName,
    reportCnpj: r.cnpj,
    emittedAt: r.emittedAt,
    pageCount: 1,
    summary: r.summary,
    rows: r.rows,
  };
}
const simple = [
  ...header,
  ...row("001", "Produto", "10,00", "2,00", "20,00", 0),
  ...totals(1, "10,00", "20,00"),
  ...footer,
];
describe("AGNE historical stock position", () => {
  it("reads historical date, printed valuation, unfiltered scope and CNPJ separately", () => {
    const r = positionImportSchema.parse(input(simple));
    expect(r).toMatchObject({
      reportCnpj: "12345678000195",
      summary: {
        position_date: "2025-12-31",
        valuation: "Última Compra",
        scope: "Sem Filtro de Empresa",
        declared_value: "20.00",
      },
      rows: [{ sku: "001", quantity: "10.00", unit_value: "2.00" }],
    });
  });
  it("recovers merged decimal columns and merged quantity without inventing description digits", () => {
    let a = [
      ...header,
      ...row("001", "Produto G3", "0,00", "5,45", "0,00", 0),
      ...row("002", "Produto grande", "99.937,00", "13,75", "1.374.133,75", 1),
      ...totals(2, "99.937,00", "1.374.133,75"),
      ...footer,
    ];
    a = a
      .filter(
        (i) =>
          !(i.y === 705.75 && i.x === 400) && !(i.y === 695.25 && (i.x === 455 || i.x === 490)),
      )
      .map((i) => (i.text === "Produto G3" ? { ...i, text: "Produto G30,00", end: 424.3 } : i));
    a.push(c("13,751.374.133,75", 453.75, 695.25, 520.9));
    const r = positionImportSchema.parse(input(a));
    expect(r.rows[0]).toMatchObject({
      description: "Produto G3",
      quantity: "0.00",
      joined_fields: true,
    });
    expect(r.rows[1]).toMatchObject({
      reported_total: "1374133.75",
      unit_value: "13.75",
      joined_fields: true,
    });
    expect(analyzePosition(r.rows)).toMatchObject({ large: 1, without_large: "0.00", joined: 2 });
  });
  it("rejects ambiguous merged quantities when price cannot corroborate", () => {
    const a = [
      ...header,
      ...row("001", "Produto G3", "10,00", "0,00", "0,00", 0),
      ...totals(1, "10,00", "0,00"),
      ...footer,
    ]
      .filter((i) => !(i.y === 705.75 && i.x === 400))
      .map((i) => (i.text === "Produto G3" ? { ...i, text: "Produto G310,00", end: 424.3 } : i));
    expect(() => parse(a)).toThrow("ambígua");
  });
  it("preserves monetary rounding variance but rejects wrong quantity or excessive value variance", () => {
    const r = input(simple);
    expect(
      positionImportSchema.safeParse({ ...r, summary: { ...r.summary, declared_value: "19.99" } })
        .success,
    ).toBe(true);
    expect(
      positionImportSchema.safeParse({ ...r, summary: { ...r.summary, declared_value: "19.98" } })
        .success,
    ).toBe(false);
    expect(
      positionImportSchema.safeParse({ ...r, summary: { ...r.summary, declared_quantity: "9.99" } })
        .success,
    ).toBe(false);
  });
  it("rejects unknown layout, wrong page and missing scope", () => {
    expect(() => parse(simple.filter((i) => i.text !== "Sem Filtro de Empresa"))).toThrow();
    expect(() => parse(simple.map((i) => (i.text === "1 /" ? { ...i, text: "2 /" } : i)))).toThrow(
      "Rodapé",
    );
    expect(() => parsePositionPage(simple, 1, 1, 842, 595)).toThrow("Formato");
  });
  it("flags negative stock, missing value and arithmetic anomalies without deleting rows", () => {
    const r: PositionRow = {
      sku: "001",
      description: "Produto",
      unit: "UN",
      quantity: "-2.00",
      unit_value: "3.00",
      reported_total: "-6.00",
      joined_fields: false,
      source_page: 1,
    };
    expect(positionFlags(r).negative).toBe(true);
    const rows = [
      r,
      { ...r, sku: "002", quantity: "2.00", unit_value: "0.00", reported_total: "0.00" },
      { ...r, sku: "003", quantity: "2.00", reported_total: "7.00" },
      { ...r, sku: "004", quantity: "2.00", reported_total: "6.00" },
    ];
    expect(analyzePosition(rows)).toMatchObject({
      negative: 1,
      zero_cost: 1,
      arithmetic: 1,
      review: 3,
      row_value: "7.00",
      without_review: "6.00",
    });
  });
});
