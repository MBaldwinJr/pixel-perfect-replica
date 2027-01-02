import { createClientOnlyFn } from "@tanstack/react-start";
import { useState, useMemo } from "react";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { analyzeAgneSuppliers, type AgneSupplierImportInput } from "@/domain/agne-suppliers";
import { formatCnpj } from "@/domain/cnpj";
import { EmptyState, FiscalError, Pages, SearchBox } from "./fiscal-ui";
import {
  useAgneSupplierSnapshots,
  useAgneSupplierRows,
  useImportAgneSuppliers,
} from "./use-agne-suppliers";

const readLocalReport = createClientOnlyFn(
  async (file: File, companyId: string, progress: (done: number, total: number) => void) => {
    const { readAgneSupplierReport } = await import("./agne-pdf.client");
    return readAgneSupplierReport(file, companyId, progress);
  },
);
function reportDate(value: string) {
  return value.slice(0, 10).split("-").reverse().join("/") + " " + value.slice(11, 19);
}
export function AgneSuppliersPanel({
  companyId,
  companyName,
  canImport,
}: {
  companyId: string;
  companyName: string;
  canImport: boolean;
}) {
  const [selection, setSelection] = useState("");
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [field, setField] = useState<"name" | "code" | "cnpj">("name");
  const [preview, setPreview] = useState<AgneSupplierImportInput | null>(null);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const snapshots = useAgneSupplierSnapshots(companyId);
  const current = snapshots.data?.find((s) => s.id === selection) ?? snapshots.data?.[0];
  const suppliers = useAgneSupplierRows(companyId, current?.id, page, field, search);
  const importer = useImportAgneSuppliers(companyId, {
    onSuccess: (r) => {
      setPreview(null);
      setConfirmed(false);
      setSelection(r.id);
      setPage(0);
      setSearch("");
      setMessage(
        r.outcome === "duplicate"
          ? "Relatório de fornecedores já registrado (idêntico)."
          : r.count.toLocaleString("pt-BR") + " fornecedores registrados.",
      );
    },
    onError: () =>
      setError(
        "Importação não concluída. Revise o relatório ou as permissões. Nenhum lote parcial é gravado.",
      ),
  });
  const stats = useMemo(() => (preview ? analyzeAgneSuppliers(preview.rows) : null), [preview]);
  async function selectFile(file: File | undefined) {
    setPreview(null);
    setConfirmed(false);
    setMessage("");
    setError("");
    setProgress("");
    if (!file) return;
    setBusy(true);
    try {
      setPreview(
        await readLocalReport(file, companyId, (done, total) =>
          setProgress(`Lendo páginas: ${done}/${total}`),
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao ler relatório.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }
  return (
    <section className="grid gap-4 min-w-0">
      <div className="rounded-xl border bg-card p-4 grid gap-3">
        <h2 className="font-semibold">Relatórios de fornecedores AGNE</h2>
        <p className="text-sm text-muted-foreground">
          Relatório 0004 (Fornecedores Cadastrados). Preserva cada código interno, inclusive CNPJs
          repetidos e fornecedores inativos. CPFs não são armazenados.
        </p>
        {canImport && (
          <>
            <Label htmlFor="agne-supplier-pdf">PDF de fornecedores</Label>
            <Input
              id="agne-supplier-pdf"
              type="file"
              accept="application/pdf,.pdf"
              disabled={busy || importer.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void selectFile(f);
              }}
            />
            {busy && (
              <p role="status" className="text-sm">
                {progress || "Iniciando leitura…"}
              </p>
            )}
            {preview && stats && (
              <div className="grid gap-3 rounded-lg border p-3 text-sm">
                <div className="font-medium">Empresa no relatório: {preview.reportCompany}</div>
                <p>
                  Data impressa: {reportDate(preview.reportDate)} · {preview.pageCount} páginas
                  físicas · {stats.suppliers.toLocaleString("pt-BR")} fornecedores
                </p>
                <div className="grid grid-cols-2 gap-2 text-muted-foreground sm:grid-cols-4">
                  <span>Ativos: {stats.active}</span>
                  <span>Inativos: {stats.inactive}</span>
                  <span>CNPJs válidos distintos: {stats.validDistinctCnpj}</span>
                  <span>CNPJ inválido: {stats.invalidCnpj}</span>
                  <span>CNPJ repetido: {stats.repeatedCnpj}</span>
                  <span>Sem documento: {stats.missingDocument}</span>
                  <span>Sem tipo: {stats.missingType}</span>
                  <span>CPF protegido: {stats.cpf}</span>
                </div>
                {preview.rows.some((r) => r.source_page !== r.printed_page) && (
                  <p className="text-muted-foreground">
                    A numeração impressa difere das páginas físicas do PDF. Ambas são preservadas; a
                    leitura não comprova completude do relatório original.
                  </p>
                )}
                <p className="text-muted-foreground">
                  Confirme a empresa. O cadastro manual e as NF-e não serão alterados. UF e regime
                  não constam neste relatório.
                </p>
                <label className="flex gap-2 items-start">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={confirmed}
                    disabled={importer.isPending}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Confirmo que este relatório pertence à empresa {companyName}.
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={!confirmed || importer.isPending}
                    onClick={() => {
                      setError("");
                      importer.mutate(preview);
                    }}
                  >
                    <FileUp className="size-4" />
                    {importer.isPending ? "Registrando…" : "Confirmar importação de fornecedores"}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={importer.isPending}
                    onClick={() => {
                      setPreview(null);
                      setConfirmed(false);
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {message && (
              <p role="status" className="text-sm">
                {message}
              </p>
            )}
          </>
        )}
      </div>
      {snapshots.isPending ? (
        <p className="text-sm text-muted-foreground">Carregando relatórios…</p>
      ) : snapshots.isError ? (
        <FiscalError error={snapshots.error} retry={() => void snapshots.refetch()} />
      ) : !current ? (
        <EmptyState>Nenhum relatório de fornecedores AGNE registrado.</EmptyState>
      ) : (
        <>
          <div className="grid gap-2">
            <Label htmlFor="agne-supplier-snapshot">Relatório registrado (10 mais recentes)</Label>
            <select
              id="agne-supplier-snapshot"
              className="h-10 rounded-md border border-input bg-background px-3 text-sm w-full"
              value={current.id}
              onChange={(e) => {
                setSelection(e.target.value);
                setPage(0);
              }}
            >
              {snapshots.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {reportDate(s.report_date)} · {s.row_count.toLocaleString("pt-BR")} fornecedores ·{" "}
                  {s.report_company}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Data declarada no relatório, sem fuso informado; importado em{" "}
              {new Date(current.imported_at).toLocaleString("pt-BR")}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Campo de busca de fornecedores AGNE"
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={field}
              onChange={(e) => {
                setField(e.target.value as typeof field);
                setPage(0);
                setSearch("");
              }}
            >
              <option value="name">Nome</option>
              <option value="code">Código interno</option>
              <option value="cnpj">CNPJ</option>
            </select>
            <SearchBox
              placeholder="Buscar fornecedor AGNE"
              onSearch={(v) => {
                setSearch(v.trim());
                setPage(0);
              }}
            />
          </div>
          {suppliers.isError ? (
            <FiscalError error={suppliers.error} retry={() => void suppliers.refetch()} />
          ) : suppliers.isPending ? (
            <p className="text-sm text-muted-foreground">Carregando fornecedores…</p>
          ) : (
            <>
              <div className="overflow-auto rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        "Código",
                        "Nome",
                        "Pessoa",
                        "Documento",
                        "Status",
                        "Página PDF / impressa",
                      ].map((h) => (
                        <TableHead key={h} className="whitespace-nowrap">
                          {h}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {suppliers.data.rows.map((r) => (
                      <TableRow key={r.code}>
                        <TableCell className="font-mono">{r.code}</TableCell>
                        <TableCell className="min-w-48">{r.name}</TableCell>
                        <TableCell>
                          {r.person_type === "legal"
                            ? "Jurídica"
                            : r.person_type === "natural"
                              ? "Física"
                              : "Não informado"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {r.cnpj
                            ? formatCnpj(r.cnpj)
                            : r.document_kind === "cpf"
                              ? "CPF protegido"
                              : "Não informado"}
                          {r.cnpj_valid === false && (
                            <div className="text-xs text-destructive">CNPJ inválido</div>
                          )}
                        </TableCell>
                        <TableCell>{r.status === "active" ? "Ativo" : "Inativo"}</TableCell>
                        <TableCell>
                          {r.source_page} / {r.printed_page}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {!suppliers.data.count && <EmptyState>Nenhum fornecedor encontrado.</EmptyState>}
              <Pages page={page} count={suppliers.data.count} setPage={setPage} />
            </>
          )}
        </>
      )}
    </section>
  );
}
