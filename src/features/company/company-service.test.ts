import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchMyMemberships, confirmCompanyData, updateCompany } from "./company-service";
import type { CompanyFormOutput } from "@/domain/company-schema";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));

describe("company selection and verified writes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("groups distinct roles by company and returns all visible memberships", async () => {
    const a = { id: "a", legal_name: "Empresa A" };
    const b = { id: "b", legal_name: "Empresa B" };
    const eq = vi.fn().mockResolvedValue({
      data: [
        { role: "admin", company_id: "b", branch_id: null, companies: b },
        { role: "compras", company_id: "a", branch_id: null, companies: a },
        { role: "compras", company_id: "a", branch_id: null, companies: a },
        { role: "fiscal", company_id: "a", branch_id: "branch", companies: a },
        { role: "admin", company_id: "inactive", companies: null },
      ],
      error: null,
    });
    from.mockReturnValue({ select: () => ({ eq: () => ({ eq }) }) });
    expect(await fetchMyMemberships("user")).toEqual([
      { company: a, roles: ["compras", "fiscal"], companyWideRoles: ["compras"] },
      { company: b, roles: ["admin"], companyWideRoles: ["admin"] },
    ]);
    expect(eq).toHaveBeenCalledWith("active", true);
  });

  it("rejects silent no-op updates blocked by RLS", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    from.mockReturnValue({ update: () => ({ eq: () => ({ select: () => ({ maybeSingle }) }) }) });
    await expect(updateCompany("id", {} as CompanyFormOutput)).rejects.toThrow(
      "Nenhuma empresa atualizada",
    );
    await expect(confirmCompanyData("id")).rejects.toThrow("Confirmação não registrada");
  });

  it("does not send a client-supplied confirmation actor", async () => {
    const update = vi.fn().mockReturnValue({
      eq: () => ({
        select: () => ({
          maybeSingle: async () => ({ data: { data_confirmed_at: "confirmed" }, error: null }),
        }),
      }),
    });
    from.mockReturnValue({ update });
    await confirmCompanyData("id");
    expect(update).toHaveBeenCalledWith({ data_confirmed_at: expect.any(String) });
  });
});
