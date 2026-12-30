import { createClientOnlyFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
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
import { analyzeAgneStock, type AgneStockImport } from "@/domain/agne-stock";
import { EmptyState, FiscalError, Pages, SearchBox } from "./fiscal-ui";
import {
  useStockSnapshots,
  useStockRows,
  useStockCoverage,
  useImportStock,
} from "./use-agne-stock";
import { useAgneSnapshots, useAgneClassifications } from "./use-agne-catalog";
import type { StockFilter } from "./agne-stock-service";

const readLocalReport = createClientOnlyFn(
  async (file: File, companyId: string, progress: (done: number, total: number) => void) => {
    const { readAgneStockReport } = await import("./agne-pdf.client");
    return readAgneStockReport(file, companyId, progress);
  },
);
const money = (value: string | number) =>
  Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const count = (value: number) => value.toLocaleString("pt-BR");
const decimal = (value: number) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const timestamp = (value: string) =>
  value.slice(0, 10).split("-").reverse().join("/") + " " + value.slice(11, 19);
function Totals({
  cost,
  retail,
  wholesale,
  rowsCost,
  rowsRetail,
  rowsWholesale,
  reportedQuantity,
  rowsQuantity,
  positive,
  negative,
  zero,
  zeroCost,
  joined,
}: {
  cost: string | number;
  retail: string | number;
  wholesale: string | number;
  rowsCost: string | number;
  rowsRetail: string | number;
  rowsWholesale: string | number;
  reportedQuantity: string | number;
  rowsQuantity: string | number;
  positive: number;
  negative: number;
  zero: number;
  zeroCost: number;
  joined: number;
}) {
  const cards = [
    ["Custo declarado", money(cost)],
    ["Varejo declarado", money(retail)],
    ["Atacado declarado", money(wholesale)],
    ["Saldo positivo", count(positive)],
    ["Saldo zerado", count(zero)],
    ["Saldo negativo", count(negative)],
    ["Positivo sem custo", count(zeroCost)],
    ["Referência unida à descrição", count(joined)],
  ];
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-lg border bg-card p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="font-semibold tabular-nums text-sm sm:text-base">{value}</p>
          </div>
        ))}
      </div>
      <div className="text-xs text-muted-foreground space-y-1">
        <p>
          Soma das linhas impressas: custo {money(rowsCost)} · varejo {money(rowsRetail)} · atacado{" "}
          {money(rowsWholesale)}.
        </p>
        {(Number(cost) !== Number(rowsCost) ||
          Number(retail) !== Number(rowsRetail) ||
          Number(wholesale) !== Number(rowsWholesale) ||
          Number(reportedQuantity) !== Number(rowsQuantity)) && (
          <p className="text-warning">
            Totais declarados e somas das linhas diferem. Os valores do AGNE são preservados sem
            ajuste automático.
          </p>
        )}
        <p>
          Os preços não representam receita realizada, margem ou valor fiscal apurado. Unidades de
          medida diferentes não são somadas como indicador de volume.
        </p>
      </div>
    </div>
  );
}
export function AgneStockPanel({
  companyId,
  companyName,
  canImport,
}: {
  companyId: string;
  companyName: string;
  canImport: boolean;
}) {
  const [selection, setSelection] = useState(""),
    [page, setPage] = useState(0),
    [field, setField] = useState<"sku" | "description">("description"),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState<StockFilter>("all");
  const [preview, setPreview] = useState<AgneStockImport | null>(null),
    [progress, setProgress] = useState(""),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const snapshots = useStockSnapshots(companyId);
  const current = snapshots.data?.find((s) => s.id === selection) ?? snapshots.data?.[0];
  const rows = useStockRows(companyId, current?.id, page, field, search, filter);
  const catalogs = useAgneSnapshots(companyId);
  const [catalogSelection, setCatalogSelection] = useState("");
  const catalog = catalogs.data?.find((s) => s.id === catalogSelection) ?? catalogs.data?.[0];
  const coverage = useStockCoverage(companyId, current?.id, catalog?.id);
  const classifications = useAgneClassifications(
    companyId,
    catalog?.id,
    rows.data?.rows.map((r) => r.sku) ?? [],
  );
  const classified = new Map(classifications.data?.map((r) => [r.sku, r]));
  const stats = useMemo(() => (preview ? analyzeAgneStock(preview.rows) : null), [preview]);
  const importer = useImportStock(companyId, {
    onSuccess: (r) => {
      setPreview(null);
      setConfirmed(false);
      setSelection(r.id);
      setPage(0);
      setMessage(
        r.outcome === "duplicate"
          ? "Relatório de estoque já registrado (idêntico)."
          : count(r.count) + " produtos de estoque registrados.",
      );
    },
    onError: () =>
      setError(
        "Importação não concluída. Confira relatório e permissões. Nenhum lote parcial é gravado.",
      ),
  });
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
      setError(e instanceof Error ? e.message : "Falha na leitura do relatório.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }
  return (
    <section className="grid gap-4 min-w-0">
      <div className="rounded-xl border bg-card p-4 grid gap-3">
        <h2 className="font-semibold">Histórico de estoque AGNE</h2>
        <p className="text-sm text-muted-foreground">
          Relatório 5055 · Estoque Produto. Cada importação preserva saldos, preços e custos por
          loja na data do relatório, sem alterar o cadastro manual ou as NF-e.
        </p>
        {canImport && (
          <>
            <Label htmlFor="agne-stock-pdf">PDF de estoque</Label>
            <Input
              id="agne-stock-pdf"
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
              <div className="rounded-lg border p-3 grid gap-3 text-sm">
                <div className="font-medium">
                  {preview.reportCompany} · Loja {preview.summary.store_code} —{" "}
                  {preview.summary.store_name}
                </div>
                <p>
                  {timestamp(preview.pageDates[0]!)} até {timestamp(preview.pageDates.at(-1)!)} ·{" "}
                  {preview.pageCount} páginas · {count(preview.rows.length)} produtos
                </p>
                <Totals
                  cost={preview.summary.reported_cost}
                  retail={preview.summary.reported_retail}
                  wholesale={preview.summary.reported_wholesale}
                  rowsCost={stats.cost}
                  rowsRetail={stats.retail}
                  rowsWholesale={stats.wholesale}
                  reportedQuantity={preview.summary.reported_quantity}
                  rowsQuantity={stats.quantity}
                  positive={stats.positive}
                  negative={stats.negative}
                  zero={stats.zero}
                  zeroCost={stats.zeroCost}
                  joined={stats.joined}
                />
                <p className="text-muted-foreground">
                  A identificação impressa não comprova o CNPJ nem a completude do estoque original.
                  Referências inseparáveis são mantidas na descrição.
                </p>
                <label className="flex gap-2 items-start">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    className="mt-1"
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
                    {importer.isPending ? "Registrando…" : "Confirmar importação de estoque"}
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
      {snapshots.isError ? (
        <FiscalError error={snapshots.error} retry={() => void snapshots.refetch()} />
      ) : snapshots.isPending ? (
        <p className="text-sm text-muted-foreground">Carregando estoque…</p>
      ) : !current ? (
        <EmptyState>Nenhum relatório de estoque registrado.</EmptyState>
      ) : (
        <>
          <div className="grid gap-2">
            <Label htmlFor="stock-snapshot">Relatório registrado (10 mais recentes)</Label>
            <select
              id="stock-snapshot"
              className="h-10 rounded-md border bg-background px-3 text-sm w-full"
              value={current.id}
              onChange={(e) => {
                setSelection(e.target.value);
                setPage(0);
              }}
            >
              {snapshots.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {timestamp(s.page_dates[0]!)} · Loja {s.store_code} · {count(s.row_count)}{" "}
                  produtos
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              {current.store_name} · Período impresso: {timestamp(current.page_dates[0]!)} a{" "}
              {timestamp(current.page_dates.at(-1)!)} (sem fuso informado) · Importado em{" "}
              {new Date(current.imported_at).toLocaleString("pt-BR")}
            </p>
          </div>
          <Totals
            cost={current.reported_cost}
            wholesale={current.reported_wholesale}
            retail={current.reported_retail}
            rowsCost={current.rows_cost}
            rowsWholesale={current.rows_wholesale}
            rowsRetail={current.rows_retail}
            reportedQuantity={current.reported_quantity}
            rowsQuantity={current.rows_quantity}
            positive={current.positive_count}
            negative={current.negative_count}
            zero={current.zero_count}
            zeroCost={current.positive_zero_cost_count}
            joined={current.joined_reference_count}
          />
          <div className="rounded-lg border bg-card p-3 grid gap-2 text-sm">
            <h3 className="font-medium">Correspondência com catálogo AGNE</h3>
            {catalogs.isError ? (
              <FiscalError error={catalogs.error} retry={() => void catalogs.refetch()} />
            ) : catalogs.isPending ? (
              <p>Carregando catálogo…</p>
            ) : !catalog ? (
              <p className="text-muted-foreground">
                Importe o relatório 5067 para comparar os códigos internos.
              </p>
            ) : (
              <>
                <Label htmlFor="stock-catalog">Catálogo para comparação</Label>
                <select
                  id="stock-catalog"
                  className="h-9 rounded-md border bg-background px-3 text-sm"
                  value={catalog.id}
                  onChange={(e) => setCatalogSelection(e.target.value)}
                >
                  {catalogs.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {new Date(s.imported_at).toLocaleString("pt-BR")} · {count(s.row_count)}{" "}
                      produtos · {s.report_company}
                    </option>
                  ))}
                </select>
                {coverage.isError ? (
                  <FiscalError error={coverage.error} retry={() => void coverage.refetch()} />
                ) : coverage.isPending ? (
                  <p>Comparando códigos…</p>
                ) : (
                  <p>
                    {count(coverage.data.matched)} de {count(coverage.data.stock)} códigos
                    encontrados · {count(coverage.data.unmatched)} sem correspondência.
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Comparação por SKU, não validação da classificação fiscal. O catálogo selecionado
                  pode ter sido emitido em outra data.
                </p>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filtro de saldo"
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as StockFilter);
                setPage(0);
              }}
            >
              <option value="all">Todos os saldos</option>
              <option value="positive">Positivos</option>
              <option value="negative">Negativos</option>
              <option value="zero">Zerados</option>
              <option value="zero-cost">Positivo sem custo</option>
            </select>
            <select
              aria-label="Campo de busca de estoque"
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={field}
              onChange={(e) => {
                setField(e.target.value as typeof field);
                setSearch("");
                setPage(0);
              }}
            >
              <option value="description">Descrição</option>
              <option value="sku">Código interno</option>
            </select>
            <SearchBox
              placeholder="Buscar estoque AGNE"
              onSearch={(v) => {
                setSearch(v.trim());
                setPage(0);
              }}
            />
          </div>
          {rows.isError ? (
            <FiscalError error={rows.error} retry={() => void rows.refetch()} />
          ) : rows.isPending ? (
            <p className="text-sm text-muted-foreground">Carregando produtos…</p>
          ) : (
            <>
              {classifications.isError && (
                <FiscalError
                  error={classifications.error}
                  retry={() => void classifications.refetch()}
                />
              )}
              <div className="overflow-auto rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        "Código",
                        "Descrição / referência",
                        "Código de barras",
                        "Saldo / UND",
                        "Custo",
                        "Total custo",
                        "Atacado",
                        "Total atacado",
                        "Varejo",
                        "Total varejo",
                        "NCM / CEST (catálogo)",
                        "Flag / pág.",
                      ].map((h) => (
                        <TableHead key={h} className="whitespace-nowrap">
                          {h}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.data.rows.map((r) => (
                      <TableRow key={r.sku}>
                        <TableCell className="font-mono">{r.sku}</TableCell>
                        <TableCell className="min-w-48">
                          {r.description}
                          {r.reference && (
                            <div className="text-xs text-muted-foreground">{r.reference}</div>
                          )}
                          {r.reference_joined && (
                            <div className="text-xs text-warning">Referência unida</div>
                          )}
                        </TableCell>
                        <TableCell>{r.barcode ?? "—"}</TableCell>
                        <TableCell
                          className={
                            r.quantity < 0
                              ? "text-destructive whitespace-nowrap"
                              : "whitespace-nowrap"
                          }
                        >
                          {decimal(r.quantity)} {r.unit}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{money(r.unit_cost)}</TableCell>
                        <TableCell className="whitespace-nowrap">{money(r.total_cost)}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {money(r.wholesale_price)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {money(r.total_wholesale)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{money(r.retail_price)}</TableCell>
                        <TableCell className="whitespace-nowrap">{money(r.total_retail)}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {catalog ? (
                            classifications.isPending ? (
                              "Consultando…"
                            ) : classifications.isError ? (
                              "Indisponível"
                            ) : classified.has(r.sku) ? (
                              <>
                                {classified.get(r.sku)?.ncm} / {classified.get(r.sku)?.cest ?? "—"}
                              </>
                            ) : (
                              "Sem correspondência"
                            )
                          ) : (
                            "Sem catálogo"
                          )}
                        </TableCell>
                        <TableCell>
                          {r.flag} / {r.source_page}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {rows.data.count ? (
                <Pages page={page} count={rows.data.count} setPage={setPage} />
              ) : (
                <EmptyState>Nenhum produto encontrado.</EmptyState>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
