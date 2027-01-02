import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supplierLinkReviewSchema, supplierLinkRevokeSchema } from "@/domain/supplier-links";
const resultSchema = z.object({
  id: z.uuid(),
  outcome: z.enum(["created", "duplicate", "revoked"]),
});

export const reviewSupplierLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => supplierLinkReviewSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: allowed, error: authError } = await context.supabase.rpc(
      "can_import_fiscal_nfe",
      { _company_id: data.companyId },
    );
    if (authError || !allowed)
      throw new Error("Vínculo exige perfil fiscal ou administrador de empresa.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("review_supplier_product_link", {
      _company_id: data.companyId,
      _actor_id: context.userId,
      _position_id: data.positionId,
      _sku: data.sku,
      _document_id: data.documentId,
      _line: data.line,
      _valid_from: data.validFrom,
      _valid_until: data.validUntil,
      _note: data.note,
    });
    if (error) {
      if (error.code === "23505")
        throw new Error(
          "Vínculo sobreposto. Revise ou revogue o vínculo anterior antes de confirmar.",
        );
      throw new Error(
        "Vínculo não registrado. Verifique permissões, unidade, classificação e validade.",
      );
    }
    return resultSchema.parse(result);
  });
export const revokeSupplierLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => supplierLinkRevokeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: allowed, error: authError } = await context.supabase.rpc(
      "can_import_fiscal_nfe",
      { _company_id: data.companyId },
    );
    if (authError || !allowed)
      throw new Error("Revogação exige perfil fiscal ou administrador de empresa.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("revoke_supplier_product_link", {
      _company_id: data.companyId,
      _actor_id: context.userId,
      _id: data.id,
      _note: data.note,
    });
    if (error)
      throw new Error("Não foi possível revogar o vínculo. Verifique as permissões e o motivo.");
    return resultSchema.parse(result);
  });
