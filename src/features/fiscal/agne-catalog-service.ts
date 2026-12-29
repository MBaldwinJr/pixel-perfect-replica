import { supabase } from "@/integrations/supabase/client";
import { PAGE_SIZE } from "./fiscal-service";

export async function fetchAgneSnapshots(companyId: string) {
  const { data, error } = await supabase
    .from("fiscal_erp_product_imports")
    .select("*")
    .eq("company_id", companyId)
    .order("imported_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(10);
  if (error) throw new Error("Catálogo indisponível. Verifique a migration do AGNE.");
  return data;
}
export async function fetchAgneProducts(
  companyId: string,
  importId: string,
  page: number,
  searchField: "sku" | "barcode" | "description",
  search: string,
) {
  let query = supabase
    .from("fiscal_erp_product_rows")
    .select("*", { count: "exact" })
    .eq("company_id", companyId)
    .eq("import_id", importId);
  if (search) {
    if (searchField === "description")
      query = query.ilike("description", "%" + search.replace(/[%_\\]/g, " ").slice(0, 80) + "%");
    else query = query.eq(searchField, search.slice(0, 80));
  }
  const { data, error, count } = await query
    .order("description")
    .order("sku")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error("Não foi possível consultar produtos.");
  return { rows: data, count: count ?? 0 };
}

export async function fetchAgneClassifications(
  companyId: string,
  importId: string,
  codes: string[],
) {
  const result: { sku: string; ncm: string; cest: string | null }[] = [];
  for (let offset = 0; offset < codes.length; offset += 100) {
    const { data, error } = await supabase
      .from("fiscal_erp_product_rows")
      .select("sku,ncm,cest")
      .eq("company_id", companyId)
      .eq("import_id", importId)
      .in("sku", codes.slice(offset, offset + 100));
    if (error) throw new Error("Não foi possível comparar o catálogo.");
    result.push(...data);
  }
  return result;
}
