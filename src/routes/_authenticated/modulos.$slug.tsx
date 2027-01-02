import { createFileRoute, notFound } from "@tanstack/react-router";
import { Construction, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { canAccessModule, findModule } from "@/domain/modules";
import { useCurrentMembership } from "@/features/company/membership-context";
import { SuppliersPanel, ProductsPanel } from "@/features/fiscal/catalog-panels";
import { DocumentsPanel } from "@/features/fiscal/documents-panel";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AgneSuppliersPanel } from "@/features/fiscal/agne-suppliers-panel";
import { AgnePositionPanel } from "@/features/fiscal/agne-position-panel";
import { AgneMovementPanel } from "@/features/fiscal/agne-movement-panel";
import { AgneSalesPanel } from "@/features/fiscal/agne-sales-panel";
import { AgneStockPanel } from "@/features/fiscal/agne-stock-panel";
import { AgneCatalogPanel } from "@/features/fiscal/agne-catalog-panel";
import { PurchaseSimulatorPanel } from "@/features/fiscal/purchase-simulator-panel";
import { RtcSupplierPanel } from "@/features/fiscal/rtc-supplier-panel";
import { TaxEvidencePanel } from "@/features/fiscal/tax-evidence-panel";

export const Route = createFileRoute("/_authenticated/modulos/$slug")({
  loader: ({ params }) => {
    const module = findModule(params.slug);
    if (!module || ["dashboard", "configuracoes"].includes(module.slug)) throw notFound();
    return { module };
  },
  head: ({ loaderData }) => {
    const title = `${loaderData?.module.title ?? "Módulo"} — Peixoto Tax Intelligence`;
    const description = loaderData?.module.description ?? "Módulo planejado.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  component: PlannedModulePage,
});

function PlannedModulePage() {
  const { module } = Route.useLoaderData();
  const { company, roles, companyWideRoles } = useCurrentMembership();
  const isActive = module.status === "ativo";
  const allowed = canAccessModule(module, isActive ? companyWideRoles : roles);
  const canEdit = companyWideRoles.some((role) => ["admin", "fiscal", "compras"].includes(role));
  const canImport = companyWideRoles.some((role) => ["admin", "fiscal"].includes(role));
  const canReadAgne = companyWideRoles.some((role) =>
    ["admin", "diretoria", "fiscal", "compras", "auditor"].includes(role),
  );
  if (isActive && allowed) {
    return (
      <div className="mx-auto grid max-w-7xl gap-6">
        <header>
          <h1 className="font-display text-2xl font-semibold tracking-tight">{module.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{module.description}</p>
        </header>
        {module.slug === "fornecedores" &&
          (canReadAgne ? (
            <Tabs key={company.id + "-suppliers"} defaultValue="manual">
              <TabsList>
                <TabsTrigger value="manual">Cadastro manual</TabsTrigger>
                <TabsTrigger value="agne">Fornecedores AGNE</TabsTrigger>
              </TabsList>
              <TabsContent value="manual">
                <SuppliersPanel companyId={company.id} canEdit={canEdit} />
              </TabsContent>
              <TabsContent value="agne">
                <AgneSuppliersPanel
                  companyId={company.id}
                  companyName={company.legal_name}
                  canImport={canImport}
                />
              </TabsContent>
            </Tabs>
          ) : (
            <SuppliersPanel key={company.id} companyId={company.id} canEdit={canEdit} />
          ))}
        {module.slug === "produtos" &&
          (canReadAgne ? (
            <Tabs key={company.id + "-products"} defaultValue="manual">
              <TabsList className="h-auto flex-wrap justify-start">
                <TabsTrigger value="manual">Cadastro manual</TabsTrigger>
                <TabsTrigger value="agne">Catálogo AGNE</TabsTrigger>
                <TabsTrigger value="stock">Estoque AGNE</TabsTrigger>
                <TabsTrigger value="sales">Vendas AGNE</TabsTrigger>
                <TabsTrigger value="movement">Movimentação AGNE</TabsTrigger>
                <TabsTrigger value="position">Posição histórica</TabsTrigger>
              </TabsList>
              <TabsContent value="manual">
                <ProductsPanel companyId={company.id} canEdit={canEdit} />
              </TabsContent>
              <TabsContent value="agne">
                <AgneCatalogPanel
                  companyId={company.id}
                  companyName={company.legal_name}
                  canImport={canImport}
                />
              </TabsContent>
              <TabsContent value="stock">
                <AgneStockPanel
                  companyId={company.id}
                  companyName={company.legal_name}
                  canImport={canImport}
                />
              </TabsContent>
              <TabsContent value="position">
                <AgnePositionPanel
                  companyId={company.id}
                  companyName={company.legal_name}
                  companyCnpj={company.cnpj}
                  canReadInvoices={companyWideRoles.some((role) =>
                    ["admin", "diretoria", "fiscal", "auditor"].includes(role),
                  )}
                  canImport={canImport}
                />
              </TabsContent>
              <TabsContent value="movement">
                <AgneMovementPanel
                  companyId={company.id}
                  companyName={company.legal_name}
                  canImport={canImport}
                />
              </TabsContent>
              <TabsContent value="sales">
                <AgneSalesPanel
                  companyId={company.id}
                  companyName={company.legal_name}
                  canImport={canImport}
                />
              </TabsContent>
            </Tabs>
          ) : (
            <ProductsPanel key={company.id} companyId={company.id} canEdit={canEdit} />
          ))}
        {module.slug === "simulador-compras" && <PurchaseSimulatorPanel key={company.id} />}
        {module.slug === "documentos-fiscais" && (
          <DocumentsPanel key={company.id} companyId={company.id} canImport={canImport} />
        )}
        {module.slug === "inteligencia-tributaria" && (
          <Tabs key={company.id + "-rtc"} defaultValue="monthly">
            <TabsList className="h-auto flex-wrap justify-start">
              <TabsTrigger value="monthly">Conferência mensal</TabsTrigger>
              <TabsTrigger value="suppliers">Fornecedores e IBS/CBS</TabsTrigger>
            </TabsList>
            <TabsContent value="monthly">
              <TaxEvidencePanel companyId={company.id} />
            </TabsContent>
            <TabsContent value="suppliers">
              <RtcSupplierPanel companyId={company.id} />
            </TabsContent>
          </Tabs>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight">{module.title}</h1>
        {!isActive && <Badge variant="warning">Em desenvolvimento</Badge>}
      </header>
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
        {allowed ? (
          <Construction className="size-8 text-warning" aria-hidden />
        ) : (
          <Lock className="size-8 text-muted-foreground" aria-hidden />
        )}
        <p className="font-medium">
          {allowed
            ? "Módulo planejado para as próximas fases"
            : "Seu perfil não acessa este módulo"}
        </p>
        <p className="max-w-md text-sm text-muted-foreground">{module.description}</p>
      </div>
    </div>
  );
}
