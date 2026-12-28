import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset, signIn } from "./auth-service";
import { emailField, signInSchema, type SignInFormValues } from "@/domain/user-schema";

function FieldError({ message }: { readonly message?: string | undefined }) {
  return message ? <p className="text-xs text-destructive">{message}</p> : null;
}

export function SignInForm({ onSuccess }: { readonly onSuccess: () => void }) {
  const form = useForm<SignInFormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "" },
  });
  const [resetting, setResetting] = useState(false);
  const submit = form.handleSubmit(async (v) => {
    try {
      await signIn(v.email, v.password);
      onSuccess();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao entrar.");
    }
  });
  const forgot = async () => {
    const email = form.getValues("email");
    if (!emailField.safeParse(email).success) {
      form.setError("email", { message: "Informe o e-mail para redefinir a senha" });
      return;
    }
    setResetting(true);
    try {
      await requestPasswordReset(email);
      toast.success("Se o e-mail existir, você receberá um link de redefinição.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao enviar.");
    } finally {
      setResetting(false);
    }
  };
  const err = form.formState.errors;
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <div className="grid gap-1.5">
        <Label htmlFor="si-email">E-mail</Label>
        <Input id="si-email" type="email" autoComplete="email" {...form.register("email")} />
        <FieldError message={err.email?.message} />
      </div>
      <div className="grid gap-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="si-pass">Senha</Label>
          <button
            type="button"
            onClick={forgot}
            disabled={resetting}
            className="text-xs text-primary hover:underline"
          >
            Esqueci a senha
          </button>
        </div>
        <Input
          id="si-pass"
          type="password"
          autoComplete="current-password"
          {...form.register("password")}
        />
        <FieldError message={err.password?.message} />
      </div>
      <Button type="submit" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? "Entrando…" : "Entrar"}
      </Button>
    </form>
  );
}

export function SignUpForm() {
  return (
    <div role="status" className="rounded-lg border p-4 text-sm text-muted-foreground">
      O cadastro público está desativado por segurança. Solicite ao administrador da empresa que
      crie seu acesso e atribua os módulos necessários.
    </div>
  );
}
