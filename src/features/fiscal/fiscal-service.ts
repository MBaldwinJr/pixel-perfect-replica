import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import type { ProductOutput, SupplierOutput, FiscalDirection } from "@/domain/fiscal-schema";
import { z } from "zod";

export type Supplier = Tables<"fiscal_suppliers">;
export type Product = Tables<"fiscal_products">;
export type FiscalDocument = Tables<"fiscal_documents">;
export type FiscalItem = Tables<"fiscal_document_items">;
export const PAGE_SIZE = 30;

function safeSearch(input: string) {
  // Treat search as literal text, not PostgREST filter syntax or SQL patterns.
  return input
    .trim()
    .replace(/[%_\\(),.]/g, " ")
    .slice(0, 80)
    .trim();
}
export async function fetchSuppliers(companyId: string, page: number, search: string) {
  let query = supabase
    .from("fiscal_suppliers")
    .select("*", { count: "exact" })
    .eq("company_id", companyId);
  const term = safeSearch(search);
  if (term) query = query.ilike(/^\d+$/.test(term) ? "cnpj" : "legal_name", `%${term}%`);
  const { data, error, count } = await query
    .order("legal_name")
    .order("id")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  return { rows: data, count: count ?? 0 };
}
export async function fetchProducts(companyId: string, page: number, search: string) {
  let query = supabase
    .from("fiscal_products")
    .select("*", { count: "exact" })
    .eq("company_id", companyId);
  const term = safeSearch(search);
  if (term) query = query.ilike("description", `%${term}%`);
  const { data, error, count } = await query
    .order("description")
    .order("id")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  return { rows: data, count: count ?? 0 };
}
export async function saveSupplier(companyId: string, input: SupplierOutput, id?: string) {
  const { cnpj, ...fields } = input;
  const query = id
    ? supabase.from("fiscal_suppliers").update(fields).eq("company_id", companyId).eq("id", id)
    : supabase.from("fiscal_suppliers").insert({ company_id: companyId, cnpj, ...fields });
  const { data, error } = await query.select("id").maybeSingle();
  if (error)
    throw new Error(error.code === "23505" ? "CNPJ já cadastrado nesta empresa." : error.message);
  if (!data) throw new Error("Nenhum fornecedor salvo. Verifique as permissões.");
}
export async function saveProduct(companyId: string, input: ProductOutput, id?: string) {
  const { sku, ...fields } = input;
  const query = id
    ? supabase.from("fiscal_products").update(fields).eq("company_id", companyId).eq("id", id)
    : supabase.from("fiscal_products").insert({ company_id: companyId, sku, ...fields });
  const { data, error } = await query.select("id").maybeSingle();
  if (error)
    throw new Error(
      error.code === "23505" ? "Código interno já cadastrado nesta empresa." : error.message,
    );
  if (!data) throw new Error("Nenhum produto salvo. Verifique as permissões.");
}
export async function fetchDocuments(
  companyId: string,
  page: number,
  period: string,
  direction: FiscalDirection,
) {
  const { start, end } = periodBounds(period);
  let query = supabase
    .from("fiscal_documents")
    .select("*", { count: "exact" })
    .eq("company_id", companyId)
    .eq("direction", direction);
  if (period) query = query.gte("issue_date", start).lt("issue_date", end);
  const { data, error, count } = await query
    .order("issue_date", { ascending: false })
    .order("id")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  return { rows: data, count: count ?? 0 };
}
export async function fetchItems(companyId: string, documentId: string) {
  const { data, error } = await supabase
    .from("fiscal_document_items")
    .select("*")
    .eq("company_id", companyId)
    .eq("document_id", documentId)
    .order("line")
    .limit(990);
  if (error) throw new Error(error.message);
  return data;
}
export function periodBounds(period: string): { start: string; end: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error("Competência inválida.");
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  if (year < 1900 || year > 9998) throw new Error("Competência inválida.");
  return {
    start: period + "-01",
    end: `${String(year + (month === 12 ? 1 : 0)).padStart(4, "0")}-${String(month === 12 ? 1 : month + 1).padStart(2, "0")}-01`,
  };
}
const taxEvidence = z.object({
  amount: z.string().nullable(),
  documents: z.number().int().nonnegative(),
});
const summarySchema = z.object({
  documents: z.number().int().nonnegative(),
  invoice_total: z.string().nullable(),
  invoice_total_rtc: z.string().nullable(),
  rtc_coverage: z.number().int().nonnegative(),
  sn_credit: taxEvidence.extend({ items: z.number().int().nonnegative() }),
  taxes: z.object({
    icms: taxEvidence,
    icms_st: taxEvidence,
    ipi: taxEvidence,
    pis: taxEvidence,
    cofins: taxEvidence,
    ibs: taxEvidence,
    cbs: taxEvidence,
  }),
});
export async function fetchFiscalSummary(
  companyId: string,
  period: string,
  direction: FiscalDirection,
) {
  const { data, error } = await supabase.rpc("fiscal_document_summary_direction", {
    _company_id: companyId,
    _period: periodBounds(period).start,
    _direction: direction,
  });
  if (error) throw new Error(error.message);
  return summarySchema.parse(data);
}
export type FiscalSummary = z.infer<typeof summarySchema>;

export async function fetchFiscalCount(
  companyId: string,
  table: "fiscal_suppliers" | "fiscal_products" | "fiscal_documents",
) {
  const { count, error } = await supabase
    .from(table)
    .select("id", { head: true, count: "exact" })
    .eq("company_id", companyId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}
