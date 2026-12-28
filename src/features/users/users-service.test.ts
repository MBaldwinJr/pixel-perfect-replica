import { beforeEach, describe, expect, it, vi } from "vitest";
import { replaceMemberRoles } from "./users-service";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from } }));

describe("atomic role replacement", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sends the full desired and expected role sets in one RPC, with no direct writes", async () => {
    rpc.mockResolvedValueOnce({ data: 2, error: null });
    await replaceMemberRoles("company", "user", ["compras"], ["fiscal", "financeiro"]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("replace_company_member_roles", {
      _company_id: "company",
      _user_id: "user",
      _expected_roles: ["compras"],
      _roles: ["fiscal", "financeiro"],
    });
    expect(from).not.toHaveBeenCalled();
  });

  it("propagates authorization/concurrency failures instead of retrying partial mutations", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Acesso negado." } });
    await expect(replaceMemberRoles("company", "user", ["compras"], ["admin"])).rejects.toThrow(
      "Acesso negado.",
    );
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalled();
  });

  it("does not report success when the database confirms an unexpected result", async () => {
    rpc.mockResolvedValueOnce({ data: 0, error: null });
    await expect(replaceMemberRoles("company", "user", ["compras"], ["fiscal"])).rejects.toThrow(
      "Não foi possível confirmar",
    );
  });
});
