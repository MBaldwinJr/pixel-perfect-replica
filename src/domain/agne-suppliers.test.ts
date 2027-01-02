import { describe, it, expect } from "vitest";
import {
  parseAgneSupplierPage,
  analyzeAgneSuppliers,
  agneSupplierImportSchema,
} from "./agne-suppliers";
import type { PdfText } from "./agne-catalog";

const cell = (text: string, x: number, y: number): PdfText => ({ text, x, y, end: x + 20 });
function fixture(page = 1) {
  return [
    cell("Empresa sintética", 14.2, 813.57),
    cell("Relatório de Fornecedores Cadastrados", 14.2, 793.73),
    cell("Data", 396.88, 793.73),
    cell(": 01/12/2026 às 12:00:00", 431.9, 793.73),
    ...(
      [
        [14.2, "Código"],
        [56.72, "Nome"],
        [340.19, "Pessoa"],
        [396.88, "CNPJ/CPF"],
        [510.27, "Status"],
      ] as const
    ).map(([x, t]) => cell(t, x, 776.72)),
    cell("Relatório : [ 0004 ]", 14.2, 17.04),
    cell("Página : " + page, 510.27, 17.04),
    cell("001", 14.2, 756.88),
    cell("Empresa teste A", 56.72, 756.88),
    cell("Jurídica", 340.19, 756.88),
    cell("11.222.333/0001-81", 396.88, 756.88),
    cell("Ativo", 510.27, 756.88),
    cell("002", 14.2, 742.7068),
    cell("Empresa teste B", 56.72, 742.7068),
    cell("11.222.333/0001-81", 396.88, 742.7068),
    cell("Inativo", 510.27, 742.7068),
    cell("003", 14.2, 728.5336),
    cell("Pessoa teste", 56.72, 728.5336),
    cell("Física", 340.19, 728.5336),
    cell("123.456.789-00", 396.88, 728.5336),
    cell("Ativo", 510.27, 728.5336),
    cell("004", 14.2, 714.3604),
    cell("Sem documento", 56.72, 714.3604),
    cell("Ativo", 510.27, 714.3604),
  ];
}
const parse = (items = fixture()) => parseAgneSupplierPage(items, 1, 595.32, 841.92);
const envelope = (rows: ReturnType<typeof parse>["rows"]) => ({
  companyId: "30000000-0000-4000-8000-000000000001",
  sourceHash: "a".repeat(64),
  reportCompany: "Empresa sintética",
  reportDate: "2026-12-01T12:00:00",
  pageCount: 1,
  rows,
});
describe("AGNE supplier report 0004", () => {
  it("preserves duplicate CNPJ, blank declared type, inactive status and strips CPF", () => {
    const result = parse();
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0]).toMatchObject({
      code: "001",
      cnpj: "11222333000181",
      person_type: "legal",
      status: "active",
    });
    expect(result.rows[1]).toMatchObject({
      cnpj: "11222333000181",
      person_type: null,
      status: "inactive",
    });
    expect(result.rows[2]).toMatchObject({ document_kind: "cpf", cnpj: null });
    expect(JSON.stringify(result)).not.toContain("123.456.789-00");
    expect(JSON.stringify(result)).not.toContain("12345678900");
    expect(analyzeAgneSuppliers(result.rows)).toMatchObject({
      suppliers: 4,
      active: 3,
      inactive: 1,
      cpf: 1,
      missingDocument: 1,
      missingType: 2,
      repeatedCnpj: 2,
      validDistinctCnpj: 1,
    });
  });
  it("recognizes the observed doubled printed page number but preserves both numbers", () => {
    expect(parseAgneSupplierPage(fixture(4), 3, 595.32, 841.92).rows[0]).toMatchObject({
      source_page: 3,
      printed_page: 4,
    });
    expect(() => parseAgneSupplierPage(fixture(7), 3, 595.32, 841.92)).toThrow();
  });
  it("rejects unknown layouts and missing or unexpected cells", () => {
    expect(() => parse(fixture().filter((i) => i.text !== "Pessoa"))).toThrow();
    expect(() => parse(fixture().filter((i) => i.text !== "001"))).toThrow();
    expect(() => parse([...fixture(), cell("unknown", 100, 756.88)])).toThrow();
    expect(() =>
      parse(fixture().map((i) => (i.text === "Ativo" ? { ...i, text: "Indefinido" } : i))),
    ).toThrow();
  });
  it("rejects duplicated supplier codes, injected CPF fields and incomplete pages", () => {
    const result = parse();
    expect(agneSupplierImportSchema.safeParse(envelope(result.rows)).success).toBe(true);
    expect(
      agneSupplierImportSchema.safeParse(envelope([result.rows[0]!, result.rows[0]!])).success,
    ).toBe(false);
    expect(
      agneSupplierImportSchema.safeParse({ ...envelope(result.rows), pageCount: 2 }).success,
    ).toBe(false);
    expect(
      agneSupplierImportSchema.safeParse({
        ...envelope(result.rows),
        rows: [{ ...result.rows[0], cpf: "12345678900" }],
      }).success,
    ).toBe(false);
  });
});
