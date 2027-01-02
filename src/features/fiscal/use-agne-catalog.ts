import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { AgneImportInput } from "@/domain/agne-catalog";
import {
  fetchAgneSnapshots,
  fetchAgneProducts,
  fetchAgneClassifications,
} from "./agne-catalog-service";
import { importAgneCatalog } from "./agne-catalog.functions";

const key = (companyId: string) => ["agne-catalog", companyId] as const;
export function useAgneSnapshots(companyId: string) {
  return useQuery({
    queryKey: [...key(companyId), "history"],
    queryFn: () => fetchAgneSnapshots(companyId),
  });
}
export function useAgneProducts(
  companyId: string,
  id: string | undefined,
  page: number,
  field: "sku" | "barcode" | "description",
  search: string,
) {
  return useQuery({
    queryKey: [...key(companyId), id, page, field, search],
    enabled: !!id,
    queryFn: () => fetchAgneProducts(companyId, id!, page, field, search),
  });
}
export function useImportAgneCatalog(
  companyId: string,
  callbacks: {
    onSuccess: (result: { id: string; outcome: "imported" | "duplicate"; count: number }) => void;
    onError: () => void;
  },
) {
  const qc = useQueryClient();
  const fn = useServerFn(importAgneCatalog);
  return useMutation({
    mutationFn: (data: AgneImportInput) => fn({ data }),
    onSuccess: async (result) => {
      callbacks.onSuccess(result);
      await Promise.all([
        qc.invalidateQueries({ queryKey: key(companyId) }),
        qc.invalidateQueries({ queryKey: ["audit", companyId] }),
      ]);
    },
    onError: callbacks.onError,
  });
}

export function useAgneClassifications(companyId: string, id: string | undefined, codes: string[]) {
  return useQuery({
    queryKey: [...key(companyId), "classifications", id, codes],
    enabled: !!id && codes.length > 0,
    queryFn: () => fetchAgneClassifications(companyId, id!, codes),
  });
}
