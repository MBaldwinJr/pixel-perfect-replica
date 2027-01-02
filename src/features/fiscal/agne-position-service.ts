import { supabase } from "@/integrations/supabase/client";
import { PAGE_SIZE } from "./fiscal-service";
import { z } from "zod";
const stats = z.object({
  negative: z.number(),
  zero_cost: z.number(),
  large: z.number(),
  arithmetic: z.number(),
  joined: z.number(),
  review: z.number(),
  row_value: z.string(),
  review_value: z.string(),
  large_value: z.string(),
  without_large: z.string(),
  without_review: z.string(),
});
export async function fetchPositionSnapshots(companyId: string) {
  const { data, error } = await supabase
    .from("fiscal_erp_position_imports")
    .select("*")
    .eq("company_id", companyId)
    .order("imported_at", { ascending: false })
    .order("id")
    .limit(20);
  if (error) throw new Error("Posições de estoque indisponíveis.");
  return data.map((s) => ({ ...s, stats: stats.parse(s.stats) }));
}
export type PositionFilter = "all" | "review" | "large" | "negative" | "zero" | "arithmetic";
export async function fetchPositionRows(
  companyId: string,
  id: string,
  page: number,
  search: string,
  filter: PositionFilter,
  movementId: string | undefined,
  boundary: "opening" | "closing" | undefined,
) {
  let q = supabase
    .from("fiscal_erp_position_rows")
    .select("*", { count: "exact" })
    .eq("company_id", companyId)
    .eq("import_id", id);
  if (search)
    q = /^\d+$/.test(search)
      ? q.eq("sku", search.slice(0, 18))
      : q.ilike("description", "%" + search.replace(/[%_\\]/g, " ").slice(0, 80) + "%");
  const filters = {
    review: "review_flag",
    large: "large_flag",
    negative: "negative_flag",
    zero: "zero_cost_flag",
    arithmetic: "arithmetic_flag",
  } as const;
  if (filter !== "all") q = q.eq(filters[filter], true);
  const { data, error, count } = await q
    .order("reported_total", { ascending: false })
    .order("sku")
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error("Produtos indisponíveis.");
  const comparison = new Map<string, { quantity: number | null; valid: boolean }>();
  if (movementId && boundary && data.length) {
    const { data: mov, error: e } = await supabase
      .from("fiscal_erp_movement_rows")
      .select("sku,opening_quantity,closing_quantity,balance_day_sum,negative_days")
      .eq("company_id", companyId)
      .eq("import_id", movementId)
      .in(
        "sku",
        data.map((r) => r.sku),
      );
    if (e) throw new Error("Movimentação indisponível.");
    for (const r of mov)
      comparison.set(r.sku, {
        quantity: boundary === "opening" ? r.opening_quantity : r.closing_quantity,
        valid: r.balance_day_sum !== null && r.negative_days === 0,
      });
  }
  return {
    rows: data.map((r) => ({ ...r, comparison: comparison.get(r.sku) ?? null })),
    count: count ?? 0,
  };
}
export async function fetchPositionMovement(
  companyId: string,
  positionId: string,
  movementId: string,
) {
  const { data, error } = await supabase.rpc("agne_position_movement_review", {
    _company_id: companyId,
    _position_id: positionId,
    _movement_id: movementId,
  });
  if (error) throw new Error("Comparação indisponível ou datas incompatíveis.");
  return z
    .object({
      boundary: z.enum(["opening", "closing"]),
      both: z.number(),
      position_only: z.number(),
      movement_only: z.number(),
      unknown: z.number(),
      match: z.number(),
      difference: z.number(),
      eligible: z.number(),
      reference_value: z.string(),
    })
    .parse(data);
}

const rtcEvidenceSchema = z.object({
  items: z.number(),
  ibs: z.string().nullable(),
  cbs: z.string().nullable(),
  ibs_items: z.number(),
  cbs_items: z.number(),
});
export type InvoiceEvidenceInput = {
  issuer: string;
  code: string;
  cfop: string;
  start: string;
  end: string;
};
export async function fetchPositionInvoiceEvidence(
  companyId: string,
  id: string,
  sku: string,
  input: InvoiceEvidenceInput,
) {
  const { data, error } = await supabase.rpc("agne_position_invoice_evidence", {
    _company_id: companyId,
    _position_id: id,
    _sku: sku,
    _issuer_cnpj: input.issuer,
    _supplier_code: input.code,
    _cfop: input.cfop,
    _start: input.start,
    _end: input.end,
  });
  if (error)
    throw new Error("Evidência de XML indisponível. Verifique datas, identificação e permissões.");
  return z
    .object({
      lines: z.number(),
      documents: z.number(),
      quantity: z.string(),
      gross_value: z.string(),
      gross_weighted_price: z.string().nullable(),
      unit_price_min: z.string().nullable(),
      unit_price_max: z.string().nullable(),
      first_date: z.string().nullable(),
      last_date: z.string().nullable(),
      rtc_test: rtcEvidenceSchema,
      rtc_2027: rtcEvidenceSchema,
    })
    .parse(data);
}
