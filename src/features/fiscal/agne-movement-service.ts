import { supabase } from "@/integrations/supabase/client";
import { PAGE_SIZE } from "./fiscal-service";
import { z } from "zod";

const statsSchema = z.object({
  movements: z.number(),
  valid: z.number(),
  divergent: z.number(),
  breaks: z.number(),
  negative: z.number(),
  zero: z.number(),
  unknown: z.number(),
});
export async function fetchMovementSnapshots(companyId: string) {
  const { data, error } = await supabase
    .from("fiscal_erp_movement_imports")
    .select("*")
    .eq("company_id", companyId)
    .order("imported_at", { ascending: false })
    .order("id")
    .limit(10);
  if (error) throw new Error("Relatórios de movimentação indisponíveis.");
  return data.map((s) => ({ ...s, stats: statsSchema.parse(s.stats) }));
}
export async function fetchMovementRows(
  companyId: string,
  id: string,
  page: number,
  search: string,
  filter: string,
  salesId?: string,
) {
  let q = supabase
    .from("fiscal_erp_movement_rows")
    .select("*", { count: "exact" })
    .eq("company_id", companyId)
    .eq("import_id", id);
  if (search)
    q = /^\d+$/.test(search)
      ? q.eq("sku", search.slice(0, 18))
      : q.ilike("description", "%" + search.replace(/[%_\\]/g, " ").slice(0, 80) + "%");
  if (filter === "invalid") q = q.is("balance_day_sum", null);
  if (filter === "negative") q = q.gt("negative_days", 0);
  if (filter === "zero") q = q.gt("zero_days", 0);
  const { data, error, count } = await q
    .order("sku")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error("Produtos indisponíveis.");
  let sales = new Map<string, number>();
  if (salesId && data.length) {
    const { data: s, error: e } = await supabase
      .from("fiscal_erp_sales_rows")
      .select("sku,quantity")
      .eq("company_id", companyId)
      .eq("import_id", salesId)
      .in(
        "sku",
        data.map((r) => r.sku),
      );
    if (e) throw new Error("Vendas indisponíveis.");
    sales = new Map(s.map((r) => [r.sku, r.quantity]));
  }
  return {
    rows: data.map((r) => ({ ...r, sales_qty: sales.get(r.sku) ?? null })),
    count: count ?? 0,
  };
}
export async function fetchMovementSalesReview(
  companyId: string,
  movementId: string,
  salesId: string,
) {
  const { data, error } = await supabase.rpc("agne_movement_sales_review", {
    _company_id: companyId,
    _movement_id: movementId,
    _sales_id: salesId,
  });
  if (error) throw new Error("Comparação indisponível.");
  return z
    .object({ matched: z.number(), quantity_match: z.number(), eligible: z.number() })
    .parse(data);
}
