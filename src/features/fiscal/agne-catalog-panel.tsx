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
import { analyzeAgneRows, type AgneImportInput } from "@/domain/agne-catalog";
import { EmptyState, FiscalError, Pages, SearchBox } from "./fiscal-ui";
import { useAgneSnapshots, useAgneProducts, useImportAgneCatalog } from "./use-agne-catalog";

const readLocalReport = createClientOnlyFn(
  async (file: File, companyId: string, onProgress: (done: number, total: number) => void) => {
    const { readAgneReport } = await import("./agne-pdf.client");
    return readAgneReport(file, companyId, onProgress);
  },
);
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const number = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});
export function AgneCatalogPanel({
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
  const [searchField, setSearchField] = useState<"sku" | "barcode" | "description">("description");
  const [preview, setPreview] = useState<AgneImportInput | null>(null);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const snapshots = useAgneSnapshots(companyId);
  const current = snapshots.data?.find((s) => s.id === selection) ?? snapshots.data?.[0];
  const products = useAgneProducts(companyId, current?.id, page, searchField, search);
  const importer = useImportAgneCatalog(companyId, {
    onSuccess: (result) => {
      setMessage(
        result.outcome === "duplicate"
          ? "Relatório já registrado (idêntico)."
          : result.count.toLocaleString("pt-BR") + " produtos registrados.",
      );
      setPreview(null);
      setConfirmed(false);
      setSelection(result.id);
      setPage(0);
      setSearch("");
    },
    onError: () =>
      setError(
        "Importação não concluída. Revise o relatório, as permissões ou tente novamente. A operação é atômica.",
      ),
  });
  const stats = useMemo(() => (preview ? analyzeAgneRows(preview.rows) : null), [preview]);
  async function selectFile(file: File | undefined) {
    setPreview(null);
    setConfirmed(false);
    setError("");
    setMessage("");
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
        <h2 className="font-semibold">Relatórios de produtos AGNE</h2>
        <p className="text-sm text-muted-foreground">
          Catálogo histórico do relatório 5067 (Relação de Produtos, filtro Todos). Não altera o
          cadastro manual nem valida a tributação.
        </p>
        {canImport && (
          <>
            <Label htmlFor="agne-pdf">Arquivo PDF</Label>
            <Input
              id="agne-pdf"
              type="file"
              accept="application/pdf,.pdf"
              disabled={busy || importer.isPending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                void selectFile(file);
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
                  {preview.pageCount} páginas · {stats.products.toLocaleString("pt-BR")} produtos ·{" "}
                  {stats.st.toLocaleString("pt-BR")} marcados ST
                </p>
                <div className="grid grid-cols-2 gap-2 text-muted-foreground sm:grid-cols-4">
                  <span>Sem barras: {stats.missingBarcode}</span>
                  <span>Barras repetidas: {stats.repeatedBarcode}</span>
                  <span>Sem CEST: {stats.missingCest}</span>
                  <span>CEST zerado: {stats.zeroCest}</span>
                  <span>NCM zerado: {stats.zeroNcm}</span>
                  <span>Custo zero: {stats.zeroCost}</span>
                  <span>Custo negativo: {stats.negativeCost}</span>
                  <span>Venda zero: {stats.zeroSale}</span>
                </div>
                <p className="text-muted-foreground">
                  O relatório não tem CNPJ verificável. Confira a empresa e o período antes de
                  confirmar. Apenas os dados extraídos serão armazenados.
                </p>
                <label className="flex gap-2 items-start">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={importer.isPending}
                    onChange={(e) => setConfirmed(e.target.checked)}
                    className="mt-1"
                  />{" "}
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
                    {importer.isPending ? "Registrando…" : "Confirmar importação AGNE"}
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
              <p role="alert" className="text-destructive text-sm">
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
        <EmptyState>Nenhum relatório AGNE registrado.</EmptyState>
      ) : (
        <>
          <div className="grid gap-2">
            <Label htmlFor="agne-snapshot">Relatório registrado (10 mais recentes)</Label>
            <select
              id="agne-snapshot"
              className="h-10 rounded-md border border-input bg-background px-3 text-sm w-full"
              value={current.id}
              onChange={(e) => {
                setSelection(e.target.value);
                setPage(0);
              }}
            >
              {snapshots.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {new Date(s.imported_at).toLocaleString("pt-BR")} ·{" "}
                  {s.row_count.toLocaleString("pt-BR")} produtos · {s.report_company}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Data de importação, não data de vigência fiscal. {current.page_count} páginas.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Campo de busca AGNE"
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={searchField}
              onChange={(e) => {
                setSearchField(e.target.value as typeof searchField);
                setPage(0);
                setSearch("");
              }}
            >
              <option value="description">Descrição</option>
              <option value="sku">Código interno</option>
              <option value="barcode">Código de barras</option>
            </select>
            <SearchBox
              placeholder="Buscar produto AGNE"
              onSearch={(value) => {
                setSearch(value.trim());
                setPage(0);
              }}
            />
          </div>
          {products.isError ? (
            <FiscalError error={products.error} retry={() => void products.refetch()} />
          ) : products.isPending ? (
            <p className="text-sm text-muted-foreground">Carregando produtos…</p>
          ) : (
            <>
              <div className="overflow-auto rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        "Código",
                        "Barras",
                        "Descrição",
                        "NCM",
                        "CEST",
                        "ST",
                        "ICMS",
                        "MVA",
                        "Red. base",
                        "Últ. compra",
                        "Custo real",
                        "Venda",
                        "Pág.",
                      ].map((h) => (
                        <TableHead key={h} className="whitespace-nowrap">
                          {h}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {products.data.rows.map((r) => (
                      <TableRow key={r.sku}>
                        <TableCell className="font-mono">{r.sku}</TableCell>
                        <TableCell>{r.barcode ?? "—"}</TableCell>
                        <TableCell className="min-w-56">{r.description}</TableCell>
                        <TableCell>{r.ncm}</TableCell>
                        <TableCell>{r.cest ?? "—"}</TableCell>
                        <TableCell>{r.st_flag}</TableCell>
                        {[r.icms_rate, r.mva_rate, r.base_reduction].map((v, i) => (
                          <TableCell key={i}>{number.format(v)}%</TableCell>
                        ))}
                        {[r.last_purchase, r.real_cost, r.sale_price].map((v, i) => (
                          <TableCell key={i} className="whitespace-nowrap text-right">
                            {currency.format(v)}
                          </TableCell>
                        ))}
                        <TableCell>{r.source_page}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {products.data.count === 0 && <EmptyState>Nenhum produto encontrado.</EmptyState>}
              <Pages page={page} count={products.data.count} setPage={setPage} />
            </>
          )}
        </>
      )}
    </section>
  );
}
