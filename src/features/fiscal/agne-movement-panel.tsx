import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { movementStats, type MovementImport } from "@/domain/agne-movement";
import { createClientOnlyFn } from "@tanstack/react-start";
const readLocal = createClientOnlyFn(
  async (file: File, companyId: string, progress: (done: number, total: number) => void) => {
    const { readAgneMovementReport } = await import("./agne-pdf.client");
    return readAgneMovementReport(file, companyId, progress);
  },
);
import {
  useImportMovement,
  useMovementRows,
  useMovementSnapshots,
  useMovementSalesReview,
} from "./use-agne-movement";
import { useSalesSnapshots } from "./use-agne-sales";
import { FiscalError, EmptyState, Pages, SearchBox } from "./fiscal-ui";
const number = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const qty = (n: number | null) => (n === null ? "—" : number(n));
const date = (s: string) => s.split("-").reverse().join("/");
const cls = "rounded-md border bg-background p-2 text-sm";
function Metrics({ stats, rows }: { stats: ReturnType<typeof movementStats>; rows: number }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
      {[
        ["Produtos", rows],
        ["Movimentos", stats.movements],
        ["Estoque médio calculável", stats.valid],
        ["Sem média confiável", rows - stats.valid],
        ["Saldo final divergente", stats.divergent],
        ["Quebra de sequência", stats.breaks],
        ["Estoque negativo em algum dia", stats.negative],
        ["Estoque zero em algum dia", stats.zero],
      ].map(([name, value]) => (
        <div key={name} className="rounded-lg border p-3">
          <p className="text-muted-foreground">{name}</p>
          <p className="text-lg font-semibold">{number(Number(value))}</p>
        </div>
      ))}
    </div>
  );
}
export function AgneMovementPanel({
  companyId,
  companyName,
  canImport,
}: {
  companyId: string;
  companyName: string;
  canImport: boolean;
}) {
  const [preview, setPreview] = useState<MovementImport | null>(null),
    [progress, setProgress] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [selected, setSelected] = useState(""),
    [page, setPage] = useState(0),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [salesId, setSalesId] = useState(""),
    [scope, setScope] = useState(false);
  const snapshots = useMovementSnapshots(companyId),
    sales = useSalesSnapshots(companyId);
  const current = snapshots.data?.find((s) => s.id === selected) ?? snapshots.data?.[0];
  const compatible =
    sales.data?.filter(
      (s) => s.period_start === current?.period_start && s.period_end === current?.period_end,
    ) ?? [];
  const chosen = compatible.find((s) => s.id === salesId);
  const rows = useMovementRows(
    companyId,
    current?.id,
    page,
    search,
    filter,
    scope ? chosen?.id : undefined,
  );
  const review = useMovementSalesReview(companyId, current?.id, scope ? chosen?.id : undefined);
  const stats = useMemo(() => (preview ? movementStats(preview.rows) : null), [preview]);
  const importer = useImportMovement(
    companyId,
    (id, n, dup) => {
      setPreview(null);
      setConfirmed(false);
      setSelected(id);
      setPage(0);
      setMessage(dup ? "Relatório já registrado." : number(n) + " produtos registrados.");
    },
    () => setError("Importação não concluída. Nenhum lote parcial é gravado."),
  );
  async function selectFile(f: File | undefined) {
    if (!f) return;
    setPreview(null);
    setConfirmed(false);
    setError("");
    setMessage("");
    setProgress("Abrindo PDF…");
    try {
      setPreview(
        await readLocal(f, companyId, (d, t) =>
          setProgress("Validando páginas " + number(d) + " / " + number(t)),
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na leitura.");
    } finally {
      setProgress("");
    }
  }
  const duration = current
    ? (Date.parse(current.period_end) - Date.parse(current.period_start)) / 86400000 + 1
    : 1;
  return (
    <section className="grid gap-4 min-w-0">
      <div className="rounded-xl border bg-card p-4 grid gap-3">
        <h2 className="font-semibold">Movimentação de estoque AGNE 5068</h2>
        <p className="text-sm text-muted-foreground">
          Importa um resumo por produto do PDF original (até 150 MiB e 8.000 páginas). O arquivo e
          os códigos de clientes/documentos não são enviados ao servidor. O valor monetário misto
          das operações não representa estoque histórico a custo.
        </p>
        {canImport && (
          <>
            <Label htmlFor="movement-file">PDF Relação Movimento por Produto</Label>
            <Input
              id="movement-file"
              type="file"
              accept=".pdf,application/pdf"
              disabled={!!progress || importer.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void selectFile(f);
              }}
            />
            {progress && <p role="status">{progress} — mantenha esta aba aberta.</p>}
            {preview && stats && (
              <div className="grid gap-3 border rounded-lg p-3">
                <p>
                  {date(preview.periodStart)} a {date(preview.periodEnd)} ·{" "}
                  {number(preview.pageCount)} páginas
                </p>
                <Metrics stats={stats} rows={preview.rows.length} />
                <p className="text-sm text-muted-foreground">
                  O PDF não identifica empresa, loja ou unidade de medida. Confirme o escopo antes
                  de registrar. A média usa saldos de fim de dia e é omitida quando a sequência,
                  saldo inicial ou fechamento não permite reconstrução. {number(stats.unknown)}{" "}
                  movimentações têm operação não documentada; a direção só é inferida pelo saldo
                  quando observável.
                </p>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={importer.isPending}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Confirmo que este relatório é da empresa {companyName}.
                </label>
                <div className="flex gap-2">
                  <Button
                    disabled={!confirmed || importer.isPending}
                    onClick={() => {
                      setError("");
                      importer.mutate(preview);
                    }}
                  >
                    {importer.isPending ? "Registrando…" : "Confirmar importação da movimentação"}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={importer.isPending}
                    onClick={() => setPreview(null)}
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
            {message && <p role="status">{message}</p>}
          </>
        )}
      </div>
      {snapshots.isError ? (
        <FiscalError error={snapshots.error} retry={() => void snapshots.refetch()} />
      ) : snapshots.isPending ? (
        <p>Carregando…</p>
      ) : !current ? (
        <EmptyState>Nenhuma movimentação registrada.</EmptyState>
      ) : (
        <>
          <Label htmlFor="movement-report">Relatório registrado</Label>
          <select
            id="movement-report"
            className={cls}
            value={current.id}
            onChange={(e) => {
              setSelected(e.target.value);
              setPage(0);
              setSalesId("");
              setScope(false);
            }}
          >
            {snapshots.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {date(s.period_start)} a {date(s.period_end)} · {number(s.row_count)} produtos ·{" "}
                {new Date(s.imported_at).toLocaleString("pt-BR")}
              </option>
            ))}
          </select>
          <Metrics stats={current.stats} rows={current.row_count} />
          <section className="grid gap-2 rounded-lg border bg-card p-3 text-sm">
            <h3 className="font-medium">Giro físico indicativo por produto</h3>
            <p className="text-muted-foreground">
              Selecione vendas do mesmo período. Confirme loja e unidade compatíveis. Só
              apresentamos giro quando há estoque médio positivo, nenhum dia negativo e quantidade
              de vendas compatível (venda menos devolução/estorno, tolerância de 0,01). Não é giro
              contábil por CMV.
            </p>
            {sales.isError ? (
              <FiscalError error={sales.error} retry={() => void sales.refetch()} />
            ) : sales.isPending ? (
              <p>Carregando vendas…</p>
            ) : compatible.length === 0 ? (
              <p>Não há relatório de vendas do mesmo período entre os 10 mais recentes.</p>
            ) : (
              <>
                <select
                  aria-label="Vendas do mesmo período"
                  className={cls}
                  value={salesId}
                  onChange={(e) => {
                    setSalesId(e.target.value);
                    setScope(false);
                  }}
                >
                  <option value="">Selecione vendas</option>
                  {compatible.map((s) => (
                    <option key={s.id} value={s.id}>
                      {date(s.period_start)} a {date(s.period_end)} · {number(s.row_count)} produtos
                      · {new Date(s.imported_at).toLocaleString("pt-BR")}
                    </option>
                  ))}
                </select>
                {chosen && (
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={scope}
                      onChange={(e) => setScope(e.target.checked)}
                    />
                    Confirmo o mesmo escopo e as mesmas unidades por código.
                  </label>
                )}
                {scope &&
                  chosen &&
                  (review.isError ? (
                    <FiscalError error={review.error} retry={() => void review.refetch()} />
                  ) : review.isPending ? (
                    <p>Comparando relatórios…</p>
                  ) : (
                    <p>
                      {number(review.data.matched)} códigos em ambos ·{" "}
                      {number(review.data.quantity_match)} quantidades conciliadas ·{" "}
                      {number(review.data.eligible)} elegíveis ao giro físico indicativo.
                    </p>
                  ))}
              </>
            )}
          </section>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filtro de movimentação"
              className={cls}
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">Todos</option>
              <option value="invalid">Sem média confiável</option>
              <option value="negative">Com dias negativos</option>
              <option value="zero">Com dias zerados</option>
            </select>
            <SearchBox
              placeholder="Buscar código ou descrição"
              onSearch={(v) => {
                setSearch(v.trim());
                setPage(0);
              }}
            />
          </div>
          {rows.isError ? (
            <FiscalError error={rows.error} retry={() => void rows.refetch()} />
          ) : rows.isPending ? (
            <p>Carregando produtos…</p>
          ) : (
            <>
              <div className="overflow-auto rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        "Código",
                        "Produto",
                        "Movimentos",
                        "Saldo inicial estimado",
                        "Saldo final AGNE",
                        "Média diária",
                        "Dias zero",
                        "Dias negativos",
                        "Venda (qtd. bruta)",
                        "Entrada NFE (qtd.)",
                        "Giro físico",
                        "Qualidade",
                        "Páginas",
                      ].map((s) => (
                        <TableHead key={s} className="whitespace-nowrap">
                          {s}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.data.rows.map((r) => {
                      const avg = r.balance_day_sum === null ? null : r.balance_day_sum / duration;
                      const turnover =
                        scope &&
                        r.sales_qty !== null &&
                        r.sales_qty > 0 &&
                        avg !== null &&
                        avg > 0 &&
                        r.negative_days === 0 &&
                        Math.abs(
                          r.sale_quantity - r.return_quantity - r.reversal_quantity - r.sales_qty,
                        ) <= 0.010000001
                          ? r.sales_qty / avg
                          : null;
                      return (
                        <TableRow key={r.sku}>
                          <TableCell>{r.sku}</TableCell>
                          <TableCell className="min-w-48">{r.description}</TableCell>
                          <TableCell>{number(r.movement_count)}</TableCell>
                          <TableCell>{qty(r.opening_quantity)}</TableCell>
                          <TableCell>{qty(r.closing_quantity)}</TableCell>
                          <TableCell>{qty(avg)}</TableCell>
                          <TableCell>{qty(r.zero_days)}</TableCell>
                          <TableCell>{qty(r.negative_days)}</TableCell>
                          <TableCell>{qty(r.sale_quantity)}</TableCell>
                          <TableCell>{qty(r.entry_quantity)}</TableCell>
                          <TableCell>{turnover === null ? "—" : number(turnover) + "×"}</TableCell>
                          <TableCell>
                            {avg === null
                              ? "Revisar"
                              : r.unknown_operations
                                ? "Sequência válida; operação não documentada"
                                : "Sequência válida"}
                          </TableCell>
                          <TableCell>
                            {r.first_page}–{r.last_page}
                          </TableCell>
                        </TableRow>
                      );
                    })}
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
