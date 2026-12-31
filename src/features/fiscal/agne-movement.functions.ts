import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { movementImportSchema } from "@/domain/agne-movement";
import { MAX_AGNE_PAYLOAD_BYTES } from "@/domain/agne-catalog";
import type { Json } from "@/integrations/supabase/types";

export const importAgneMovement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const parsed = movementImportSchema.parse(input);
    if (new TextEncoder().encode(JSON.stringify(parsed)).length > MAX_AGNE_PAYLOAD_BYTES)
      throw new Error("Resumo excede limite de dados.");
    return parsed;
  })
  .handler(async ({ data, context }) => {
    const { data: allowed, error: authError } = await context.supabase.rpc(
      "can_import_fiscal_nfe",
      { _company_id: data.companyId },
    );
    if (authError || !allowed) throw new Error("Importação indisponível para este perfil.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("import_agne_movement_report", {
      _company_id: data.companyId,
      _actor_id: context.userId,
      _source_hash: data.sourceHash,
      _period_start: data.periodStart,
      _period_end: data.periodEnd,
      _page_count: data.pageCount,
      _declared_total: Number(data.declaredTotal),
      _rows: data.rows as Json,
    });
    if (error)
      throw new Error("Não foi possível registrar o resumo. Nenhum lote parcial é gravado.");
    return z
      .object({
        id: z.string().uuid(),
        outcome: z.enum(["imported", "duplicate"]),
        count: z.number().int().positive(),
      })
      .parse(result);
  });
