import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import {
  currentPeriod,
  formatBRL,
  isFiscalCnpj,
  normalizeFiscalCnpj,
} from "@/domain/fiscal-schema";
import { RTC_RULE_VERSION, rtcPeriod, RTC_SOURCES } from "@/domain/rtc-purchases";
import { EmptyState, FiscalError, Pages } from "./fiscal-ui";
import { useSupplierRtcEvidence } from "./use-rtc-evidence";

const crtLabels = {
  "1": "Simples Nacional",
  "2": "Simples — excesso sublimite",
  "3": "Regime normal",
  "4": "MEI",
} as const;
export function RtcSupplierPanel({ companyId }: { companyId: string }) {
  const [period, setPeriod] = useState(currentPeriod);
  const [page, setPage] = useState(0);
  const [input, setInput] = useState("");
  const [issuer, setIssuer] = useState<string | null>(null);
  const query = useSupplierRtcEvidence(companyId, period, issuer, page);
  const phase = rtcPeriod(period + "-01");
  return (
    <section className="grid gap-4">
      <div className="rounded-lg border bg-card p-4 text-sm">
        <h2 className="font-semibold">Cobertura documental de IBS e CBS por fornecedor</h2>
        <p className="mt-1 text-muted-foreground">
          NF-e recebidas, com tpNF = 1, agrupadas por CNPJ e CRT informado. Ordenadas pelo vNF
          declarado (não por crédito nem por vantagem econômica). Não é comprovante de aquisição,
          regime IBS/CBS, pagamento, regularidade fiscal ou direito de crédito.
        </p>
        <p className="mt-2 font-medium">
          {period >= "2026-01" && period <= "2027-02"
            ? "Período de teste — não usar os destaques de IBS/CBS como crédito automático."
            : phase === "planned"
              ? "Cenário pós-transição de 2027 — os documentos exigem conferência fiscal e validação da regra vigente."
              : "Fora da vigência modelada — apenas evidência documental."}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="supplier-rtc-period">Competência do fornecedor</Label>
          <Input
            id="supplier-rtc-period"
            type="month"
            min="1900-01"
            max="9998-12"
            value={period}
            onChange={(e) => {
              if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) {
                setPeriod(e.target.value);
                setPage(0);
              }
            }}
          />
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setIssuer(input.trim() ? normalizeFiscalCnpj(input) : null);
            setPage(0);
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="supplier-rtc-cnpj">CNPJ para filtrar</Label>
            <Input
              id="supplier-rtc-cnpj"
              value={input}
              maxLength={25}
              onChange={(e) => setInput(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={!!input.trim() && !isFiscalCnpj(input)}>
            Filtrar fornecedores
          </Button>
          {issuer && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setInput("");
                setIssuer(null);
                setPage(0);
              }}
            >
              Limpar filtro
            </Button>
          )}
        </form>
      </div>
      {query.isPending ? (
        <EmptyState>Consultando XMLs…</EmptyState>
      ) : query.isError ? (
        <FiscalError error={query.error} retry={() => void query.refetch()} />
      ) : query.data.rows.length === 0 ? (
        <EmptyState>
          Nenhum fornecedor com NF-e elegível ao filtro. Ausência não significa ausência de compras
          ou de crédito.
        </EmptyState>
      ) : (
        <>
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fornecedor / CNPJ</TableHead>
                  <TableHead>CRT declarado</TableHead>
                  <TableHead>NF-e</TableHead>
                  <TableHead>vNF</TableHead>
                  <TableHead>vNFTot (RTC)</TableHead>
                  <TableHead>IBS declarado</TableHead>
                  <TableHead>CBS declarada</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data.rows.map((r) => (
                  <TableRow key={r.issuer_cnpj + "-" + r.issuer_crt}>
                    <TableCell>
                      <div className="font-medium">{r.issuer_name}</div>
                      <div className="text-xs text-muted-foreground">{r.issuer_cnpj}</div>
                    </TableCell>
                    <TableCell>
                      {r.issuer_crt ? crtLabels[r.issuer_crt] : "Não informado"}
                    </TableCell>
                    <TableCell>{r.documents}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatBRL(r.invoice_total)}
                    </TableCell>
                    {(
                      [
                        [r.invoice_total_rtc, r.rtc_total_documents],
                        [r.ibs, r.ibs_documents],
                        [r.cbs, r.cbs_documents],
                      ] as const
                    ).map(([amount, count], i) => (
                      <TableCell key={i} className="whitespace-nowrap">
                        <div className="tabular-nums">{formatBRL(amount)}</div>
                        <div className="text-xs text-muted-foreground">
                          {count}/{r.documents} NF-e
                        </div>
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pages page={page} count={query.data.count} setPage={setPage} />
        </>
      )}
      <div className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        <p>
          O CRT não identifica sozinho a escolha de recolhimento de IBS/CBS pelo Simples. No regime
          regular, a apropriação depende das condições legais; no Simples/DAS, é limitada ao tributo
          devido nesse regime. Não há compensação cruzada entre IBS e CBS.
        </p>
        <p className="mt-2">
          Para escolher entre fornecedores, use o Simulador de Compras com cotações equivalentes. O
          valor global de notas depende do mix e volume e não mede a economia por SKU. Sem campos no
          XML, a soma aparece como indisponível; zero declarado permanece zero.
        </p>
        <p className="mt-2 text-xs">
          Fontes consultadas em {RTC_RULE_VERSION.split("-").reverse().join("/")}:{" "}
          <a href={RTC_SOURCES.law} className="underline" target="_blank" rel="noreferrer">
            LC 214/2025, arts. 47–49
          </a>{" "}
          ·{" "}
          <a href={RTC_SOURCES.transition} className="underline" target="_blank" rel="noreferrer">
            RFB/CGIBS
          </a>
          .
        </p>
      </div>
    </section>
  );
}
