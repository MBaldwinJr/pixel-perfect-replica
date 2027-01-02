import { z } from "zod";
import { isValidCnpj } from "./cnpj";
import { MAX_AGNE_PAGES, MAX_AGNE_ROWS, type PdfText } from "./agne-catalog";

const textField = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine((s) => !/\p{Cc}/u.test(s));
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  .refine((s) => {
    const date = new Date(s + "Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === s;
  });
export const agneSupplierSchema = z
  .object({
    code: z.string().regex(/^\d{1,18}$/),
    name: textField(200),
    person_type: z.enum(["legal", "natural"]).nullable(),
    document_kind: z.enum(["cnpj", "cpf", "none"]),
    cnpj: z
      .string()
      .regex(/^\d{14}$/)
      .nullable(),
    status: z.enum(["active", "inactive"]),
    source_page: z.number().int().min(1).max(MAX_AGNE_PAGES),
    printed_page: z
      .number()
      .int()
      .min(1)
      .max(MAX_AGNE_PAGES * 2),
  })
  .strict()
  .refine((r) => (r.document_kind === "cnpj") === (r.cnpj !== null), {
    message: "Documento incompatível.",
  });
export type AgneSupplierInput = z.infer<typeof agneSupplierSchema>;
export const agneSupplierImportSchema = z
  .object({
    companyId: z.string().uuid(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
    reportCompany: textField(200),
    reportDate: localDate,
    pageCount: z.number().int().min(1).max(MAX_AGNE_PAGES),
    rows: z.array(agneSupplierSchema).min(1).max(MAX_AGNE_ROWS),
  })
  .strict()
  .superRefine((data, ctx) => {
    const codes = new Set<string>();
    const pages = new Map<number, number>();
    const printed = new Map<number, number>();
    for (const row of data.rows) {
      if (codes.has(row.code) || row.source_page > data.pageCount) {
        ctx.addIssue({
          code: "custom",
          message: "Código duplicado ou página inválida.",
          path: ["rows"],
        });
        return;
      }
      if (printed.has(row.source_page) && printed.get(row.source_page) !== row.printed_page) {
        ctx.addIssue({
          code: "custom",
          message: "Numeração impressa inconsistente.",
          path: ["rows"],
        });
        return;
      }
      printed.set(row.source_page, row.printed_page);
      codes.add(row.code);
      pages.set(row.source_page, (pages.get(row.source_page) ?? 0) + 1);
    }
    const sequential = [...printed].every(([p, n]) => p === n);
    const raveDouble = [...printed].every(([p, n]) => n === (p === 1 ? 1 : (p - 1) * 2));
    if (!sequential && !raveDouble) {
      ctx.addIssue({
        code: "custom",
        message: "Sequência de páginas impressas não reconhecida.",
        path: ["rows"],
      });
      return;
    }
    for (let p = 1; p <= data.pageCount; p++) {
      const count = pages.get(p) ?? 0;
      if (count < 1 || count > 52 || (p < data.pageCount && count !== 52)) {
        ctx.addIssue({
          code: "custom",
          message: "Página incompleta ou contagem de linhas incompatível.",
          path: ["rows"],
        });
        return;
      }
    }
  });
export type AgneSupplierImportInput = z.infer<typeof agneSupplierImportSchema>;
const close = (a: number, b: number, t = 0.8) => Math.abs(a - b) < t;
/** Rave/AGNE 0004, portrait A4, 52 positioned rows per full page.
 * Only the CNPJ field is retained. CPF identifiers are recognized then discarded.
 * Never infer the declared person type from the identifier.
 */
export function parseAgneSupplierPage(
  items: PdfText[],
  page: number,
  width: number,
  height: number,
) {
  const fail = (reason: string): never => {
    throw new Error(`Página ${page}: ${reason}`);
  };
  if (!close(width, 595.32, 2) || !close(height, 841.92, 2))
    fail("Formato diferente do relatório 0004.");
  const texts = items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text);
  const company = texts.find((i) => close(i.x, 14.2) && close(i.y, 813.57))?.text;
  const header = texts.some(
    (i) =>
      i.text === "Relatório de Fornecedores Cadastrados" && close(i.x, 14.2) && close(i.y, 793.73),
  );
  const dateText = texts.find((i) => close(i.x, 431.9) && close(i.y, 793.73))?.text;
  const dateMatch = /^:\s*(\d{2})\/(\d{2})\/(\d{4})\s+às\s+(\d{2}:\d{2}:\d{2})$/.exec(
    dateText ?? "",
  );
  const printedPage = Number(
    texts
      .find((i) => close(i.y, 17.04) && close(i.x, 510.27) && /^Página\s*:\s*\d+$/.test(i.text))
      ?.text.split(":")[1],
  );
  if (
    !company ||
    !header ||
    !dateMatch ||
    !texts.some((i) => i.text === "Data" && close(i.x, 396.88) && close(i.y, 793.73)) ||
    !texts.some((i) => /^Relatório\s*:\s*\[\s*0004\s*\]$/.test(i.text) && close(i.y, 17.04)) ||
    !Number.isInteger(printedPage) ||
    (printedPage !== page && printedPage !== (page === 1 ? 1 : (page - 1) * 2))
  )
    fail("Cabeçalho, data ou numeração não reconhecidos.");
  const date = `${dateMatch![3]}-${dateMatch![2]}-${dateMatch![1]}T${dateMatch![4]}`;
  if (!localDate.safeParse(date).success) fail("Data inválida.");
  const headings = [
    [14.2, "Código"],
    [56.72, "Nome"],
    [340.19, "Pessoa"],
    [396.88, "CNPJ/CPF"],
    [510.27, "Status"],
  ] as const;
  if (
    !headings.every(([x, t]) =>
      texts.some((i) => close(i.x, x) && close(i.y, 776.72) && i.text === t),
    )
  )
    fail("Colunas não reconhecidas.");
  const groups: PdfText[][] = [];
  for (const i of texts.filter((i) => i.y > 25 && i.y < 768)) {
    const group = groups.find((g) => close(g[0]!.y, i.y, 0.35));
    if (group) group.push(i);
    else groups.push([i]);
  }
  groups.sort((a, b) => b[0]!.y - a[0]!.y);
  if (groups.length < 1 || groups.length > 52) fail("Quantidade de linhas inválida.");
  const rows = groups.map((g, index) => {
    if (!close(g[0]!.y, 756.88 - index * 14.1732, 0.5))
      fail("Linha ausente ou fora da posição esperada.");
    const unused = new Set(g);
    const take = (x: number, required = true) => {
      const found = [...unused].filter((i) => close(i.x, x));
      if (found.length > 1 || (required && found.length !== 1)) fail("Coluna ausente ou ambígua.");
      if (found[0]) unused.delete(found[0]);
      return found[0]?.text;
    };
    const code = take(14.2),
      name = take(56.72),
      type = take(340.19, false),
      doc = take(396.88, false),
      statusText = take(510.27);
    if (
      unused.size ||
      (type && type !== "Jurídica" && type !== "Física") ||
      (statusText !== "Ativo" && statusText !== "Inativo")
    )
      fail("Campo não reconhecido.");
    let kind: "cnpj" | "cpf" | "none" = "none",
      cnpj: string | null = null;
    if (doc) {
      if (!/^[\d./-]+$/.test(doc)) fail("Formato de documento não reconhecido.");
      const d = doc.replace(/\D/g, "");
      if (d.length === 14) {
        kind = "cnpj";
        cnpj = d;
      } else if (d.length === 11) {
        kind = "cpf";
      } else fail("Comprimento de documento não reconhecido.");
    }
    const row = agneSupplierSchema.safeParse({
      code,
      name,
      person_type: type === "Jurídica" ? "legal" : type === "Física" ? "natural" : null,
      document_kind: kind,
      cnpj,
      status: statusText === "Ativo" ? "active" : "inactive",
      source_page: page,
      printed_page: printedPage,
    });
    if (!row.success) fail("Registro com campos inválidos.");
    return row.data!;
  });
  return { company: company!, date, rows };
}
export function analyzeAgneSuppliers(rows: readonly AgneSupplierInput[]) {
  const docs = new Map<string, number>();
  for (const r of rows) if (r.cnpj) docs.set(r.cnpj, (docs.get(r.cnpj) ?? 0) + 1);
  return {
    suppliers: rows.length,
    active: rows.filter((r) => r.status === "active").length,
    inactive: rows.filter((r) => r.status === "inactive").length,
    cpf: rows.filter((r) => r.document_kind === "cpf").length,
    missingDocument: rows.filter((r) => r.document_kind === "none").length,
    missingType: rows.filter((r) => r.person_type === null).length,
    invalidCnpj: rows.filter((r) => r.cnpj && !isValidCnpj(r.cnpj)).length,
    repeatedCnpj: rows.filter((r) => r.cnpj && (docs.get(r.cnpj) ?? 0) > 1).length,
    validDistinctCnpj: [...docs.keys()].filter(isValidCnpj).length,
  };
}
