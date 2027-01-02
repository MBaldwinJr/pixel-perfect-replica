import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { AgneSupplierImportInput } from "@/domain/agne-suppliers";
import {
  fetchAgneSupplierSnapshots,
  fetchAgneSupplierRows,
  fetchAgneSupplierMatches,
} from "./agne-suppliers-service";
import { importAgneSuppliers } from "./agne-suppliers.functions";
const key = (companyId: string) => ["agne-suppliers", companyId] as const;
export function useAgneSupplierSnapshots(companyId: string) {
  return useQuery({
    queryKey: [...key(companyId), "history"],
    queryFn: () => fetchAgneSupplierSnapshots(companyId),
  });
}
export function useAgneSupplierRows(
  companyId: string,
  id: string | undefined,
  page: number,
  field: "name" | "code" | "cnpj",
  search: string,
) {
  return useQuery({
    queryKey: [...key(companyId), id, page, field, search],
    enabled: !!id,
    queryFn: () => fetchAgneSupplierRows(companyId, id!, page, field, search),
  });
}
export function useAgneSupplierMatches(companyId: string, id: string | undefined, cnpj: string) {
  return useQuery({
    queryKey: [...key(companyId), "matches", id, cnpj],
    enabled: !!id && /^\d{14}$/.test(cnpj),
    queryFn: () => fetchAgneSupplierMatches(companyId, id!, cnpj),
  });
}
export function useImportAgneSuppliers(
  companyId: string,
  callbacks: {
    onSuccess: (r: { id: string; outcome: "imported" | "duplicate"; count: number }) => void;
    onError: () => void;
  },
) {
  const qc = useQueryClient(),
    fn = useServerFn(importAgneSuppliers);
  return useMutation({
    mutationFn: (data: AgneSupplierImportInput) => fn({ data }),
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
