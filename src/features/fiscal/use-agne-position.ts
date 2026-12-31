import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { PositionImport } from "@/domain/agne-position";
import { importAgnePosition } from "./agne-position.functions";
import {
  fetchPositionMovement,
  fetchPositionRows,
  fetchPositionSnapshots,
  type PositionFilter,
} from "./agne-position-service";
const key = (c: string) => ["agne-position", c];
export const usePositionSnapshots = (c: string) =>
  useQuery({ queryKey: [...key(c), "history"], queryFn: () => fetchPositionSnapshots(c) });
export const usePositionRows = (
  c: string,
  id: string | undefined,
  page: number,
  search: string,
  filter: PositionFilter,
  movementId: string | undefined,
  boundary: "opening" | "closing" | undefined,
) =>
  useQuery({
    queryKey: [...key(c), id, page, search, filter, movementId, boundary],
    enabled: !!id,
    queryFn: () => fetchPositionRows(c, id!, page, search, filter, movementId, boundary),
  });
export const usePositionMovement = (
  c: string,
  id: string | undefined,
  movementId: string | undefined,
) =>
  useQuery({
    queryKey: [...key(c), "movement", id, movementId],
    enabled: !!id && !!movementId,
    queryFn: () => fetchPositionMovement(c, id!, movementId!),
  });
export function useImportPosition(
  c: string,
  onSuccess: (id: string, count: number, dup: boolean) => void,
  onError: () => void,
) {
  const qc = useQueryClient(),
    fn = useServerFn(importAgnePosition);
  return useMutation({
    mutationFn: (data: PositionImport) => fn({ data }),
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

import { fetchPositionInvoiceEvidence, type InvoiceEvidenceInput } from "./agne-position-service";
export function usePositionInvoiceEvidence(
  c: string,
  id: string,
  sku: string,
  input: InvoiceEvidenceInput | null,
) {
  return useQuery({
    queryKey: [...key(c), "invoice-evidence", id, sku, input],
    enabled: !!input,
    queryFn: () => fetchPositionInvoiceEvidence(c, id, sku, input!),
  });
}
