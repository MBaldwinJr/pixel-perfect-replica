import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { APP_ROLES } from "@/domain/roles";

const companyIdSchema = z.string().uuid();

async function assertCompanyAdmin(
  supabase: SupabaseClient<Database>,
  companyId: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("can_provision_company_member_v2", {
    _company_id: companyId,
  });
  if (error)
    throw new Error("Não foi possível validar a versão de segurança e as permissões do banco.");
  if (!data) throw new Error("Acesso negado: somente administradores podem gerenciar usuários.");
}

const createUserSchema = z.object({
  companyId: companyIdSchema,
  email: z.string().trim().toLowerCase().email().max(255),
  fullName: z.string().trim().min(2).max(150),
  password: z.string().min(8).max(72),
  roles: z
    .array(z.enum(APP_ROLES))
    .min(1)
    .max(APP_ROLES.length)
    .refine((roles) => new Set(roles).size === roles.length, "Perfis duplicados."),
});

export const createCompanyUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => createUserSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertCompanyAdmin(context.supabase, data.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.fullName },
      // Trusted Admin API metadata is consumed by the deferred auth.users
      // INSERT trigger at commit, after GoTrue has persisted app_metadata. User-editable metadata grants no roles.
      app_metadata: {
        peixoto_provisioning: {
          company_id: data.companyId,
          actor_id: context.userId,
          roles: data.roles,
        },
      },
    });
    if (error || !created.user) {
      throw new Error(
        error?.message.includes("already")
          ? "Este e-mail já possui conta."
          : (error?.message ?? "Falha ao criar usuário."),
      );
    }

    // Fail closed if the Auth service or schema does not support the atomic
    // provisioning contract. Never delete a user on an ambiguous network error.
    const { data: roles, error: roleError } = await context.supabase
      .from("user_roles")
      .select("role, active")
      .eq("company_id", data.companyId)
      .eq("user_id", created.user.id);
    if (
      roleError ||
      roles?.length !== data.roles.length ||
      !roles.every((membership) => membership.active && data.roles.includes(membership.role))
    ) {
      console.error("User provisioning verification failed", { userId: created.user.id });
      throw new Error(
        "Não foi possível confirmar o provisionamento. Solicite revisão administrativa antes de tentar novamente.",
      );
    }
    return { userId: created.user.id };
  });

const setActiveSchema = z.object({
  companyId: companyIdSchema,
  userId: z.string().uuid(),
  active: z.boolean(),
});

export const setCompanyUserActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => setActiveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: updated, error } = await context.supabase.rpc("set_company_member_active", {
      _company_id: data.companyId,
      _user_id: data.userId,
      _active: data.active,
    });
    if (error) throw new Error(error.message);
    if (!updated) throw new Error("Nenhum vínculo foi atualizado.");
    return { ok: true, updatedMemberships: updated };
  });
