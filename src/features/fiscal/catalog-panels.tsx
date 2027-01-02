import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { BR_STATES } from "@/domain/company-schema";
import {
  supplierSchema,
  productSchema,
  type SupplierInput,
  type SupplierOutput,
  type ProductInput,
  type ProductOutput,
} from "@/domain/fiscal-schema";
import type { Supplier, Product } from "./fiscal-service";
import { useSuppliers, useProducts, useSaveSupplier, useSaveProduct } from "./use-fiscal";
import { EmptyState, FiscalError, Pages, SearchBox } from "./fiscal-ui";

function SupplierEditor({
  companyId,
  supplier,
  close,
}: {
  readonly companyId: string;
  readonly supplier?: Supplier | undefined;
  readonly close: () => void;
}) {
  const save = useSaveSupplier(companyId);
  const form = useForm<SupplierInput, unknown, SupplierOutput>({
    resolver: zodResolver(supplierSchema),
    defaultValues: {
      cnpj: supplier?.cnpj ?? "",
      legal_name: supplier?.legal_name ?? "",
      trade_name: supplier?.trade_name ?? "",
      state: (supplier?.state ?? "RS") as SupplierInput["state"],
      active: supplier?.active ?? true,
    },
  });
  const errs = form.formState.errors;
  const field = (name: "cnpj" | "legal_name" | "trade_name", label: string, locked = false) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`sup-${name}`}>{label}</Label>
      <Input
        id={`sup-${name}`}
        readOnly={locked}
        aria-invalid={Boolean(errs[name])}
        {...form.register(name)}
      />
      {errs[name] && <p className="text-xs text-destructive">{errs[name]?.message}</p>}
    </div>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{supplier ? "Editar fornecedor" : "Novo fornecedor"}</DialogTitle>
          <DialogDescription>
            Cadastro por empresa; o CNPJ é a identidade do fornecedor.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={form.handleSubmit(async (input) => {
            try {
              await save.mutateAsync({ input, id: supplier?.id });
              close();
            } catch {
              /* keep values */
            }
          })}
        >
          {field("cnpj", "CNPJ", Boolean(supplier))}
          {field("legal_name", "Razão social")}
          {field("trade_name", "Nome fantasia")}
          <div className="grid gap-1.5">
            <Label htmlFor="sup-state">UF</Label>
            <select
              id="sup-state"
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              {...form.register("state")}
            >
              {BR_STATES.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" {...form.register("active")} /> Ativo
          </label>
          <DialogFooter>
            <Button variant="outline" type="button" disabled={save.isPending} onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Salvando…" : "Salvar fornecedor"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
function ProductEditor({
  companyId,
  product,
  close,
}: {
  readonly companyId: string;
  readonly product?: Product | undefined;
  readonly close: () => void;
}) {
  const save = useSaveProduct(companyId);
  const form = useForm<ProductInput, unknown, ProductOutput>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      sku: product?.sku ?? "",
      description: product?.description ?? "",
      unit: product?.unit ?? "UN",
      ncm: product?.ncm ?? "",
      cest: product?.cest ?? "",
      active: product?.active ?? true,
    },
  });
  const errs = form.formState.errors;
  const field = (
    name: "sku" | "description" | "unit" | "ncm" | "cest",
    label: string,
    locked = false,
  ) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`prod-${name}`}>{label}</Label>
      <Input
        id={`prod-${name}`}
        readOnly={locked}
        aria-invalid={Boolean(errs[name])}
        {...form.register(name)}
      />
      {errs[name] && <p className="text-xs text-destructive">{errs[name]?.message}</p>}
    </div>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{product ? "Editar produto" : "Novo produto"}</DialogTitle>
          <DialogDescription>
            NCM e CEST informados não constituem validação fiscal oficial.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={form.handleSubmit(async (input) => {
            try {
              await save.mutateAsync({ input, id: product?.id });
              close();
            } catch {
              /* keep values */
            }
          })}
        >
          {field("sku", "Código interno (SKU)", Boolean(product))}
          {field("description", "Descrição")}
          {field("unit", "Unidade comercial")}
          <div className="grid grid-cols-2 gap-3">
            {field("ncm", "NCM (8 dígitos)")}
            {field("cest", "CEST (7 dígitos)")}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" {...form.register("active")} /> Ativo
          </label>
          <DialogFooter>
            <Button variant="outline" type="button" disabled={save.isPending} onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Salvando…" : "Salvar produto"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SuppliersPanel({
  companyId,
  canEdit,
}: {
  readonly companyId: string;
  readonly canEdit: boolean;
}) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<Supplier | "new" | null>(null);
  const list = useSuppliers(companyId, page, search);
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBox
          placeholder="Razão social ou CNPJ sem máscara"
          onSearch={(value) => {
            setSearch(value);
            setPage(0);
          }}
        />
        {canEdit && (
          <Button onClick={() => setEdit("new")}>
            <Plus className="size-4" /> Novo fornecedor
          </Button>
        )}
      </div>
      {list.isPending ? (
        <EmptyState>Carregando fornecedores…</EmptyState>
      ) : list.error ? (
        <FiscalError error={list.error} retry={() => void list.refetch()} />
      ) : (
        <>
          {list.data?.rows.length ? (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fornecedor</TableHead>
                    <TableHead>CNPJ</TableHead>
                    <TableHead>UF</TableHead>
                    <TableHead>Situação</TableHead>
                    {canEdit && <TableHead>Ação</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data.rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="font-medium">{row.legal_name}</div>
                        {row.trade_name && (
                          <div className="text-xs text-muted-foreground">{row.trade_name}</div>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{row.cnpj}</TableCell>
                      <TableCell>{row.state}</TableCell>
                      <TableCell>
                        <Badge variant={row.active ? "secondary" : "outline"}>
                          {row.active ? "Ativo" : "Inativo"}
                        </Badge>
                      </TableCell>
                      {canEdit && (
                        <TableCell>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEdit(row)}
                            aria-label={`Editar ${row.legal_name}`}
                          >
                            <Pencil className="size-4" />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState>Nenhum fornecedor encontrado.</EmptyState>
          )}
          <Pages page={page} count={list.data?.count ?? 0} setPage={setPage} />
        </>
      )}
      {edit && (
        <SupplierEditor
          companyId={companyId}
          supplier={edit === "new" ? undefined : edit}
          close={() => setEdit(null)}
        />
      )}
    </section>
  );
}

export function ProductsPanel({
  companyId,
  canEdit,
}: {
  readonly companyId: string;
  readonly canEdit: boolean;
}) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const list = useProducts(companyId, page, search);
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBox
          placeholder="Buscar por descrição"
          onSearch={(value) => {
            setSearch(value);
            setPage(0);
          }}
        />
        {canEdit && (
          <Button onClick={() => setEdit("new")}>
            <Plus className="size-4" /> Novo produto
          </Button>
        )}
      </div>
      {list.isPending ? (
        <EmptyState>Carregando produtos…</EmptyState>
      ) : list.error ? (
        <FiscalError error={list.error} retry={() => void list.refetch()} />
      ) : (
        <>
          {list.data?.rows.length ? (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produto</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Un.</TableHead>
                    <TableHead>NCM</TableHead>
                    <TableHead>CEST</TableHead>
                    <TableHead>Situação</TableHead>
                    {canEdit && <TableHead>Ação</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data.rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">{row.description}</TableCell>
                      <TableCell>{row.sku}</TableCell>
                      <TableCell>{row.unit}</TableCell>
                      <TableCell>{row.ncm ?? <Badge variant="outline">Pendente</Badge>}</TableCell>
                      <TableCell>{row.cest ?? "—"}</TableCell>
                      <TableCell>
                        <Badge variant={row.active ? "secondary" : "outline"}>
                          {row.active ? "Ativo" : "Inativo"}
                        </Badge>
                      </TableCell>
                      {canEdit && (
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEdit(row)}
                            aria-label={`Editar ${row.description}`}
                          >
                            <Pencil className="size-4" />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState>Nenhum produto encontrado.</EmptyState>
          )}
          <Pages page={page} count={list.data?.count ?? 0} setPage={setPage} />
        </>
      )}
      {edit && (
        <ProductEditor
          companyId={companyId}
          product={edit === "new" ? undefined : edit}
          close={() => setEdit(null)}
        />
      )}
    </section>
  );
}
