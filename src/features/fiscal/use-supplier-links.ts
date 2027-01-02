import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { reviewSupplierLink, revokeSupplierLink } from "./supplier-links.functions";
import {
  fetchSupplierCandidates,
  fetchSupplierHistory,
  fetchSupplierLinks,
  type HistoryRange,
} from "./supplier-links-service";
import type { InvoiceEvidenceInput } from "./agne-position-service";
import type { SupplierLinkReview, SupplierLinkRevoke } from "@/domain/supplier-links";
const key = (c: string) => ["fiscal", c, "supplier-links"];
export function useSupplierCandidates(
  c: string,
  p: string,
  sku: string,
  input: InvoiceEvidenceInput | null,
) {
  return useQuery({
    queryKey: [...key(c), "candidates", p, sku, input],
    enabled: !!input,
    queryFn: () => fetchSupplierCandidates(c, p, sku, input!),
  });
}
export function useSupplierLinks(c: string, sku: string, unit: string) {
  return useQuery({
    queryKey: [...key(c), "links", sku, unit],
    queryFn: () => fetchSupplierLinks(c, sku, unit),
  });
}
export function useSupplierHistory(c: string, p: string, sku: string, range: HistoryRange | null) {
  return useQuery({
    queryKey: [...key(c), "history", p, sku, range],
    enabled: !!range,
    queryFn: () => fetchSupplierHistory(c, p, sku, range!),
  });
}
export function useReviewSupplierLink(c: string) {
  const fn = useServerFn(reviewSupplierLink),
    qc = useQueryClient();
  return useMutation({
    mutationFn: (data: SupplierLinkReview) => fn({ data }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: key(c) }),
        qc.invalidateQueries({ queryKey: ["audit", c] }),
      ]);
    },
  });
}
export function useRevokeSupplierLink(c: string) {
  const fn = useServerFn(revokeSupplierLink),
    qc = useQueryClient();
  return useMutation({
    mutationFn: (data: SupplierLinkRevoke) => fn({ data }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: key(c) }),
        qc.invalidateQueries({ queryKey: ["audit", c] }),
      ]);
    },
  });
}
