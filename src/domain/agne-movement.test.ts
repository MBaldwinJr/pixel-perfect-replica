import { describe, expect, it } from "vitest";
import { MovementAccumulator, movementImportSchema, movementStats } from "./agne-movement";
import type { PdfText } from "./agne-catalog";
const c = (text: string, x: number, y: number, end = x + 20): PdfText => ({ text, x, y, end });
const num = (text: string, end: number, y: number) => c(text, end - 20, y, end);
const header = (p: number) => [
  c("Relação Movimento por Produto", 28.38, 566.97),
  c("Período: 01/01/2026 - 05/01/2026", 226.8, 566.97),
  ...[
    "Código",
    "Descrição",
    "Data",
    "Hora",
    "Nro",
    "Clie",
    "Oper",
    "Quantidade",
    "Saldo Est",
    "Valor",
  ].map((s, i) => c(s, 28 + i * 70, 547.13)),
  c("Relatório:", 28.37, 17.05),
  c("[5068]", 73.73, 17.05),
  c("AGNE", 368.53, 17.05),
  c("Pág.:", 510.26, 17.05),
  c(String(p), 793.73, 17.05),
];
const move = (day: string, op: string, q: string, b: string, y: number) => [
  c(day, 326.01, y),
  c("99", 439.4, y),
  c("888", 476.25, y),
  c(op, 527.27, y),
  num(q, 666.17, y),
  num(b, 722.86, y),
  num("1,00", 793.73, y),
];
const product = [c("001", 28.37, 524.45), c("Produto sintético", 133.26, 524.45)];
const close = (b: string, y = 450) => [c("Último Estoque:", 85.07, y), num(b, 212.63, y)];
const total = (b: string) => [c("Total Estoque:" + b, 85.07, 400)];
const finish = (a: MovementAccumulator, p: number) =>
  a.finish("00000000-0000-4000-8000-000000000001", "a".repeat(64), p);
describe("AGNE 5068", () => {
  it("reconstructs day-end balances across page boundaries including footer overlap", () => {
    const a = new MovementAccumulator();
    a.addPage([...header(1), ...product, ...move("02/01/2026", "Venda", "2,00", "8,00", 17.05)], 1);
    a.addPage(
      [
        ...header(2),
        ...move("04/01/2026", "Entrada NFE", "4,00", "12,00", 513.12),
        ...move("04/01/2026", "Venda", "3,00", "9,00", 501.78),
        ...close("9,00"),
        ...total("9,00"),
      ],
      2,
    );
    const report = finish(a, 2);
    expect(report.rows[0]).toMatchObject({
      sku: "001",
      first_page: 1,
      last_page: 2,
      movement_count: 3,
      opening_quantity: "10.00",
      closing_quantity: "9.00",
      balance_day_sum: "44.00",
      negative_days: 0,
      zero_days: 0,
      sale_quantity: "5.00",
      entry_quantity: "4.00",
    });
    expect(movementStats(report.rows)).toMatchObject({ valid: 1, movements: 3 });
    expect(JSON.stringify(report)).not.toContain('"888"');
  });
  it("suppresses average on discontinuity or closing mismatch", () => {
    const a = new MovementAccumulator();
    a.addPage(
      [
        ...header(1),
        ...product,
        ...move("02/01/2026", "Venda", "2,00", "8,00", 513.12),
        ...move("03/01/2026", "Venda", "1,00", "3,00", 501.78),
        ...close("4,00"),
        ...total("4,00"),
      ],
      1,
    );
    expect(finish(a, 1).rows[0]).toMatchObject({
      continuity_errors: 1,
      balance_day_sum: null,
      negative_days: null,
      closing_quantity: "4.00",
      last_balance: "3.00",
    });
  });
  it("does not guess initial balance for undocumented operation", () => {
    const a = new MovementAccumulator();
    a.addPage(
      [
        ...header(1),
        ...product,
        ...move("02/01/2026", "GRS", "2,00", "8,00", 513.12),
        ...close("8,00"),
        ...total("8,00"),
      ],
      1,
    );
    expect(finish(a, 1).rows[0]).toMatchObject({
      opening_quantity: null,
      unknown_operations: 1,
      balance_day_sum: null,
    });
  });
  it("counts zero and negative end-of-day balances", () => {
    const a = new MovementAccumulator();
    a.addPage(
      [
        ...header(1),
        ...product,
        ...move("02/01/2026", "Venda", "2,00", "-1,00", 513.12),
        ...move("04/01/2026", "Entrada NFE", "1,00", "0,00", 501.78),
        ...close("0,00"),
        ...total("0,00"),
      ],
      1,
    );
    expect(finish(a, 1).rows[0]).toMatchObject({
      negative_days: 2,
      zero_days: 2,
      balance_day_sum: "-1.00",
    });
  });
  it("rejects missing final total, bad footer or missing column", () => {
    const a = new MovementAccumulator();
    a.addPage(
      [
        ...header(1),
        ...product,
        ...move("02/01/2026", "Venda", "2,00", "8,00", 513.12),
        ...close("8,00"),
      ],
      1,
    );
    expect(() => finish(a, 1)).toThrow("incompleto");
    expect(() => new MovementAccumulator().addPage(header(2), 1)).toThrow("Rodapé");
    expect(() =>
      new MovementAccumulator().addPage(
        [
          ...header(1),
          ...product,
          ...move("02/01/2026", "Venda", "2,00", "8,00", 513.12).filter((i) => i.end !== 722.86),
        ],
        1,
      ),
    ).toThrow("Colunas");
  });
  it("rejects unbalanced grand total and injected fields", () => {
    const a = new MovementAccumulator();
    a.addPage(
      [
        ...header(1),
        ...product,
        ...move("02/01/2026", "Venda", "2,00", "8,00", 513.12),
        ...close("8,00"),
        ...total("9,00"),
      ],
      1,
    );
    expect(() => finish(a, 1)).toThrow("divergente");
    const b = new MovementAccumulator();
    b.addPage(
      [
        ...header(1),
        ...product,
        ...move("02/01/2026", "Venda", "2,00", "8,00", 513.12),
        ...close("8,00"),
        ...total("8,00"),
      ],
      1,
    );
    const r = finish(b, 1);
    expect(
      movementImportSchema.safeParse({ ...r, rows: [{ ...r.rows[0], customer: "x" }] }).success,
    ).toBe(false);
  });
});
