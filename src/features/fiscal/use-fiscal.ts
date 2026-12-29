import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { ProductOutput, SupplierOutput, FiscalDirection } from "@/domain/fiscal-schema";
import {
  fetchDocuments,
  fetchFiscalCount,
  fetchFiscalSummary,
  fetchItems,
  fetchProducts,
  fetchSuppliers,
  saveProduct,
  saveSupplier,
} from "./fiscal-service";
import { importNfe } from "./fiscal.functions";

const fiscalKey = (companyId: string) => ["fiscal", companyId] as const;
export function useSuppliers(companyId: string, page: number, search: string) {
  return useQuery({
    queryKey: [...fiscalKey(companyId), "suppliers", page, search],
    queryFn: () => fetchSuppliers(companyId, page, search),
  });
}
export function useProducts(companyId: string, page: number, search: string) {
  return useQuery({
    queryKey: [...fiscalKey(companyId), "products", page, search],
    queryFn: () => fetchProducts(companyId, page, search),
  });
}
export function useDocuments(
  companyId: string,
  page: number,
  period: string,
  direction: FiscalDirection,
) {
  return useQuery({
    queryKey: [...fiscalKey(companyId), "documents", page, period, direction],
    queryFn: () => fetchDocuments(companyId, page, period, direction),
  });
}
export function useDocumentItems(companyId: string, id: string) {
  return useQuery({
    queryKey: [...fiscalKey(companyId), "items", id],
    queryFn: () => fetchItems(companyId, id),
  });
}
export function useFiscalSummary(companyId: string, period: string, direction: FiscalDirection) {
  return useQuery({
    queryKey: [...fiscalKey(companyId), "summary", period, direction],
    queryFn: () => fetchFiscalSummary(companyId, period, direction),
  });
}
export function useFiscalCounts(companyId: string, allowed: readonly boolean[]) {
  const tables = ["fiscal_suppliers", "fiscal_products", "fiscal_documents"] as const;
  return useQueries({
    queries: tables.map((table, i) => ({
      queryKey: [...fiscalKey(companyId), "count", table],
      queryFn: () => fetchFiscalCount(companyId, table),
      enabled: Boolean(allowed[i]),
    })),
  });
}
function useInvalidate(companyId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: fiscalKey(companyId) });
    void qc.invalidateQueries({ queryKey: ["audit", companyId] });
  };
}
export function useSaveSupplier(companyId: string) {
  const invalidate = useInvalidate(companyId);
  return useMutation({
    mutationFn: (v: { input: SupplierOutput; id?: string | undefined }) =>
      saveSupplier(companyId, v.input, v.id),
    onSuccess: () => {
      toast.success("Fornecedor salvo.");
      invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });
}
export function useSaveProduct(companyId: string) {
  const invalidate = useInvalidate(companyId);
  return useMutation({
    mutationFn: (v: { input: ProductOutput; id?: string | undefined }) =>
      saveProduct(companyId, v.input, v.id),
    onSuccess: () => {
      toast.success("Produto salvo.");
      invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });
}
export function useImportNfe(companyId: string, direction: FiscalDirection) {
  const fn = useServerFn(importNfe);
  const invalidate = useInvalidate(companyId);
  return useMutation({
    mutationFn: (xml: string) => fn({ data: { companyId, xml, direction } }),
    onSuccess: invalidate,
  });
}
