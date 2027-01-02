import { z } from "zod";

export const supplierReviewNote = z
  .string()
  .trim()
  .min(5)
  .max(300)
  .refine((s) => !/\p{Cc}/u.test(s), "Use uma justificativa de uma linha.");
export function validLinkRange(start: string, end: string) {
  if (!z.iso.date().safeParse(start).success || !z.iso.date().safeParse(end).success) return false;
  return end >= start && (Date.parse(end) - Date.parse(start)) / 86400000 <= 365;
}
export function validHistoryRange(start: string, end: string, position: string) {
  return (
    validLinkRange(start, end) &&
    start > position &&
    start >= "2026-01-01" &&
    end <= "2027-12-31" &&
    !(start < "2027-03-01" && end >= "2027-03-01")
  );
}
export const supplierLinkReviewSchema = z
  .object({
    companyId: z.uuid(),
    positionId: z.uuid(),
    sku: z.string().regex(/^\d{1,18}$/),
    documentId: z.uuid(),
    line: z.number().int().min(1).max(990),
    validFrom: z.iso.date(),
    validUntil: z.iso.date(),
    note: supplierReviewNote,
    confirmed: z.literal(true),
  })
  .refine((v) => validLinkRange(v.validFrom, v.validUntil), "Período inválido.");
export const supplierLinkRevokeSchema = z.object({
  companyId: z.uuid(),
  id: z.uuid(),
  note: supplierReviewNote,
});
export type SupplierLinkReview = z.infer<typeof supplierLinkReviewSchema>;
export type SupplierLinkRevoke = z.infer<typeof supplierLinkRevokeSchema>;

// Exact fixed-place formatter for non-negative numeric strings (SQL returns
// NUMERIC as text). Never infer zero from absent fields.
export function formatEvidenceDecimal(value: string | null, decimals = 2) {
  if (value === null) return "—";
  const parts = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!parts || (parts[2]?.length ?? 0) > decimals) return "—";
  return (
    parts[1]!.replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
    (decimals > 0 ? "," + (parts[2] ?? "").padEnd(decimals, "0") : "")
  );
}
