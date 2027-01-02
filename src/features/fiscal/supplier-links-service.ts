import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { InvoiceEvidenceInput } from "./agne-position-service";

const candidateSchema = z.object({
  document_id: z.uuid(),
  line: z.number().int(),
  number: z.string(),
  issue_date: z.string(),
  issuer_name: z.string(),
  description: z.string(),
  ncm: z.string(),
  cfop: z.string(),
  unit: z.string(),
  supplier_code: z.string(),
});
export type SupplierCandidate = z.infer<typeof candidateSchema>;
export async function fetchSupplierCandidates(
  companyId: string,
  positionId: string,
  sku: string,
  input: InvoiceEvidenceInput,
) {
  const { data, error } = await supabase.rpc("supplier_product_link_candidates", {
    _company_id: companyId,
    _position_id: positionId,
    _sku: sku,
    _issuer_cnpj: input.issuer,
    _supplier_code: input.code,
    _cfop: input.cfop,
    _start: input.start,
    _end: input.end,
  });
  if (error)
    throw new Error(
      "Não foi possível localizar a linha de evidência. Verifique o CNPJ e o período.",
    );
  return z.array(candidateSchema).max(51).parse(data);
}
export async function fetchSupplierLinks(companyId: string, sku: string, unit: string) {
  const { data, error } = await supabase
    .from("fiscal_supplier_product_links")
    .select("*")
    .eq("company_id", companyId)
    .eq("sku", sku)
    .eq("unit", unit.trim().toUpperCase())
    .order("revoked_at", { ascending: true, nullsFirst: true })
    .order("reviewed_at", { ascending: false })
    .order("id")
    .limit(100);
  if (error) throw new Error("Vínculos indisponíveis.");
  return data;
}
const historySchema = z.object({
  phase: z.enum(["test", "post_transition"]),
  rows: z
    .array(
      z.object({
        issuer_cnpj: z.string(),
        issuer_name: z.string(),
        links: z.number().int(),
        all_links_cover_period: z.boolean(),
        items: z.number().int(),
        documents: z.number().int(),
        quantity: z.string().nullable(),
        gross_value: z.string().nullable(),
        gross_unit: z.string().nullable(),
        ibs: z.string().nullable(),
        ibs_items: z.number().int(),
        cbs: z.string().nullable(),
        cbs_items: z.number().int(),
        first_date: z.string().nullable(),
        last_date: z.string().nullable(),
      }),
    )
    .max(100),
});
export type HistoryRange = { start: string; end: string };
export async function fetchSupplierHistory(
  companyId: string,
  positionId: string,
  sku: string,
  range: HistoryRange,
) {
  const { data, error } = await supabase.rpc("supplier_product_history", {
    _company_id: companyId,
    _position_id: positionId,
    _sku: sku,
    _start: range.start,
    _end: range.end,
  });
  if (error) throw new Error("Histórico indisponível. Confira o intervalo e a fase tributária.");
  return historySchema.parse(data);
}
