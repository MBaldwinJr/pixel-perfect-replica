import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { periodBounds } from "./fiscal-service";

const supplierEvidenceSchema = z.object({
  count: z.number().int().nonnegative(),
  rows: z.array(
    z.object({
      issuer_cnpj: z.string(),
      issuer_crt: z.enum(["1", "2", "3", "4"]).nullable(),
      issuer_name: z.string(),
      documents: z.number().int().positive(),
      invoice_total: z.string(),
      invoice_total_rtc: z.string().nullable(),
      rtc_total_documents: z.number().int().nonnegative(),
      ibs: z.string().nullable(),
      ibs_documents: z.number().int().nonnegative(),
      cbs: z.string().nullable(),
      cbs_documents: z.number().int().nonnegative(),
      first_date: z.string(),
      last_date: z.string(),
    }),
  ),
});
export async function fetchSupplierRtcEvidence(
  companyId: string,
  period: string,
  issuer: string | null,
  page: number,
) {
  const { data, error } = await supabase.rpc("fiscal_supplier_rtc_summary", {
    _company_id: companyId,
    _period: periodBounds(period).start,
    _issuer_cnpj: issuer,
    _page: page,
  });
  if (error)
    throw new Error("Conferência por fornecedor indisponível. Verifique as permissões e filtros.");
  return supplierEvidenceSchema.parse(data);
}
