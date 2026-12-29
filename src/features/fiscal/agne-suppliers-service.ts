import { supabase } from "@/integrations/supabase/client";
import { PAGE_SIZE } from "./fiscal-service";

export async function fetchAgneSupplierSnapshots(companyId: string) {
  const { data, error } = await supabase
    .from("fiscal_erp_supplier_imports")
    .select("*")
    .eq("company_id", companyId)
    .order("imported_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(10);
  if (error) throw new Error("Catálogo de fornecedores indisponível.");
  return data;
}
export async function fetchAgneSupplierRows(
  companyId: string,
  id: string,
  page: number,
  field: "name" | "code" | "cnpj",
  search: string,
) {
  let query = supabase
    .from("fiscal_erp_supplier_rows")
    .select("*", { count: "exact" })
    .eq("company_id", companyId)
    .eq("import_id", id);
  if (search) {
    if (field === "name")
      query = query.ilike("name", "%" + search.replace(/[%_\\]/g, " ").slice(0, 100) + "%");
    else if (field === "cnpj") query = query.eq("cnpj", search.replace(/[./-]/g, "").slice(0, 14));
    else query = query.eq("code", search.slice(0, 18));
  }
  const { data, error, count } = await query
    .order("name")
    .order("code")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error("Não foi possível consultar fornecedores.");
  return { rows: data, count: count ?? 0 };
}
export async function fetchAgneSupplierMatches(companyId: string, id: string, cnpj: string) {
  const { data, error, count } = await supabase
    .from("fiscal_erp_supplier_rows")
    .select("code,name,status", { count: "exact" })
    .eq("company_id", companyId)
    .eq("import_id", id)
    .eq("cnpj", cnpj)
    .eq("cnpj_valid", true)
    .order("code")
    .limit(20);
  if (error) throw new Error("Não foi possível comparar o fornecedor.");
  return { rows: data, count: count ?? 0 };
}
