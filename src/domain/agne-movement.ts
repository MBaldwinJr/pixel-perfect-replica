import { z } from "zod";
import { MAX_AGNE_ROWS, type PdfText } from "./agne-catalog";

export const MAX_MOVEMENT_BYTES = 150 * 1024 * 1024;
export const MAX_MOVEMENT_PAGES = 8000;
const MAX_DAYS = 366;
const dayMs = 86400000;
const iso = (s: string) => {
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
};
const date = z.string().refine(iso);
const days = (s: string) => Date.parse(s + "T00:00:00Z") / dayMs;
const decimal = z.string().regex(/^-?\d{1,15}\.\d{2}$/);
const count = z.number().int().min(0).max(1000000);
const page = z.number().int().min(1).max(MAX_MOVEMENT_PAGES);
export const movementRowSchema = z
  .object({
    sku: z.string().regex(/^\d{1,18}$/),
    description: z
      .string()
      .min(1)
      .max(250)
      .refine((s) => !/\p{Cc}/u.test(s)),
    first_page: page,
    last_page: page,
    movement_count: count.min(1),
    first_date: date,
    last_date: date,
    opening_quantity: decimal.nullable(),
    closing_quantity: decimal,
    last_balance: decimal,
    balance_day_sum: decimal.nullable(),
    negative_days: count.nullable(),
    zero_days: count.nullable(),
    continuity_errors: count,
    order_errors: count,
    unknown_operations: count,
    sale_quantity: decimal,
    return_quantity: decimal,
    reversal_quantity: decimal,
    entry_quantity: decimal,
  })
  .strict();
