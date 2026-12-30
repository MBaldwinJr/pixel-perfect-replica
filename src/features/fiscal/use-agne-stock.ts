import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { AgneStockImport } from "@/domain/agne-stock";
import {
  fetchStockSnapshots,
  fetchStockRows,
  fetchStockCoverage,
  type StockFilter,
} from "./agne-stock-service";
import { importAgneStock } from "./agne-stock.functions";
const key = (companyId: string) => ["agne-stock", companyId] as const;
export function useStockSnapshots(companyId: string) {
  return useQuery({
    queryKey: [...key(companyId), "history"],
    queryFn: () => fetchStockSnapshots(companyId),
  });
}
export function useStockRows(
  companyId: string,
  id: string | undefined,
  page: number,
  field: "sku" | "description",
  search: string,
  filter: StockFilter,
) {
  return useQuery({
    queryKey: [...key(companyId), id, page, field, search, filter],
    enabled: !!id,
    queryFn: () => fetchStockRows(companyId, id!, page, field, search, filter),
  });
}
export function useStockCoverage(
  companyId: string,
  stockId: string | undefined,
  productId: string | undefined,
) {
  return useQuery({
    queryKey: [...key(companyId), "coverage", stockId, productId],
    enabled: !!stockId && !!productId,
    queryFn: () => fetchStockCoverage(companyId, stockId!, productId!),
  });
}
export function useImportStock(
  companyId: string,
  callbacks: {
    onSuccess: (r: { id: string; outcome: "imported" | "duplicate"; count: number }) => void;
    onError: () => void;
  },
) {
  const qc = useQueryClient(),
    fn = useServerFn(importAgneStock);
  return useMutation({
    mutationFn: (data: AgneStockImport) => fn({ data }),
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
