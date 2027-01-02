import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { agneStockImportSchema } from "@/domain/agne-stock";
import { MAX_AGNE_PAYLOAD_BYTES } from "@/domain/agne-catalog";
import type { Json } from "@/integrations/supabase/types";

const resultSchema = z.object({
  id: z.string().uuid(),
  outcome: z.enum(["imported", "duplicate"]),
  count: z.number().int().positive(),
});

export const importAgneStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const parsed = agneStockImportSchema.parse(input);
    if (new TextEncoder().encode(JSON.stringify(parsed)).length > MAX_AGNE_PAYLOAD_BYTES)
      throw new Error("Relatório excede o limite de dados.");
    return parsed;
  })
  .handler(async ({ data, context }) => {
    const { data: allowed, error: authError } = await context.supabase.rpc(
      "can_import_fiscal_nfe",
      { _company_id: data.companyId },
    );
    if (authError) throw new Error("Base fiscal indisponível.");
    if (!allowed)
      throw new Error("Apenas administrador ou perfil fiscal da empresa pode importar.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("import_agne_stock_report", {
      _company_id: data.companyId,
      _actor_id: context.userId,
      _source_hash: data.sourceHash,
      _report_company: data.reportCompany,
      _page_dates: data.pageDates as Json,
      _summary: data.summary as Json,
      _page_count: data.pageCount,
      _rows: data.rows as Json,
    });
    if (error) {
      if (error.code === "23505")
        throw new Error("Conflito de conteúdo ou código duplicado. Revise o relatório.");
      if (error.code === "42501") throw new Error("Acesso negado ou vínculo alterado.");
      throw new Error(
        "Não foi possível registrar o relatório. Nenhuma gravação parcial é realizada.",
      );
    }
    return resultSchema.parse(result);
  });
