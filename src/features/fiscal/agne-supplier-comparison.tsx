import { useAgneSupplierSnapshots, useAgneSupplierMatches } from "./use-agne-suppliers";

export function AgneSupplierComparison({ companyId, cnpj }: { companyId: string; cnpj: string }) {
  const snapshots = useAgneSupplierSnapshots(companyId);
  const latest = snapshots.data?.[0];
  const matches = useAgneSupplierMatches(companyId, latest?.id, cnpj);
  if (snapshots.isPending)
    return <p className="text-xs text-muted-foreground">Consultando fornecedores AGNE…</p>;
  if (snapshots.isError)
    return (
      <p className="text-xs text-muted-foreground">Comparação de fornecedores AGNE indisponível.</p>
    );
  if (!latest)
    return (
      <p className="text-xs text-muted-foreground">
        Importe o relatório de fornecedores AGNE para comparar o CNPJ do emitente.
      </p>
    );
  if (matches.isPending)
    return <p className="text-xs text-muted-foreground">Comparando CNPJ do emitente…</p>;
  if (matches.isError)
    return <p className="text-xs text-muted-foreground">Não foi possível comparar o fornecedor.</p>;
  const { count, rows } = matches.data;
  return (
    <div className="grid gap-2 rounded-lg border p-3 text-sm">
      <h4 className="font-medium">Fornecedor no catálogo AGNE</h4>
      <p>
        {count === 0
          ? "Nenhum cadastro com CNPJ correspondente."
          : count === 1
            ? "1 cadastro localizado pelo CNPJ do emitente."
            : `${count} cadastros com o mesmo CNPJ do emitente. Correspondência ambígua, revise antes de vincular.`}
      </p>
      {rows.length > 0 && (
        <ul className="max-h-48 overflow-auto grid gap-1">
          {rows.map((r) => (
            <li key={r.code} className="text-sm">
              {r.code} · {r.name} · {r.status === "active" ? "Ativo" : "Inativo"}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Relatório de {latest.report_date.slice(0, 10).split("-").reverse().join("/")}; comparação
        documental, sem alterar o cadastro ou comprovar regime tributário.
      </p>
    </div>
  );
}
