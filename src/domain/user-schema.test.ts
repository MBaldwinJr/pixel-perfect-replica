import { describe, expect, it } from "vitest";
import { APP_ROLES } from "./roles";
import {
  createCompanyUserSchema,
  createUserFormSchema,
  setCompanyUserActiveSchema,
  signInSchema,
} from "./user-schema";

const companyId = "a0000000-0000-4000-8000-000000000001";
const userId = "b0000000-0000-4000-8000-000000000002";
const valid = {
  companyId,
  fullName: "  Usuário de Teste  ",
  email: "  TESTE@EXAMPLE.COM  ",
  password: "Senha-Teste",
  roles: ["fiscal", "auditor"],
};

describe("user validation with Zod v4", () => {
  it("normalizes names and email at the server boundary, preserving the password", () => {
    expect(createCompanyUserSchema.parse(valid)).toEqual({
      ...valid,
      fullName: "Usuário de Teste",
      email: "teste@example.com",
    });
  });

  it("strips untrusted metadata and actor fields", () => {
    const parsed = createCompanyUserSchema.parse({
      ...valid,
      actor_id: userId,
      app_metadata: { role: "admin" },
      user_metadata: { companyId: userId },
    });
    expect(parsed).not.toHaveProperty("actor_id");
    expect(parsed).not.toHaveProperty("app_metadata");
    expect(parsed).not.toHaveProperty("user_metadata");
  });

  it.each([[], ["fiscal", "fiscal"], ["superadmin"], [...APP_ROLES, "auditor"], "admin"])(
    "rejects invalid role selection %j",
    (roles) => {
      expect(createCompanyUserSchema.safeParse({ ...valid, roles }).success).toBe(false);
    },
  );

  it("accepts each supported role, including all distinct roles", () => {
    expect(createCompanyUserSchema.safeParse({ ...valid, roles: APP_ROLES }).success).toBe(true);
  });

  it.each([
    { companyId: "another-company" },
    { email: "invalid" },
    { fullName: " " },
    { password: "short" },
    { password: "x".repeat(73) },
  ])("rejects invalid provisioning fields %j", (invalid) => {
    expect(createCompanyUserSchema.safeParse({ ...valid, ...invalid }).success).toBe(false);
  });

  it("accepts password length boundaries and preserves intentional whitespace", () => {
    for (const password of [" 123456 ", "x".repeat(72)]) {
      expect(createUserFormSchema.parse({ ...valid, password }).password).toBe(password);
    }
  });

  it("requires an actual boolean and well-formed UUIDs for suspension", () => {
    expect(setCompanyUserActiveSchema.parse({ companyId, userId, active: false }).active).toBe(
      false,
    );
    expect(
      setCompanyUserActiveSchema.safeParse({ companyId, userId, active: "false" }).success,
    ).toBe(false);
    expect(
      setCompanyUserActiveSchema.safeParse({ companyId, userId: "bad", active: true }).success,
    ).toBe(false);
  });

  it("sign-in trims the email but does not enforce a new-password length or trim the password", () => {
    expect(signInSchema.parse({ email: " user@example.com ", password: " x " })).toEqual({
      email: "user@example.com",
      password: " x ",
    });
    expect(signInSchema.safeParse({ email: "user@example.com", password: "" }).success).toBe(false);
  });
});