export type MovementRow = z.infer<typeof movementRowSchema>;
export const movementImportSchema = z
  .object({
    companyId: z.string().uuid(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
    pageCount: page,
    periodStart: date,
    periodEnd: date,
    declaredTotal: decimal,
    rows: z.array(movementRowSchema).min(1).max(MAX_AGNE_ROWS),
  })
  .strict()
  .superRefine((v, ctx) => {
    const duration = days(v.periodEnd) - days(v.periodStart) + 1;
    const seen = new Set<string>();
    let sum = 0n;
    const invalid = () =>
      ctx.addIssue({ code: "custom", message: "Resumo de movimentação inconsistente." });
    if (duration < 1 || duration > MAX_DAYS) invalid();
    for (const r of v.rows) {
      sum += cents(r.closing_quantity);
      const complete =
        r.opening_quantity !== null &&
        r.continuity_errors === 0 &&
        r.order_errors === 0 &&
        r.closing_quantity === r.last_balance;
      if (
        seen.has(r.sku) ||
        r.first_page > r.last_page ||
        r.last_page > v.pageCount ||
        r.first_date < v.periodStart ||
        r.first_date > v.periodEnd ||
        r.last_date < v.periodStart ||
        r.last_date > v.periodEnd ||
        r.continuity_errors >= r.movement_count ||
        r.order_errors >= r.movement_count ||
        r.unknown_operations > r.movement_count ||
        [r.sale_quantity, r.return_quantity, r.reversal_quantity, r.entry_quantity].some(
          (x) => cents(x) < 0n,
        ) ||
        complete !== (r.balance_day_sum !== null) ||
        complete !== (r.negative_days !== null) ||
        complete !== (r.zero_days !== null) ||
        (r.negative_days ?? 0) + (r.zero_days ?? 0) > duration
      )
        invalid();
      seen.add(r.sku);
    }
    if (sum !== cents(v.declaredTotal)) invalid();
  });
export type MovementImport = z.infer<typeof movementImportSchema>;
const cents = (v: string) => BigInt(v.replace(".", ""));
function format(v: bigint) {
  const a = (v < 0n ? -v : v).toString().padStart(3, "0");
  return (v < 0n ? "-" : "") + a.slice(0, -2) + "." + a.slice(-2);
}
function br(v: string) {
  if (!/^-?(?:\d{1,3}(?:\.\d{3})*|\d+),\d{2}$/.test(v)) throw new Error("Quantidade inválida.");
  return BigInt(v.replace(/[.,]/g, ""));
}
function brDate(s: string) {
  const v = s.split("/").reverse().join("-");
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(s) || !iso(v)) throw new Error("Data inválida.");
  return v;
}
const signs: Record<string, number> = {
  Venda: -1,
  "Entrada NFE": 1,
  Devolução: 1,
  Estorno: 1,
  "Manutenção +": 1,
  "Manutenção -": -1,
  "Contagem +": 1,
  "Contagem -": -1,
};
type Group = {
  sku: string;
  description: string;
  firstPage: number;
  count: number;
  first: string;
  last: string;
  opening: bigint | null;
  balance: bigint;
  sum: bigint;
  negative: number;
  zero: number;
  errors: number;
  order: number;
  unknown: number;
  sales: bigint;
  returns: bigint;
  reversals: bigint;
  entries: bigint;
};
const near = (a: number, b: number, t = 0.3) => Math.abs(a - b) < t;
export class MovementAccumulator {
  private start = "";
  private end = "";
  private pageNo = 0;
  private group: Group | undefined;
  private total: bigint | undefined;
  private closeSum = 0n;
  private skuSet = new Set<string>();
  private rows: MovementRow[] = [];
  private movementCount = 0;
  private span(g: Group, q: bigint, duration: number) {
    if (duration < 0) return;
    g.sum += q * BigInt(duration);
    if (q < 0n) g.negative += duration;
    if (q === 0n) g.zero += duration;
  }
  addPage(items: PdfText[], pageNo: number) {
    try {
      if (pageNo !== this.pageNo + 1 || pageNo > MAX_MOVEMENT_PAGES || this.total !== undefined)
        throw new Error("Sequência de páginas inválida.");
      const t = items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text);
      const header = t.filter((i) => i.y > 540);
      const title = header.some((i) => i.text === "Relação Movimento por Produto");
      const period = header
        .find((i) => i.text.startsWith("Período:"))
        ?.text.match(/^Período:\s*(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})$/);
      if (
        !title ||
        !period ||
        ![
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
        ].every((s) => header.some((i) => i.text === s))
      )
        throw new Error("Cabeçalho AGNE 5068 inválido.");
      const start = brDate(period[1]!),
        end = brDate(period[2]!);
      if (
        days(end) - days(start) < 0 ||
        days(end) - days(start) >= MAX_DAYS ||
        (this.pageNo > 0 && (this.start !== start || this.end !== end))
      )
        throw new Error("Período inválido ou alterado.");
      this.start = start;
      this.end = end;
      this.pageNo = pageNo;
      // Footer shares a baseline with some movements: remove only the five exact footer fields.
      const footer = t.filter(
        (i) =>
          near(i.y, 17.05, 0.04) &&
          ((near(i.x, 28.37) && i.text === "Relatório:") ||
            (near(i.x, 73.73) && i.text === "[5068]") ||
            (near(i.x, 368.53) && i.text === "AGNE") ||
            (near(i.x, 510.26) && i.text === "Pág.:") ||
            (near(i.x, 793.73) && i.text === String(pageNo))),
      );
      if (footer.length !== 5 || new Set(footer.map((i) => i.text)).size !== 5)
        throw new Error("Rodapé ou número da página inválido.");
      const lines = new Map<string, PdfText[]>();
      for (const i of t) {
        if (i.y > 540 || footer.includes(i)) continue;
        const key = i.y.toFixed(2),
          line = lines.get(key) ?? [];
        line.push(i);
        lines.set(key, line);
      }
      if (!lines.size) throw new Error("Página sem dados.");
      for (const [, line] of [...lines].sort((a, b) => Number(b[0]) - Number(a[0]))) {
        if (this.total !== undefined) throw new Error("Dados após o total final.");
        line.sort((a, b) => a.x - b.x);
        const first = line[0]!;
        if (near(first.x, 28.37)) {
          if (this.group || !/^\d{1,18}$/.test(first.text) || this.skuSet.has(first.text))
            throw new Error("Grupo de produto inválido ou duplicado.");
          const description =
            line
              .filter((i) => near(i.x, 133.26))
              .map((i) => i.text)
              .join(" ") ||
            line
              .filter((i) => near(i.x, 73.73))
              .map((i) => i.text)
              .join(" ");
          if (!description || description.length > 250 || line.length < 2 || line.length > 3)
            throw new Error("Descrição de produto inválida.");
          this.skuSet.add(first.text);
          this.group = {
            sku: first.text,
            description,
            firstPage: pageNo,
            count: 0,
            first: "",
            last: "",
            opening: null,
            balance: 0n,
            sum: 0n,
            negative: 0,
            zero: 0,
            errors: 0,
            order: 0,
            unknown: 0,
            sales: 0n,
            returns: 0n,
            reversals: 0n,
            entries: 0n,
          };
        } else if (first.text.startsWith("Último Estoque:") && near(first.x, 85.07)) {
          const g = this.group;
          if (!g || !g.count || line.length > 2) throw new Error("Saldo final sem produto.");
          const closing = br(
            (first.text.slice("Último Estoque:".length) + (line[1]?.text ?? "")).trim(),
          );
          this.span(g, g.balance, days(this.end) - days(g.last) + 1);
          const complete = g.opening !== null && !g.errors && !g.order && g.balance === closing;
          this.rows.push({
            sku: g.sku,
            description: g.description,
            first_page: g.firstPage,
            last_page: pageNo,
            movement_count: g.count,
            first_date: g.first,
            last_date: g.last,
            opening_quantity: g.opening === null ? null : format(g.opening),
            closing_quantity: format(closing),
            last_balance: format(g.balance),
            balance_day_sum: complete ? format(g.sum) : null,
            negative_days: complete ? g.negative : null,
            zero_days: complete ? g.zero : null,
            continuity_errors: g.errors,
            order_errors: g.order,
            unknown_operations: g.unknown,
            sale_quantity: format(g.sales),
            return_quantity: format(g.returns),
            reversal_quantity: format(g.reversals),
            entry_quantity: format(g.entries),
          });
          this.closeSum += closing;
          this.group = undefined;
          if (this.rows.length > MAX_AGNE_ROWS) throw new Error("Limite de produtos excedido.");
        } else if (first.text.startsWith("Total Estoque:") && near(first.x, 85.07)) {
          if (this.group || line.length > 2) throw new Error("Total final inválido.");
          this.total = br(
            (first.text.slice("Total Estoque:".length) + (line[1]?.text ?? "")).trim(),
          );
        } else if (near(first.x, 326.01)) {
          const g = this.group;
          if (!g) throw new Error("Movimentação sem produto.");
          const day = brDate(first.text);
          const field = (match: (i: PdfText) => boolean) => {
            const a = line.filter(match);
            if (a.length !== 1) throw new Error("Colunas de movimentação inválidas.");
            return a[0]!.text;
          };
          const op = field((i) => near(i.x, 527.27));
          const q = br(field((i) => near(i.end, 666.17))),
            b = br(field((i) => near(i.end, 722.86)));
          br(field((i) => near(i.end, 793.73))); // validate, discard mixed price/cost value
          if (day < this.start || day > this.end || q < 0n || !op || op.length > 30)
            throw new Error("Movimentação fora do período ou quantidade inválida.");
          const sign = Object.hasOwn(signs, op) ? signs[op] : undefined;
          if (sign === undefined) g.unknown++;
          if (!g.count) {
            g.first = day;
            if (sign !== undefined) {
              g.opening = b - BigInt(sign) * q;
              this.span(g, g.opening, days(day) - days(this.start));
            }
          } else {
            if (day < g.last) g.order++;
            else if (day > g.last) this.span(g, g.balance, days(day) - days(g.last));
            const delta = b - g.balance;
            if (sign === undefined ? delta !== q && delta !== -q : delta !== BigInt(sign) * q)
              g.errors++;
          }
          if (op === "Venda") g.sales += q;
          else if (op === "Devolução") g.returns += q;
          else if (op === "Estorno") g.reversals += q;
          else if (op === "Entrada NFE") g.entries += q;
          g.count++;
          g.last = day;
          g.balance = b;
          if (++this.movementCount > 1000000) throw new Error("Limite de movimentações excedido.");
        } else throw new Error("Linha não reconhecida.");
      }
    } catch (e) {
      throw new Error(
        "Página " + pageNo + ": " + (e instanceof Error ? e.message : "dados inválidos"),
      );
    }
  }
  finish(companyId: string, sourceHash: string, pageCount: number): MovementImport {
    if (
      this.pageNo !== pageCount ||
      this.group ||
      this.total === undefined ||
      this.total !== this.closeSum
    )
      throw new Error("Relatório incompleto ou total final divergente.");
    return movementImportSchema.parse({
      companyId,
      sourceHash,
      pageCount,
      periodStart: this.start,
      periodEnd: this.end,
      declaredTotal: format(this.total),
      rows: this.rows,
    });
  }
}
export function movementStats(rows: MovementRow[]) {
  return rows.reduce(
    (a, r) => ({
      movements: a.movements + r.movement_count,
      valid: a.valid + Number(r.balance_day_sum !== null),
      divergent: a.divergent + Number(r.closing_quantity !== r.last_balance),
      breaks: a.breaks + Number(r.continuity_errors > 0),
      negative: a.negative + Number((r.negative_days ?? 0) > 0),
      zero: a.zero + Number((r.zero_days ?? 0) > 0),
      unknown: a.unknown + r.unknown_operations,
    }),
    { movements: 0, valid: 0, divergent: 0, breaks: 0, negative: 0, zero: 0, unknown: 0 },
  );
}
