import { useMemo } from "react";
import { useAgneSnapshots, useAgneClassifications } from "./use-agne-catalog";
import type { FiscalItem } from "./fiscal-service";

export function AgneNfeComparison({
  companyId,
  items,
}: {
  companyId: string;
  items: FiscalItem[];
}) {
  const snapshots = useAgneSnapshots(companyId);
  const latest = snapshots.data?.[0];
  // cProd belongs to the issuer. This component is used ONLY for issued NF-e.
  const codes = useMemo(
    () =>
      Array.from(
        new Set(items.map((i) => i.supplier_code).filter((c) => /^\d{1,18}$/.test(c))),
      ).sort(),
    [items],
  );
  const classification = useAgneClassifications(companyId, latest?.id, codes);
  if (snapshots.isPending)
    return <p className="text-xs text-muted-foreground">Consultando catálogo AGNE…</p>;
  if (snapshots.isError)
    return <p className="text-xs text-muted-foreground">Comparação AGNE indisponível.</p>;
  if (!latest)
    return (
      <p className="text-xs text-muted-foreground">
        Importe o catálogo AGNE para comparar NCM e CEST das NF-e emitidas.
      </p>
    );
  if (codes.length && classification.isPending)
    return <p className="text-xs text-muted-foreground">Comparando códigos internos…</p>;
  if (classification.isError)
    return (
      <p className="text-xs text-muted-foreground">Não foi possível comparar com o catálogo.</p>
    );
  const byCode = new Map(classification.data?.map((r) => [r.sku, r]));
  const matched = items.filter((i) => byCode.has(i.supplier_code));
  const differences = matched.flatMap((i) => {
    const row = byCode.get(i.supplier_code)!;
    return row.ncm !== i.ncm || row.cest !== i.cest ? [{ item: i, row }] : [];
  });
  return (
    <div className="grid gap-2 rounded-lg border p-3 text-sm">
      <h4 className="font-medium">Conferência com o catálogo AGNE</h4>
      <p>
        {matched.length} de {items.length} itens localizados pelo código interno;{" "}
        {differences.length} com diferença de NCM ou CEST.
      </p>
      <p className="text-xs text-muted-foreground">
        Referência: relatório registrado em {new Date(latest.imported_at).toLocaleString("pt-BR")}.
        A comparação textual não confirma classificação correta nem vigência na emissão.
      </p>
      {!!differences.length && (
        <div className="max-h-48 overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left">
                <th>Código</th>
                <th>NF-e NCM / CEST</th>
                <th>AGNE NCM / CEST</th>
              </tr>
            </thead>
            <tbody>
              {differences.map(({ item, row }) => (
                <tr key={item.line} className="border-t">
                  <td className="py-2">{item.supplier_code}</td>
                  <td>
                    {item.ncm} / {item.cest ?? "—"}
                  </td>
                  <td>
                    {row.ncm} / {row.cest ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
