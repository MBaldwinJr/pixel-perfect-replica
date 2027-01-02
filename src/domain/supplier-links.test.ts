import { describe, it, expect } from "vitest";
import {
  formatEvidenceDecimal,
  validHistoryRange,
  validLinkRange,
  supplierLinkReviewSchema,
} from "./supplier-links";
describe("Supplier link boundaries", () => {
  it("requires a real date and max 366 inclusive days", () => {
    expect(validLinkRange("2026-01-01", "2027-01-01")).toBe(true);
    expect(validLinkRange("2026-01-01", "2027-01-02")).toBe(false);
    expect(validLinkRange("2027-02-30", "2027-03-02")).toBe(false);
    expect(validLinkRange("2027-02-01", "2027-01-01")).toBe(false);
  });
  it("blocks cross-phase and outside-position comparison", () => {
    expect(validHistoryRange("2027-02-28", "2027-03-01", "2025-12-31")).toBe(false);
    expect(validHistoryRange("2027-03-01", "2027-03-01", "2025-12-31")).toBe(true);
    expect(validHistoryRange("2027-02-28", "2027-02-28", "2027-02-28")).toBe(false);
    expect(validHistoryRange("2028-01-01", "2028-01-01", "2025-12-31")).toBe(false);
  });
  it("makes missing values distinct from zero and retains exact precision", () => {
    expect(formatEvidenceDecimal(null)).toBe("—");
    expect(formatEvidenceDecimal("0.00")).toBe("0,00");
    expect(formatEvidenceDecimal("123456789012345678.1234", 4)).toBe(
      "123.456.789.012.345.678,1234",
    );
    expect(formatEvidenceDecimal("1.234", 2)).toBe("—");
  });
  it("forces confirmed, scoped and bounded reviewed link input", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const review = {
      companyId: id,
      positionId: id,
      documentId: id,
      sku: "001",
      line: 1,
      validFrom: "2027-01-01",
      validUntil: "2027-02-01",
      note: "Conferência de descrição e embalagem",
      confirmed: true,
    };
    expect(supplierLinkReviewSchema.safeParse(review).success).toBe(true);
    expect(supplierLinkReviewSchema.safeParse({ ...review, confirmed: false }).success).toBe(false);
    expect(supplierLinkReviewSchema.safeParse({ ...review, note: "abc" }).success).toBe(false);
    expect(supplierLinkReviewSchema.safeParse({ ...review, sku: "1e3" }).success).toBe(false);
  });
});
