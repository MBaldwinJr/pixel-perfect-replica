import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { AppRole } from "@/domain/roles";
import type { CompanyFormOutput } from "@/domain/company-schema";

export type Company = Database["public"]["Tables"]["companies"]["Row"];
export type IntegrationConfig = Pick<
  Database["public"]["Tables"]["integration_configs"]["Row"],
  "id" | "provider" | "integration_type" | "status"
>;
export type AuditLog = Pick<
  Database["public"]["Tables"]["audit_logs"]["Row"],
  "id" | "action" | "entity" | "created_at"
>;

export interface Membership {
  readonly company: Company;
  readonly roles: readonly AppRole[];
  readonly companyWideRoles: readonly AppRole[];
}

export async function fetchMyMemberships(userId: string): Promise<Membership[]> {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role, company_id, branch_id, companies(*)")
    .eq("user_id", userId)
    .eq("active", true);
  if (error) throw new Error(error.message);
  const grouped = new Map<
    string,
    { company: Company; roles: Set<AppRole>; companyWideRoles: Set<AppRole> }
  >();
  for (const row of data ?? []) {
    if (!row.companies) continue;
    const entry = grouped.get(row.company_id) ?? {
      company: row.companies,
      roles: new Set<AppRole>(),
      companyWideRoles: new Set<AppRole>(),
    };
    entry.roles.add(row.role);
    if (row.branch_id === null) entry.companyWideRoles.add(row.role);
    grouped.set(row.company_id, entry);
  }
  return [...grouped.values()]
    .map(({ company, roles, companyWideRoles }) => ({
      company,
      roles: [...roles],
      companyWideRoles: [...companyWideRoles],
    }))
    .sort(
      (a, b) =>
        a.company.legal_name.localeCompare(b.company.legal_name) ||
        a.company.id.localeCompare(b.company.id),
    );
}

export async function updateCompany(id: string, input: CompanyFormOutput): Promise<void> {
  const { data, error } = await supabase
    .from("companies")
    .update(input)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Nenhuma empresa atualizada. Verifique as permissões.");
}

export async function confirmCompanyData(id: string): Promise<void> {
  const { data, error } = await supabase
    .from("companies")
    .update({ data_confirmed_at: new Date().toISOString() })
    .eq("id", id)
    .select("data_confirmed_at")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.data_confirmed_at) throw new Error("Confirmação não registrada.");
}

export async function fetchIntegrations(companyId: string): Promise<IntegrationConfig[]> {
  const { data, error } = await supabase
    .from("integration_configs")
    .select("id, provider, integration_type, status")
    .eq("company_id", companyId)
    .order("integration_type")
    .order("provider");
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchRecentAudit(companyId: string, limit = 8): Promise<AuditLog[]> {
  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, action, entity, created_at")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data;
}
