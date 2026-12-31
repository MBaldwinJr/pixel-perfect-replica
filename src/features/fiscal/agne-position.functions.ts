import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { positionImportSchema } from "@/domain/agne-position";
import { MAX_AGNE_PAYLOAD_BYTES } from "@/domain/agne-catalog";
import type { Json } from "@/integrations/supabase/types";
export const importAgnePosition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const parsed = positionImportSchema.parse(input);
    if (new TextEncoder().encode(JSON.stringify(parsed)).length > MAX_AGNE_PAYLOAD_BYTES)
      throw new Error("Relatório excede limite de dados.");
    return parsed;
  })
  .handler(async ({ data, context }) => {
    const { data: allowed, error: authError } = await context.supabase.rpc(
      "can_import_fiscal_nfe",
      { _company_id: data.companyId },
    );
    if (authError || !allowed) throw new Error("Importação indisponível para este perfil.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("import_agne_position_report", {
      _company_id: data.companyId,
      _actor_id: context.userId,
      _source_hash: data.sourceHash,
      _report_company: data.companyName,
      _report_cnpj: data.reportCnpj,
      _emitted_at: data.emittedAt,
      _page_count: data.pageCount,
      _summary: data.summary as Json,
      _rows: data.rows as Json,
    });
    if (error)
      throw new Error(
        "Importação não concluída. Confira o CNPJ e os dados; nenhum lote parcial é gravado.",
      );
    return z
      .object({
        id: z.string().uuid(),
        outcome: z.enum(["imported", "duplicate"]),
        count: z.number().int().positive(),
      })
      .parse(result);
  });
