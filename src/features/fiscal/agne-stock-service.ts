import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
import { PAGE_SIZE } from "./fiscal-service";

export type StockFilter = "all" | "positive" | "negative" | "zero" | "zero-cost";
export async function fetchStockSnapshots(companyId: string) {
  const { data, error } = await supabase
    .from("fiscal_erp_stock_imports")
    .select("*")
    .eq("company_id", companyId)
    .order("imported_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(10);
  if (error) throw new Error("Relatórios de estoque indisponíveis.");
  return data;
}
export async function fetchStockRows(
  companyId: string,
  id: string,
  page: number,
  field: "sku" | "description",
  search: string,
  filter: StockFilter,
) {
  let q = supabase
    .from("fiscal_erp_stock_rows")
    .select("*", { count: "exact" })
    .eq("company_id", companyId)
    .eq("import_id", id);
  if (search)
    q =
      field === "sku"
        ? q.eq("sku", search.slice(0, 18))
        : q.ilike("description", "%" + search.replace(/[%_\\]/g, " ").slice(0, 80) + "%");
  if (filter === "positive") q = q.gt("quantity", 0);
  if (filter === "negative") q = q.lt("quantity", 0);
  if (filter === "zero") q = q.eq("quantity", 0);
  if (filter === "zero-cost") q = q.gt("quantity", 0).eq("unit_cost", 0);
  const { data, error, count } = await q
    .order("description")
    .order("sku")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error("Não foi possível consultar estoque.");
  return { rows: data, count: count ?? 0 };
}
const coverageSchema = z.object({
  stock: z.number().int().nonnegative(),
  matched: z.number().int().nonnegative(),
  unmatched: z.number().int().nonnegative(),
});
export async function fetchStockCoverage(companyId: string, stockId: string, productId: string) {
  const { data, error } = await supabase.rpc("agne_stock_catalog_coverage", {
    _company_id: companyId,
    _stock_id: stockId,
    _product_id: productId,
  });
  if (error) throw new Error("Comparação com catálogo indisponível.");
  return coverageSchema.parse(data);
}
