import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { AgneSalesImport } from "@/domain/agne-sales";
import {
  fetchSalesSnapshots,
  fetchSalesRows,
  fetchSalesAbc,
  fetchSalesCatalog,
  fetchSalesStock,
  type SalesFilter,
} from "./agne-sales-service";
import { importAgneSales } from "./agne-sales.functions";
const key = (companyId: string) => ["agne-sales", companyId] as const;
export function useSalesSnapshots(companyId: string) {
  return useQuery({
    queryKey: [...key(companyId), "history"],
    queryFn: () => fetchSalesSnapshots(companyId),
  });
}
export function useSalesRows(
  companyId: string,
  id: string | undefined,
  page: number,
  field: "sku" | "description",
  search: string,
  filter: SalesFilter,
) {
  return useQuery({
    queryKey: [...key(companyId), id, page, field, search, filter],
    enabled: !!id,
    queryFn: () => fetchSalesRows(companyId, id!, page, field, search, filter),
  });
}
export function useSalesAbc(companyId: string, id: string | undefined) {
  return useQuery({
    queryKey: [...key(companyId), "abc", id],
    enabled: !!id,
    queryFn: () => fetchSalesAbc(companyId, id!),
  });
}
export function useSalesCatalog(
  companyId: string,
  id: string | undefined,
  productId: string | undefined,
) {
  return useQuery({
    queryKey: [...key(companyId), "catalog", id, productId],
    enabled: !!id && !!productId,
    queryFn: () => fetchSalesCatalog(companyId, id!, productId!),
  });
}
export function useSalesStock(
  companyId: string,
  id: string | undefined,
  stockId: string | undefined,
) {
  return useQuery({
    queryKey: [...key(companyId), "stock", id, stockId],
    enabled: !!id && !!stockId,
    queryFn: () => fetchSalesStock(companyId, id!, stockId!),
  });
}
export function useImportSales(
  companyId: string,
  callbacks: {
    onSuccess: (r: { id: string; outcome: "imported" | "duplicate"; count: number }) => void;
    onError: () => void;
  },
) {
  const qc = useQueryClient(),
    fn = useServerFn(importAgneSales);
  return useMutation({
    mutationFn: (data: AgneSalesImport) => fn({ data }),
    onSuccess: async (r) => {
      callbacks.onSuccess(r);
      await Promise.all([
        qc.invalidateQueries({ queryKey: key(companyId) }),
        qc.invalidateQueries({ queryKey: ["audit", companyId] }),
      ]);
    },
    onError: callbacks.onError,
  });
}
