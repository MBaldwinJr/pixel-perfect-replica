import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
import { salesSummarySchema } from "@/domain/agne-sales";
import { PAGE_SIZE } from "./fiscal-service";
export type SalesFilter = "all" | "A" | "B" | "C" | "N" | "negative" | "zero-cost";
const statsSchema = z.object({
  negative: z.number(),
  zero_net: z.number(),
  positive_zero_cost: z.number(),
  net_mismatch: z.number(),
  result_mismatch: z.number(),
});
export async function fetchSalesSnapshots(companyId: string) {
  const { data, error } = await supabase
    .from("fiscal_erp_sales_imports")
    .select("*")
    .eq("company_id", companyId)
    .order("imported_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(10);
  if (error) throw new Error("Relatórios de vendas indisponíveis.");
  return data.map((s) => ({
    ...s,
    summary: salesSummarySchema.parse(s.summary),
    row_sums: salesSummarySchema.parse(s.row_sums),
    stats: statsSchema.parse(s.stats),
  }));
}
export async function fetchSalesRows(
  companyId: string,
  id: string,
  page: number,
  field: "sku" | "description",
  search: string,
  filter: SalesFilter,
) {
  let q = supabase
    .from("fiscal_erp_sales_rows")
    .select("*", { count: "exact" })
    .eq("company_id", companyId)
    .eq("import_id", id);
  if (search)
    q =
      field === "sku"
        ? q.eq("sku", search.slice(0, 18))
        : q.ilike("description", "%" + search.replace(/[%_\\]/g, " ").slice(0, 80) + "%");
  if (filter === "negative") q = q.lt("result", 0);
  else if (filter === "zero-cost") q = q.gt("net_sales", 0).eq("cost", 0);
  else if (filter !== "all") q = q.eq("abc_class", filter);
  const { data, error, count } = await q
    .order("abc_rank")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error("Não foi possível consultar vendas.");
  return { rows: data, count: count ?? 0 };
}
const abcSchema = z.array(
  z.object({ class: z.enum(["A", "B", "C", "N"]), count: z.number().int(), net: z.string() }),
);
export async function fetchSalesAbc(companyId: string, id: string) {
  const { data, error } = await supabase.rpc("agne_sales_abc", {
    _company_id: companyId,
    _sales_id: id,
  });
  if (error) throw new Error("Curva ABC indisponível.");
  return abcSchema.parse(data);
}
export async function fetchSalesCatalog(companyId: string, id: string, productId: string) {
  const { data, error } = await supabase.rpc("agne_sales_catalog_coverage", {
    _company_id: companyId,
    _sales_id: id,
    _product_id: productId,
  });
  if (error) throw new Error("Comparação de catálogo indisponível.");
  return z.object({ matched: z.number(), unmatched: z.number() }).parse(data);
}
const stockReviewSchema = z.object({
  matched: z.number(),
  sales_unmatched: z.number(),
  stock_absent: z.number(),
  stock_absent_cost: z.string(),
  stock_nonpositive: z.number(),
  stock_nonpositive_cost: z.string(),
  sold_nonpositive_stock: z.number(),
  top_rows: z.array(
    z.object({
      sku: z.string(),
      description: z.string(),
      unit: z.string(),
      quantity: z.number(),
      total_cost: z.number(),
      reason: z.enum(["absent", "nonpositive"]),
    }),
  ),
});
export async function fetchSalesStock(companyId: string, id: string, stockId: string) {
  const { data, error } = await supabase.rpc("agne_sales_stock_review", {
    _company_id: companyId,
    _sales_id: id,
    _stock_id: stockId,
  });
  if (error) throw new Error("Comparação de estoque indisponível.");
  return stockReviewSchema.parse(data);
}
