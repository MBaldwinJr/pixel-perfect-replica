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
import {
  analyzeAgneSales,
  classifySales,
  type AgneSalesImport,
  type SalesSummary,
} from "@/domain/agne-sales";
import { EmptyState, FiscalError, Pages, SearchBox } from "./fiscal-ui";
import {
  useSalesSnapshots,
  useSalesRows,
  useSalesAbc,
  useSalesCatalog,
  useSalesStock,
  useImportSales,
} from "./use-agne-sales";
import { useAgneSnapshots, useAgneClassifications } from "./use-agne-catalog";
import { useStockSnapshots } from "./use-agne-stock";
import type { SalesFilter } from "./agne-sales-service";
const readLocal = createClientOnlyFn(async (file: File, companyId: string) => {
  const { readSalesXlsx } = await import("@/domain/sales-xlsx");
  return readSalesXlsx(file, companyId);
});
const money = (v: string | number) =>
  Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const count = (n: number) => n.toLocaleString("pt-BR");
const qty = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const percent = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
const date = (s: string) => s.slice(0, 10).split("-").reverse().join("/");
const selectClass = "h-10 rounded-md border border-input bg-background px-3 text-sm";
type Stats = {
  negative: number;
  zero_net: number;
  positive_zero_cost: number;
  net_mismatch: number;
  result_mismatch: number;
};
function Totals({
  summary,
  sums,
  stats,
}: {
  summary: SalesSummary;
  sums: SalesSummary;
  stats: Stats;
}) {
  const net = Number(summary.net_sales),
    margin = net > 0 ? percent((Number(summary.result) / net) * 100) : "—";
  const cards = [
    ["Venda bruta", money(summary.gross_sales)],
    ["Venda líquida", money(summary.net_sales)],
    ["Custo", money(summary.cost)],
    ["Resultado AGNE", money(summary.result)],
    ["Margem sobre venda líquida", margin],
    ["Descontos", money(summary.discount)],
    ["Devoluções", money(summary.returns)],
    ["Frete informado", money(summary.freight)],
  ];
  const totalLabels: Record<keyof SalesSummary, string> = {
    gross_sales: "Venda bruta",
    net_sales: "Venda líquida",
    discount: "Descontos",
    returns: "Devoluções",
    freight: "Frete",
    cost: "Custo",
    result: "Resultado",
    quantity: "Quantidade (unidades mistas)",
    customer_count: "Clientes por produto",
    avg_ticket: "Soma de tickets médios",
    avg_price: "Soma de preços médios",
  };
  const mismatches = (Object.keys(summary) as (keyof SalesSummary)[]).filter(
    (k) => BigInt(summary[k].replace(".", "")) !== BigInt(sums[k].replace(".", "")),
  );
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {cards.map(([label, value]) => (
          <div key={label} className="border bg-card rounded-lg p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <p className="text-sm">
        {count(stats.negative)} produtos com resultado negativo · {count(stats.zero_net)} com venda
        líquida zero · {count(stats.positive_zero_cost)} com venda positiva e custo zero.
      </p>
      <div className="text-xs text-muted-foreground space-y-1">
        {mismatches.length > 0 && (
          <details className="text-warning">
            <summary className="cursor-pointer">
              Totalizadores e somas das linhas diferem em {mismatches.length} campo(s).
            </summary>
            {mismatches.map((k) => (
              <p key={k}>
                {totalLabels[k]}:{" "}
                {k === "quantity" || k === "customer_count" ? summary[k] : money(summary[k])}{" "}
                declarado / {k === "quantity" || k === "customer_count" ? sums[k] : money(sums[k])}{" "}
                somado.
              </p>
            ))}
          </details>
        )}
        {(stats.net_mismatch > 0 || stats.result_mismatch > 0) && (
          <p className="text-warning">
            {count(stats.net_mismatch)} linhas com diferença entre bruta − desconto − devolução e
            venda líquida; {count(stats.result_mismatch)} entre líquida − custo e resultado. Valores
            originais preservados, sem inferir a fórmula do ERP.
          </p>
        )}
        <p>
          Resultado comercial do relatório, não lucro líquido nem apuração fiscal. Totais de
          clientes, tickets médios, preços médios e quantidades não são indicadores agregáveis.
        </p>
      </div>
    </div>
  );
}
function Abc({ items }: { items: { class: string; count: number; net: string }[] }) {
  const total = items.filter((r) => r.class !== "N").reduce((n, r) => n + Number(r.net), 0);
  return (
    <section className="grid gap-2 rounded-lg border bg-card p-3">
      <h3 className="font-medium">Curva ABC por venda líquida positiva</h3>
      <div className="grid sm:grid-cols-4 gap-2">
        {["A", "B", "C", "N"].map((cl) => {
          const r = items.find((i) => i.class === cl);
          const share = total > 0 && cl !== "N" ? (Number(r?.net ?? 0) / total) * 100 : 0;
          return (
            <div key={cl} className="rounded-md border p-2 text-sm">
              <p className="font-medium">{cl === "N" ? "Sem venda positiva" : "Classe " + cl}</p>
              <p>{count(r?.count ?? 0)} produtos</p>
              <p className="font-semibold">{money(r?.net ?? 0)}</p>
              {cl !== "N" && (
                <>
                  <div className="h-1.5 rounded-full bg-muted mt-2">
                    <div
                      className="h-1.5 rounded-full bg-primary"
                      style={{ width: `${Math.max(0, Math.min(100, share))}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">{percent(share)}</p>
                </>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        A até 80%, B até 95%, C restante. O produto que cruza cada limite permanece na classe
        anterior; ordenação por venda líquida e código.
      </p>
    </section>
  );
}
export function AgneSalesPanel({
  companyId,
  companyName,
  canImport,
}: {
  companyId: string;
  companyName: string;
  canImport: boolean;
}) {
  const [selected, setSelected] = useState(""),
    [page, setPage] = useState(0),
    [field, setField] = useState<"sku" | "description">("description"),
    [filter, setFilter] = useState<SalesFilter>("all"),
    [search, setSearch] = useState("");
  const [preview, setPreview] = useState<AgneSalesImport | null>(null),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [productSelection, setProductSelection] = useState(""),
    [stockSelection, setStockSelection] = useState("");
  const snapshots = useSalesSnapshots(companyId);
  const current = snapshots.data?.find((s) => s.id === selected) ?? snapshots.data?.[0];
  const rows = useSalesRows(companyId, current?.id, page, field, search, filter);
  const abc = useSalesAbc(companyId, current?.id);
  const catalogs = useAgneSnapshots(companyId),
    stocks = useStockSnapshots(companyId);
  const catalog = catalogs.data?.find((s) => s.id === productSelection) ?? catalogs.data?.[0];
  const stock = stocks.data?.find((s) => s.id === stockSelection) ?? stocks.data?.[0];
  const coverage = useSalesCatalog(companyId, current?.id, catalog?.id),
    review = useSalesStock(companyId, current?.id, stock?.id);
  const classifications = useAgneClassifications(
    companyId,
    catalog?.id,
    rows.data?.rows.map((r) => r.sku) ?? [],
  );
  const classified = new Map(classifications.data?.map((r) => [r.sku, r]));
  const importer = useImportSales(companyId, {
    onSuccess: (r) => {
      setPreview(null);
      setConfirmed(false);
      setSelected(r.id);
      setPage(0);
      setMessage(
        r.outcome === "duplicate"
          ? "Relatório de vendas já registrado (idêntico)."
          : count(r.count) + " produtos de vendas registrados.",
      );
    },
    onError: () =>
      setError(
        "Importação não concluída. Confira a planilha e as permissões. Nenhum lote parcial é gravado.",
      ),
  });
  const previewData = useMemo(() => {
    if (!preview) return null;
    const s = analyzeAgneSales(preview.rows);
    const sums: SalesSummary = {
      customer_count: s.customerCount,
      avg_ticket: s.avgTicket,
      avg_price: s.avgPrice,
      gross_sales: s.gross,
      discount: s.discount,
      returns: s.returns,
      freight: s.freight,
      cost: s.cost,
      result: s.result,
      quantity: s.quantity,
      net_sales: s.net,
    };
    const grouped = new Map<string, { count: number; net: bigint }>();
    for (const r of classifySales(preview.rows)) {
      const v = grouped.get(r.abc) ?? { count: 0, net: 0n };
      v.count++;
      v.net += BigInt(r.net_sales.replace(".", ""));
      grouped.set(r.abc, v);
    }
    return {
      sums,
      stats: {
        negative: s.negative,
        zero_net: s.zeroNet,
        positive_zero_cost: s.positiveZeroCost,
        net_mismatch: s.netMismatch,
        result_mismatch: s.resultMismatch,
      },
      abc: [...grouped].map(([cl, v]) => ({
        class: cl,
        count: v.count,
        net: (Number(v.net) / 100).toFixed(2),
      })),
    };
  }, [preview]);
  async function selectFile(file: File | undefined) {
    setPreview(null);
    setConfirmed(false);
    setError("");
    setMessage("");
    if (!file) return;
    setBusy(true);
    try {
      setPreview(await readLocal(file, companyId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao ler relatório.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-4 min-w-0">
      <div className="rounded-xl border bg-card p-4 grid gap-3">
        <h2 className="font-semibold">Vendas por produto AGNE</h2>
        <p className="text-sm text-muted-foreground">
          Importe o XLSX original de Vendas Por Produto ↓ Quantidade. Cada período é uma fotografia
          consolidada e não deve ser somado a períodos sobrepostos.
        </p>
        {canImport && (
          <>
            <Label htmlFor="agne-sales-xlsx">XLSX de vendas</Label>
            <Input
              id="agne-sales-xlsx"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={busy || importer.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void selectFile(f);
              }}
            />
            {busy && (
              <p role="status" className="text-sm">
                Lendo e validando planilha…
              </p>
            )}
            {preview && previewData && (
              <div className="rounded-lg border p-3 grid gap-3 text-sm">
                <p className="font-medium">
                  {date(preview.periodStart)} a {date(preview.periodEnd)} ·{" "}
                  {count(preview.rows.length)} produtos
                </p>
                <Totals
                  summary={preview.summary}
                  sums={previewData.sums}
                  stats={previewData.stats}
                />
                <Abc items={previewData.abc} />
                <p className="text-muted-foreground">
                  O arquivo não identifica CNPJ nem loja. Confirme a empresa e o escopo da
                  exportação. A importação não modifica o AGNE, o cadastro ou as NF-e.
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
                <div className="flex gap-2 flex-wrap">
                  <Button
                    disabled={!confirmed || importer.isPending}
                    onClick={() => {
                      setError("");
                      importer.mutate(preview);
                    }}
                  >
                    <FileUp className="size-4" />
                    {importer.isPending ? "Registrando…" : "Confirmar importação de vendas"}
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
        <p>Carregando vendas…</p>
      ) : !current ? (
        <EmptyState>Nenhum relatório de vendas registrado.</EmptyState>
      ) : (
        <>
          <div className="grid gap-2">
            <Label htmlFor="sales-snapshot">Relatório registrado (10 mais recentes)</Label>
            <select
              id="sales-snapshot"
              className={selectClass}
              value={current.id}
              onChange={(e) => {
                setSelected(e.target.value);
                setPage(0);
              }}
            >
              {snapshots.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {date(s.period_start)} a {date(s.period_end)} · {count(s.row_count)} produtos ·
                  importado {new Date(s.imported_at).toLocaleString("pt-BR")}
                </option>
              ))}
            </select>
          </div>
          <Totals summary={current.summary} sums={current.row_sums} stats={current.stats} />
          {abc.isError ? (
            <FiscalError error={abc.error} retry={() => void abc.refetch()} />
          ) : abc.isPending ? (
            <p>Calculando curva ABC…</p>
          ) : (
            <Abc items={abc.data} />
          )}
          <section className="border rounded-lg bg-card p-3 grid gap-2 text-sm">
            <h3 className="font-medium">Cruzamento com catálogo e estoque</h3>
            {catalogs.isError ? (
              <FiscalError error={catalogs.error} retry={() => void catalogs.refetch()} />
            ) : catalogs.isPending ? (
              <p>Carregando catálogo…</p>
            ) : !catalog ? (
              <p>Importe o catálogo AGNE 5067.</p>
            ) : (
              <>
                <Label htmlFor="sales-catalog">Catálogo AGNE para comparação</Label>
                <select
                  className={selectClass}
                  id="sales-catalog"
                  value={catalog.id}
                  onChange={(e) => setProductSelection(e.target.value)}
                >
                  {catalogs.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {new Date(c.imported_at).toLocaleString("pt-BR")} · {count(c.row_count)}{" "}
                      produtos · {c.report_company}
                    </option>
                  ))}
                </select>
                {coverage.isError ? (
                  <FiscalError error={coverage.error} retry={() => void coverage.refetch()} />
                ) : coverage.isPending ? (
                  <p>Comparando catálogo…</p>
                ) : (
                  <p>
                    {count(coverage.data.matched)} códigos encontrados no catálogo ·{" "}
                    {count(coverage.data.unmatched)} ausentes.
                  </p>
                )}
              </>
            )}
            {stocks.isError ? (
              <FiscalError error={stocks.error} retry={() => void stocks.refetch()} />
            ) : stocks.isPending ? (
              <p>Carregando estoque…</p>
            ) : !stock ? (
              <p>Importe o estoque AGNE 5055.</p>
            ) : (
              <>
                <Label htmlFor="sales-stock">Estoque AGNE para comparação</Label>
                <select
                  id="sales-stock"
                  className={selectClass}
                  value={stock.id}
                  onChange={(e) => setStockSelection(e.target.value)}
                >
                  {stocks.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {date(s.page_dates[0]!)} · Loja {s.store_code} · {count(s.row_count)} produtos
                    </option>
                  ))}
                </select>
                {review.isError ? (
                  <FiscalError error={review.error} retry={() => void review.refetch()} />
                ) : review.isPending ? (
                  <p>Comparando estoque…</p>
                ) : (
                  <>
                    <p>
                      {count(review.data.matched)} códigos de vendas encontrados no estoque ·{" "}
                      {count(review.data.sales_unmatched)} ausentes ·{" "}
                      {count(review.data.sold_nonpositive_stock)} com venda positiva e saldo não
                      positivo.
                    </p>
                    <div className="grid sm:grid-cols-2 gap-2">
                      <div className="rounded-md border p-2">
                        <p className="text-muted-foreground">
                          Estoque positivo sem linha de vendas no relatório
                        </p>
                        <p className="font-semibold">
                          {count(review.data.stock_absent)} produtos ·{" "}
                          {money(review.data.stock_absent_cost)}
                        </p>
                      </div>
                      <div className="rounded-md border p-2">
                        <p className="text-muted-foreground">
                          Estoque positivo com venda líquida não positiva
                        </p>
                        <p className="font-semibold">
                          {count(review.data.stock_nonpositive)} produtos ·{" "}
                          {money(review.data.stock_nonpositive_cost)}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Confirme que os relatórios têm escopo de loja compatível. Ausência de linha
                      não significa produto sem movimentação. Giro real exige estoque médio e
                      histórico de movimentação; este cruzamento não o estima.
                    </p>
                    {review.data.top_rows.length > 0 && (
                      <details className="rounded border p-2">
                        <summary className="cursor-pointer font-medium">
                          Até 50 maiores custos de estoque para revisão
                        </summary>
                        <div className="overflow-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                {["Código", "Produto", "Saldo", "Custo total", "Motivo"].map(
                                  (h) => (
                                    <TableHead key={h}>{h}</TableHead>
                                  ),
                                )}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {review.data.top_rows.map((r) => (
                                <TableRow key={r.sku}>
                                  <TableCell>{r.sku}</TableCell>
                                  <TableCell>{r.description}</TableCell>
                                  <TableCell>
                                    {qty(r.quantity)} {r.unit}
                                  </TableCell>
                                  <TableCell>{money(r.total_cost)}</TableCell>
                                  <TableCell>
                                    {r.reason === "absent"
                                      ? "Ausente das vendas"
                                      : "Venda não positiva"}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </details>
                    )}
                  </>
                )}
              </>
            )}
          </section>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filtro de vendas"
              className={selectClass}
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as SalesFilter);
                setPage(0);
              }}
            >
              <option value="all">Todos os produtos</option>
              <option value="A">Classe A</option>
              <option value="B">Classe B</option>
              <option value="C">Classe C</option>
              <option value="N">Sem venda positiva</option>
              <option value="negative">Resultado negativo</option>
              <option value="zero-cost">Venda positiva sem custo</option>
            </select>
            <select
              aria-label="Campo de busca de vendas"
              className={selectClass}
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
              placeholder="Buscar produto em vendas"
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
                        "ABC",
                        "Código",
                        "Produto",
                        "Venda líquida",
                        "Custo",
                        "Resultado",
                        "% Resultado AGNE",
                        "Venda bruta",
                        "Desconto",
                        "% Desc.",
                        "Devolução",
                        "Frete",
                        "Quantidade",
                        "Clientes (produto)",
                        "Ticket médio",
                        "Preço médio",
                        "NCM / CEST",
                        "Linha",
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
                        <TableCell>{r.abc_class === "N" ? "—" : r.abc_class}</TableCell>
                        <TableCell className="font-mono">{r.sku}</TableCell>
                        <TableCell className="min-w-48">{r.description}</TableCell>
                        <TableCell>{money(r.net_sales)}</TableCell>
                        <TableCell>{money(r.cost)}</TableCell>
                        <TableCell className={r.result < 0 ? "text-destructive" : ""}>
                          {money(r.result)}
                        </TableCell>
                        <TableCell>{percent(r.result_rate)}</TableCell>
                        <TableCell>{money(r.gross_sales)}</TableCell>
                        <TableCell>{money(r.discount)}</TableCell>
                        <TableCell>{percent(r.discount_rate)}</TableCell>
                        <TableCell>{money(r.returns)}</TableCell>
                        <TableCell>{money(r.freight)}</TableCell>
                        <TableCell>{qty(r.quantity)}</TableCell>
                        <TableCell>{count(r.customer_count)}</TableCell>
                        <TableCell>{money(r.avg_ticket)}</TableCell>
                        <TableCell>{money(r.avg_price)}</TableCell>
                        <TableCell>
                          {catalog
                            ? classifications.isPending
                              ? "Consultando…"
                              : classifications.isError
                                ? "Indisponível"
                                : classified.has(r.sku)
                                  ? classified.get(r.sku)?.ncm +
                                    " / " +
                                    (classified.get(r.sku)?.cest ?? "—")
                                  : "Sem correspondência"
                            : "Sem catálogo"}
                        </TableCell>
                        <TableCell>{r.source_row}</TableCell>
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
