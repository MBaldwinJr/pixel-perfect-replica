import { z } from "zod";
import { BR_STATES } from "./company-schema";

// Receita Federal's modulus-11 algorithm uses ASCII minus 48 for alphanumeric
// CNPJ. Keep this separate from the existing company bootstrap's numeric CNPJ.
function checkDigit(base: string): number {
  let weight = 2;
  let sum = 0;
  for (let i = base.length - 1; i >= 0; i--) {
    sum += (base.charCodeAt(i) - 48) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function normalizeFiscalCnpj(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[./\-\s]/g, "");
}

export function isFiscalCnpj(input: string): boolean {
  const cnpj = normalizeFiscalCnpj(input);
  if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const base = cnpj.slice(0, 12);
  const first = checkDigit(base);
  return cnpj.endsWith(`${first}${checkDigit(base + first)}`);
}

export function isNfeAccessKey(value: string): boolean {
  return (
    /^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$/.test(value) &&
    Number(value.at(-1)) === checkDigit(value.slice(0, -1))
  );
}

export const fiscalCnpjSchema = z
  .string()
  .transform(normalizeFiscalCnpj)
  .refine(isFiscalCnpj, "CNPJ inválido.");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

export const supplierSchema = z.object({
  cnpj: fiscalCnpjSchema,
  legal_name: z.string().trim().min(2, "Informe a razão social.").max(200),
  trade_name: optionalText(200),
  state: z.enum(BR_STATES),
  active: z.boolean(),
});

export const productSchema = z.object({
  sku: z.string().trim().min(1, "Informe o código interno.").max(80),
  description: z.string().trim().min(2, "Informe a descrição.").max(200),
  unit: z.string().trim().toUpperCase().min(1, "Informe a unidade.").max(10),
  ncm: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{8}$/.test(v), "NCM deve ter 8 dígitos.")
    .transform((v) => v || null),
  cest: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{7}$/.test(v), "CEST deve ter 7 dígitos.")
    .transform((v) => v || null),
  active: z.boolean(),
});

export type SupplierInput = z.input<typeof supplierSchema>;
export type SupplierOutput = z.output<typeof supplierSchema>;
export type ProductInput = z.input<typeof productSchema>;
export type ProductOutput = z.output<typeof productSchema>;

export const MAX_NFE_BYTES = 2 * 1024 * 1024;
export const MAX_NFE_ITEMS = 990;

export const TAX_FIELDS = [
  ["icms", "ICMS"],
  ["icms_st", "ICMS-ST"],
  ["ipi", "IPI"],
  ["pis", "PIS"],
  ["cofins", "COFINS"],
  ["ibs", "IBS"],
  ["cbs", "CBS"],
] as const;

export type TaxField = (typeof TAX_FIELDS)[number][0];

export function formatBRL(value: string | number | null | undefined): string {
  // Monetary values from the API are decimal strings (summary) or bounded
  // NUMERIC(15,2) values (individual invoices). Format cents without rounding.
  if (value == null) return "—";
  const raw = String(value);
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return "—";
  const integer = match[1]!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${integer},${(match[2] ?? "").padEnd(2, "0")}`;
}

export function currentPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export const fiscalDirections = ["received", "issued"] as const;
export type FiscalDirection = (typeof fiscalDirections)[number];
