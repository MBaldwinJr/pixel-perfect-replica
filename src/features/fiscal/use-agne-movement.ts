import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { MovementImport } from "@/domain/agne-movement";
import { importAgneMovement } from "./agne-movement.functions";
import {
  fetchMovementRows,
  fetchMovementSalesReview,
  fetchMovementSnapshots,
} from "./agne-movement-service";

const key = (c: string) => ["agne-movement", c];
export function useMovementSnapshots(c: string) {
  return useQuery({ queryKey: [...key(c), "history"], queryFn: () => fetchMovementSnapshots(c) });
}
export function useMovementRows(
  c: string,
  id: string | undefined,
  page: number,
  search: string,
  filter: string,
  salesId: string | undefined,
) {
  return useQuery({
    queryKey: [...key(c), id, page, search, filter, salesId],
    enabled: !!id,
    queryFn: () => fetchMovementRows(c, id!, page, search, filter, salesId),
  });
}
export function useMovementSalesReview(
  c: string,
  id: string | undefined,
  salesId: string | undefined,
) {
  return useQuery({
    queryKey: [...key(c), "sales-review", id, salesId],
    enabled: !!id && !!salesId,
    queryFn: () => fetchMovementSalesReview(c, id!, salesId!),
  });
}
export function useImportMovement(
  c: string,
  onSuccess: (id: string, count: number, dup: boolean) => void,
  onError: () => void,
) {
  const qc = useQueryClient(),
    fn = useServerFn(importAgneMovement);
  return useMutation({
    mutationFn: (data: MovementImport) => fn({ data }),
    onSuccess: async (r) => {
      onSuccess(r.id, r.count, r.outcome === "duplicate");
      await Promise.all([
        qc.invalidateQueries({ queryKey: key(c) }),
        qc.invalidateQueries({ queryKey: ["audit", c] }),
      ]);
    },
    onError,
  });
}
