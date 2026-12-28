import { supabase } from "@/integrations/supabase/client";
import type { AppRole } from "@/domain/roles";

export interface CompanyMember {
  readonly userId: string;
  readonly fullName: string | null;
  readonly email: string;
  readonly active: boolean;
  readonly roles: readonly AppRole[];
}

export async function fetchCompanyMembers(companyId: string): Promise<CompanyMember[]> {
  const { data: memberships, error } = await supabase
    .from("user_roles")
    .select("user_id, role, active")
    .eq("company_id", companyId);
  if (error) throw new Error(error.message);

  const byUser = new Map<string, typeof memberships>();
  for (const membership of memberships) {
    const grouped = byUser.get(membership.user_id) ?? [];
    grouped.push(membership);
    byUser.set(membership.user_id, grouped);
  }
  const ids = [...byUser.keys()];
  if (ids.length === 0) return [];

  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, email, active")
    .in("id", ids);
  if (profileError) throw new Error(profileError.message);

  return profiles
    .map((profile) => {
      const memberRoles = byUser.get(profile.id) ?? [];
      return {
        userId: profile.id,
        fullName: profile.full_name,
        email: profile.email,
        active: profile.active && memberRoles.some((membership) => membership.active),
        roles: [...new Set(memberRoles.map((membership) => membership.role))],
      };
    })
    .sort((a, b) => (a.fullName ?? a.email).localeCompare(b.fullName ?? b.email));
}

export async function replaceMemberRoles(
  companyId: string,
  userId: string,
  current: readonly AppRole[],
  next: readonly AppRole[],
): Promise<void> {
  const { data, error } = await supabase.rpc("replace_company_member_roles", {
    _company_id: companyId,
    _user_id: userId,
    _expected_roles: [...current],
    _roles: [...next],
  });
  if (error) throw new Error(error.message);
  if (data !== next.length) throw new Error("Não foi possível confirmar a atualização dos perfis.");
}
