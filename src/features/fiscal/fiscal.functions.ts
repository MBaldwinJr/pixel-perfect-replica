import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_NFE_BYTES, fiscalDirections } from "@/domain/fiscal-schema";
import type { Json } from "@/integrations/supabase/types";

const inputSchema = z.object({
  companyId: z.string().uuid(),
  xml: z.string().min(1).max(MAX_NFE_BYTES),
  direction: z.enum(fiscalDirections),
});
const resultSchema = z.object({
  id: z.string().uuid(),
  outcome: z.enum(["imported", "duplicate"]),
});

export const importNfe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    // Before parsing untrusted XML or touching the service role, check current
    // company-wide membership and migration readiness using the user JWT.
    const { data: allowed, error: authError } = await context.supabase.rpc(
      "can_import_fiscal_nfe",
      {
        _company_id: data.companyId,
      },
    );
    if (authError)
      throw new Error("Base fiscal indisponível. Verifique as migrations com o administrador.");
    if (!allowed)
      throw new Error("Acesso negado: perfil fiscal ou administrador da empresa necessário.");
    const { parseNfe } = await import("@/domain/nfe");
    const parsed = parseNfe(data.xml, data.direction);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("import_fiscal_nfe", {
      _company_id: data.companyId,
      _actor_id: context.userId,
      _xml: data.xml,
      _data: parsed as Json,
    });
    if (error) {
      // Never return raw XML, query fragments, or private backend details.
      if (error.code === "23505")
        throw new Error("Chave já importada com conteúdo ou direção diferente. Revise o arquivo.");
      if (error.code === "42501") throw new Error("Acesso negado ou vínculo alterado.");
      if (error.code === "22023")
        throw new Error(
          data.direction === "received"
            ? "Documento inválido ou CNPJ destinatário não pertence à empresa selecionada."
            : "Documento inválido ou CNPJ emitente não pertence à empresa selecionada.",
        );
      throw new Error("Não foi possível registrar a NF-e. Nenhuma gravação parcial é realizada.");
    }
    return resultSchema.parse(result);
  });
