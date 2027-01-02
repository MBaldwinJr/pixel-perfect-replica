import { useMemo, useState } from "react";
import { createClientOnlyFn } from "@tanstack/react-start";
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
import { analyzePosition, type PositionImport } from "@/domain/agne-position";
import type { PositionFilter } from "./agne-position-service";
import {
  useImportPosition,
  usePositionMovement,
  usePositionRows,
  usePositionSnapshots,
} from "./use-agne-position";
import { PositionInvoiceEvidencePanel } from "./agne-position-invoice-panel";
import { useMovementSnapshots } from "./use-agne-movement";
import { FiscalError, EmptyState, Pages, SearchBox } from "./fiscal-ui";
const readLocal = createClientOnlyFn(
  async (f: File, c: string, progress: (d: number, t: number) => void) => {
    const { readAgnePositionReport } = await import("./agne-pdf.client");
    return readAgnePositionReport(f, c, progress);
  },
);
const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const money = (v: string | number) =>
  Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const date = (s: string) => s.split("-").reverse().join("/");
const cls = "rounded-md border bg-background p-2 text-sm";
const dayBefore = (s: string) =>
  new Date(Date.parse(s + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
function Metrics({
  stats,
  declared,
  rows,
}: {
  stats: ReturnType<typeof analyzePosition>;
  declared: string | number;
  rows: number;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
      {[
        ["Valor informado", money(declared)],
        ["Soma das linhas", money(stats.row_value)],
        ["Sem itens de grande valor/quantidade*", money(stats.without_large)],
        ["Produtos", num(rows)],
        ["Revisar", num(stats.review)],
        ["Quantidade/valor elevado", num(stats.large)],
        ["Saldo/valor negativo", num(stats.negative)],
        ["Saldo positivo sem valor", num(stats.zero_cost)],
      ].map(([name, v]) => (
        <div key={name} className="rounded-lg border p-3">
          <p className="text-muted-foreground">{name}</p>
          <p className="text-lg font-semibold break-words">{v}</p>
        </div>
      ))}
    </div>
  );
}
export function AgnePositionPanel({
  companyId,
  companyName,
  companyCnpj,
  canImport,
  canReadInvoices,
}: {
  companyId: string;
  companyName: string;
  companyCnpj: string;
  canImport: boolean;
  canReadInvoices: boolean;
}) {
  const [preview, setPreview] = useState<PositionImport | null>(null),
    [progress, setProgress] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [selected, setSelected] = useState(""),
    [page, setPage] = useState(0),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState<PositionFilter>("all"),
    [movementId, setMovementId] = useState(""),
    [scope, setScope] = useState(false);
  const [evidence, setEvidence] = useState<{
    sku: string;
    description: string;
    unit: string;
    unit_value: number;
    positionId: string;
  } | null>(null);
  const snapshots = usePositionSnapshots(companyId),
    movements = useMovementSnapshots(companyId);
  const current = snapshots.data?.find((s) => s.id === selected) ?? snapshots.data?.[0];
  const compatible =
    movements.data?.filter(
      (m) =>
        current &&
        (current.position_date === dayBefore(m.period_start) ||
          current.position_date === m.period_end),
    ) ?? [];
  const chosen = compatible.find((m) => m.id === movementId);
  const boundary =
    chosen && current
      ? current.position_date === dayBefore(chosen.period_start)
        ? "opening"
        : "closing"
      : undefined;
  const comparison = usePositionMovement(companyId, current?.id, scope ? chosen?.id : undefined);
  const rows = usePositionRows(
    companyId,
    current?.id,
    page,
    search,
    filter,
    scope ? chosen?.id : undefined,
    scope ? boundary : undefined,
  );
  const stats = useMemo(() => (preview ? analyzePosition(preview.rows) : null), [preview]);
  const importer = useImportPosition(
    companyId,
    (id, n, dup) => {
      setPreview(null);
      setConfirmed(false);
      setSelected(id);
      setPage(0);
      setMovementId("");
      setScope(false);
      setMessage(dup ? "Posição já registrada." : num(n) + " produtos da posição registrados.");
    },
    () =>
      setError(
        "Não foi possível registrar o relatório. Confira o CNPJ e as permissões; nenhuma gravação parcial foi feita.",
      ),
  );
  const validCnpj = preview?.reportCnpj === companyCnpj.replace(/\D/g, "");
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
          setProgress("Validando páginas " + num(d) + " / " + num(t)),
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na leitura.");
    } finally {
      setProgress("");
    }
  }
  return (
    <section className="grid gap-4 min-w-0">
      <div className="rounded-xl border bg-card p-4 grid gap-3">
        <h2 className="font-semibold">Posição histórica AGNE (FortesReport)</h2>
        <p className="text-sm text-muted-foreground">
          Importe o PDF de Posição de Estoque, até 65 MiB, 500 páginas. Os critérios e os valores
          brutos são preservados como evidência; o PDF não é enviado ao servidor. Última Compra não
          é custo médio histórico.
        </p>
        {canImport && (
          <>
            <Label htmlFor="position-pdf">PDF de posição de estoque</Label>
            <Input
              id="position-pdf"
              type="file"
              accept=".pdf,application/pdf"
              disabled={!!progress || importer.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void selectFile(f);
              }}
            />
            {progress && <p role="status">{progress}</p>}
            {preview && stats && (
              <div className="grid gap-3 rounded-lg border p-3">
                <p>
                  {date(preview.summary.position_date)} · {preview.summary.valuation} · CNPJ{" "}
                  {preview.reportCnpj} · {num(preview.pageCount)} páginas
                </p>
                <Metrics
                  stats={stats}
                  declared={preview.summary.declared_value}
                  rows={preview.rows.length}
                />
                <p className="text-sm text-muted-foreground">
                  * Cenário de sensibilidade sem itens com quantidade absoluta ≥ 50 mil ou total
                  absoluto ≥ R$ 1 milhão. Nenhum item é apagado ou corrigido. Os limites são
                  critérios gerenciais de revisão, não uma regra contábil. {num(stats.joined)}{" "}
                  linhas tiveram campos mesclados e validados.
                </p>
                {!validCnpj ? (
                  <p role="alert" className="text-destructive">
                    CNPJ do relatório não corresponde à empresa selecionada.
                  </p>
                ) : (
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={importer.isPending}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    Confirmo registrar como evidência da empresa {companyName}. O relatório está sem
                    filtro de empresa; seu escopo não está comprovado.
                  </label>
                )}
                <div className="flex gap-2">
                  <Button
                    disabled={!confirmed || !validCnpj || importer.isPending}
                    onClick={() => {
                      setError("");
                      importer.mutate(preview);
                    }}
                  >
                    {importer.isPending ? "Registrando…" : "Confirmar importação da posição"}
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
              <p role="alert" className="text-sm text-destructive">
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
        <EmptyState>Nenhuma posição histórica registrada.</EmptyState>
      ) : (
        <>
          <Label htmlFor="position-history">Posição registrada</Label>
          <select
            id="position-history"
            className={cls}
            value={current.id}
            onChange={(e) => {
              setSelected(e.target.value);
              setPage(0);
              setMovementId("");
              setScope(false);
            }}
          >
            {snapshots.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {date(s.position_date)} · {s.valuation} · {num(s.row_count)} produtos ·{" "}
                {new Date(s.imported_at).toLocaleString("pt-BR")}
              </option>
            ))}
          </select>
          <Metrics
            stats={current.stats}
            declared={current.declared_value}
            rows={current.row_count}
          />
          <p className="text-sm text-muted-foreground">
            {current.scope}. * Sensibilidade com limites gerenciais de 50 mil unidades ou R$ 1
            milhão por produto, sem alterar o total original.
          </p>
          <section className="grid gap-2 p-3 rounded-lg border bg-card text-sm">
            <h3 className="font-medium">Conciliação com movimentação de estoque</h3>
            <p className="text-muted-foreground">
              Compare somente posições no dia anterior ao início ou no último dia da movimentação.
              Código coincidente não garante escopo ou unidade iguais; confirme antes de usar os
              indicadores. Ausência de código não é saldo zero.
            </p>
            {movements.isError ? (
              <FiscalError error={movements.error} retry={() => void movements.refetch()} />
            ) : movements.isPending ? (
              <p>Carregando movimentações…</p>
            ) : compatible.length === 0 ? (
              <p>Nenhum relatório com data de abertura ou fechamento compatível.</p>
            ) : (
              <>
                <select
                  aria-label="Movimentação compatível"
                  className={cls}
                  value={movementId}
                  onChange={(e) => {
                    setMovementId(e.target.value);
                    setScope(false);
                  }}
                >
                  <option value="">Selecione movimentação</option>
                  {compatible.map((m) => (
                    <option key={m.id} value={m.id}>
                      {date(m.period_start)} a {date(m.period_end)} · {num(m.row_count)} produtos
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
                    Confirmo que o escopo e as unidades por produto são compatíveis.
                  </label>
                )}
                {scope &&
                  chosen &&
                  (comparison.isError ? (
                    <FiscalError error={comparison.error} retry={() => void comparison.refetch()} />
                  ) : comparison.isPending ? (
                    <p>Conciliando…</p>
                  ) : (
                    <>
                      <p className="font-medium">
                        Saldos de{" "}
                        {comparison.data.boundary === "opening" ? "abertura" : "fechamento"}
                      </p>
                      <div className="grid sm:grid-cols-3 gap-2">
                        {[
                          ["Em ambos", comparison.data.both],
                          ["Coincidentes", comparison.data.match],
                          ["Divergentes", comparison.data.difference],
                          ["Sem saldo calculável", comparison.data.unknown],
                          ["Só posição", comparison.data.position_only],
                          ["Só movimentação", comparison.data.movement_only],
                        ].map(([n, v]) => (
                          <div key={n} className="rounded border p-2">
                            <p className="text-muted-foreground">{n}</p>
                            <p className="font-semibold">{num(Number(v))}</p>
                          </div>
                        ))}
                      </div>
                      <p>
                        <strong>{num(comparison.data.eligible)} produtos</strong> com saldo positivo
                        coincidente, sequência validada, sem dias negativos e sem alertas de
                        valor/quantidade. Referência valorizada pelo critério do PDF:{" "}
                        <strong>{money(comparison.data.reference_value)}</strong>.
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Não é estoque médio a custo, CMV ou valor contábil. A data e o critério de
                        cada valor precisam de validação documental.
                      </p>
                    </>
                  ))}
              </>
            )}
          </section>
          {canReadInvoices && evidence?.positionId === current.id && (
            <PositionInvoiceEvidencePanel
              key={current.id + evidence.sku}
              companyId={companyId}
              positionId={current.id}
              positionDate={current.position_date}
              product={evidence}
              canReview={canImport}
              close={() => setEvidence(null)}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filtro de posição"
              className={cls}
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as PositionFilter);
                setPage(0);
              }}
            >
              <option value="all">Todos</option>
              <option value="review">Com alertas</option>
              <option value="large">Quantidade/valor elevado</option>
              <option value="negative">Saldo/valor negativo</option>
              <option value="zero">Saldo positivo sem valor</option>
              <option value="arithmetic">Diferença aritmética</option>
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
              <div className="rounded-lg border bg-card overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        "Código",
                        "Produto",
                        "UN",
                        "Saldo",
                        "Valor unitário",
                        "Total informado",
                        "Alertas",
                        "Saldo movimento",
                        "Conciliação",
                        "Página",
                      ].map((s) => (
                        <TableHead key={s} className="whitespace-nowrap">
                          {s}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.data.rows.map((r) => {
                      const flags = [
                        r.large_flag ? "Grande quantidade/valor" : null,
                        r.negative_flag ? "Negativo" : null,
                        r.zero_cost_flag ? "Sem valor" : null,
                        r.arithmetic_flag ? "Diferença aritmética" : null,
                      ].filter(Boolean);
                      const status =
                        !scope || !chosen
                          ? "—"
                          : !r.comparison
                            ? "Ausente"
                            : r.comparison.quantity === null
                              ? "Indeterminado"
                              : r.comparison.quantity === r.quantity
                                ? r.comparison.valid
                                  ? "Coincidente"
                                  : "Coincidente; revisar cadeia"
                                : "Divergente";
                      return (
                        <TableRow key={r.sku}>
                          <TableCell>{r.sku}</TableCell>
                          <TableCell className="min-w-48">
                            {r.description}
                            {canReadInvoices && (
                              <Button
                                variant="link"
                                size="sm"
                                className="block px-0"
                                onClick={() =>
                                  setEvidence({
                                    sku: r.sku,
                                    description: r.description,
                                    unit: r.unit,
                                    unit_value: r.unit_value,
                                    positionId: current.id,
                                  })
                                }
                              >
                                Consultar XMLs
                              </Button>
                            )}
                          </TableCell>
                          <TableCell>{r.unit}</TableCell>
                          <TableCell>{num(r.quantity)}</TableCell>
                          <TableCell>{money(r.unit_value)}</TableCell>
                          <TableCell>{money(r.reported_total)}</TableCell>
                          <TableCell>
                            {flags.length ? flags.join(" · ") : "—"}
                            {r.joined_fields ? " · Campos mesclados" : ""}
                          </TableCell>
                          <TableCell>
                            {r.comparison?.quantity == null ? "—" : num(r.comparison.quantity)}
                          </TableCell>
                          <TableCell>{status}</TableCell>
                          <TableCell>{r.source_page}</TableCell>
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
