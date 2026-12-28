import { useEffect, useState } from "react";
import { Outlet, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ShieldOff } from "lucide-react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { UserMenu } from "@/components/layout/user-menu";
import { ErrorState, LoadingState } from "@/components/layout/state-views";
import { useAuth } from "@/features/auth/auth-provider";
import { useMemberships } from "@/features/company/use-company";
import { MembershipProvider } from "@/features/company/membership-context";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { session, user, loading } = useAuth();
  const navigate = useNavigate();
  const memberships = useMemberships();
  const [selection, setSelection] = useState<{ userId: string; companyId: string } | null>(null);
  const selectedId = selection?.userId === user?.id ? selection?.companyId : null;
  const current = selectedId
    ? memberships.data?.find((m) => m.company.id === selectedId)
    : memberships.data?.length === 1
      ? memberships.data[0]
      : undefined;

  useEffect(() => {
    if (!loading && !session) void navigate({ to: "/auth" });
  }, [loading, session, navigate]);

  if (loading || !session || !user) return <LoadingState label="Verificando sessão…" />;
  if (memberships.isPending) return <LoadingState label="Carregando permissões…" />;
  if (memberships.isError)
    return (
      <ErrorState message={memberships.error.message} onRetry={() => void memberships.refetch()} />
    );

  if (!memberships.data?.length) {
    return (
      <main className="grid min-h-screen place-items-center px-4">
        <div className="max-w-md text-center">
          <ShieldOff className="mx-auto size-8 text-warning" aria-hidden />
          <h1 className="mt-4 font-display text-xl font-semibold">Acesso aguardando liberação</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Sua conta ({user.email}) ainda não possui perfil em nenhuma empresa, ou foi desativada.
            Solicite a liberação a um administrador.
          </p>
          <div className="mt-6 flex justify-center">
            <UserMenu email={user.email ?? ""} roles={[]} />
          </div>
        </div>
      </main>
    );
  }

  const selectCompany = (companyId: string) => setSelection({ userId: user.id, companyId });
  const companySelector = (
    <select
      aria-label="Empresa ativa"
      className="max-w-xs rounded-md border border-border bg-background px-3 py-2 text-sm"
      value={current?.company.id ?? ""}
      onChange={(event) => selectCompany(event.target.value)}
    >
      <option value="" disabled>
        Selecione a empresa
      </option>
      {memberships.data.map((m) => (
        <option key={m.company.id} value={m.company.id}>
          {m.company.legal_name}
        </option>
      ))}
    </select>
  );
  if (!current)
    return (
      <main className="grid min-h-screen place-items-center p-4">
        <div className="grid gap-4 text-center">
          <h1 className="text-xl font-semibold">Escolha a empresa para continuar</h1>
          {companySelector}
          <UserMenu email={user.email ?? ""} roles={[]} />
        </div>
      </main>
    );

  return (
    <MembershipProvider key={current.company.id} value={current}>
      <SidebarProvider>
        <div className="flex min-h-screen w-full">
          <AppSidebar roles={current.roles} />
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-14 items-center justify-between gap-3 border-b border-border px-4">
              <div className="flex items-center gap-3">
                <SidebarTrigger aria-label="Alternar menu" />
                {memberships.data.length > 1 ? (
                  companySelector
                ) : (
                  <span className="hidden text-sm text-muted-foreground md:inline">
                    {current.company.legal_name}
                  </span>
                )}
              </div>
              <UserMenu email={user.email ?? ""} roles={current.roles} />
            </header>
            <main className="flex-1 p-4 md:p-8">
              <Outlet />
            </main>
          </div>
        </div>
      </SidebarProvider>
    </MembershipProvider>
  );
}
