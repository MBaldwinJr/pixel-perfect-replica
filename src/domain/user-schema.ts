import { z } from "zod";
import { APP_ROLES } from "./roles";

export const emailField = z.string().trim().email("E-mail inválido").max(255);
const fullNameField = z.string().trim().min(2, "Informe o nome").max(150);
const passwordField = z.string().min(8, "Mínimo de 8 caracteres").max(72);

export const signInSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Informe a senha"),
});

export const createUserFormSchema = z.object({
  fullName: fullNameField,
  email: emailField,
  password: passwordField,
});

export const createCompanyUserSchema = createUserFormSchema.extend({
  companyId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email("E-mail inválido").max(255),
  roles: z
    .array(z.enum(APP_ROLES))
    .min(1)
    .max(APP_ROLES.length)
    .refine((roles) => new Set(roles).size === roles.length, "Perfis duplicados."),
});

export const setCompanyUserActiveSchema = z.object({
  companyId: z.string().uuid(),
  userId: z.string().uuid(),
  active: z.boolean(),
});

export type CreateUserFormValues = z.infer<typeof createUserFormSchema>;
export type SignInFormValues = z.infer<typeof signInSchema>;
