import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { formatBRL, TAX_FIELDS, currentPeriod } from "@/domain/fiscal-schema";
import { useFiscalSummary } from "./use-fiscal";
import { EmptyState, FiscalError, PeriodField } from "./fiscal-ui";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";

export function TaxEvidencePanel({ companyId }: { readonly companyId: string }) {
  const [period, setPeriod] = useState(currentPeriod);
  const query = useFiscalSummary(companyId, period);
  return (
    <section className="grid gap-5">
      <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-card p-4 text-sm">
        <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
        <p>
          Conferência documental preliminar de NF-e recebidas. Os valores abaixo são os tributos
          declarados nos XMLs; não representam créditos aproveitáveis, imposto devido, apuração
          oficial ou conferência de cancelamentos. Campos ausentes não são tratados como zero.
        </p>
      </div>
      <PeriodField value={period} onChange={setPeriod} />
      {query.isPending ? (
        <EmptyState>Apurando os valores documentais…</EmptyState>
      ) : query.error ? (
        <FiscalError error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border bg-card p-4">
                <p className="text-sm text-muted-foreground">NF-e recebidas</p>
                <p className="mt-2 text-2xl font-semibold tabular-nums">{query.data.documents}</p>
              </div>
              <div className="rounded-lg border bg-card p-4">
                <p className="text-sm text-muted-foreground">Total vNF declarado</p>
                <p className="mt-2 text-xl font-semibold tabular-nums">
                  {formatBRL(query.data.invoice_total)}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-4">
                <p className="text-sm text-muted-foreground">Total vNFTot (RTC)</p>
                <p className="mt-2 text-xl font-semibold tabular-nums">
                  {formatBRL(query.data.invoice_total_rtc)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {query.data.rtc_coverage}/{query.data.documents} documentos com campo informado
                </p>
              </div>
            </div>
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tributo</TableHead>
                    <TableHead>Valor declarado</TableHead>
                    <TableHead>Documentos com valor informado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {TAX_FIELDS.map(([key, label]) => {
                    const t = query.data.taxes[key];
                    return (
                      <TableRow key={key}>
                        <TableCell className="font-medium">{label}</TableCell>
                        <TableCell className="tabular-nums whitespace-nowrap">
                          {formatBRL(t.amount)}
                        </TableCell>
                        <TableCell>
                          {t.documents}/{query.data.documents}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )
      )}
    </section>
  );
}
