import { AgneSupplierComparison } from "./agne-supplier-comparison";
import { AgneNfeComparison } from "./agne-nfe-comparison";
import { useState, type ChangeEvent } from "react";
import { FileUp, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import {
  formatBRL,
  MAX_NFE_BYTES,
  TAX_FIELDS,
  currentPeriod,
  type FiscalDirection,
} from "@/domain/fiscal-schema";
import { useDocuments, useDocumentItems, useImportNfe } from "./use-fiscal";
import type { FiscalDocument } from "./fiscal-service";
import { EmptyState, FiscalError, Pages, PeriodField, DirectionField } from "./fiscal-ui";

type ImportResult = { name: string; outcome: "imported" | "duplicate" | "error"; message: string };
function ImportDialog({
  companyId,
  direction,
  close,
}: {
  readonly companyId: string;
  readonly direction: FiscalDirection;
  readonly close: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ImportResult[]>([]);
  const [selectionError, setSelectionError] = useState("");
  const importer = useImportNfe(companyId, direction);
  const select = (event: ChangeEvent<HTMLInputElement>) => {
    const next = Array.from(event.target.files ?? []);
    setResults([]);
    if (next.length > 20) {
      setFiles([]);
      setSelectionError("Selecione até 20 arquivos por lote.");
      return;
    }
    setFiles(next);
    setSelectionError("");
  };
  const submit = async () => {
    if (!files.length || busy) return;
    setBusy(true);
    setResults([]);
    try {
      for (const file of files) {
        let result: ImportResult;
        try {
          if (file.size === 0 || file.size > MAX_NFE_BYTES)
            throw new Error("Arquivo vazio ou maior que 2 MiB.");
          const xml = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
            await file.arrayBuffer(),
          );
          const response = await importer.mutateAsync(xml);
          result = {
            name: file.name,
            outcome: response.outcome,
            message: response.outcome === "imported" ? "Importada" : "Já importada (idêntica)",
          };
        } catch (error) {
          result = {
            name: file.name,
            outcome: "error",
            message: error instanceof Error ? error.message : "Falha ao importar.",
          };
        }
        setResults((previous) => [...previous, result]);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Importar NF-e {direction === "received" ? "recebidas" : "emitidas"}
          </DialogTitle>
          <DialogDescription>
            XML nfeProc, modelo 55, versão 4.00, ambiente de produção; até 20 arquivos de 2 MiB.{" "}
            {direction === "received" ? "O destinatário" : "O emitente"} deve ser a empresa
            selecionada ou uma filial ativa.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Label htmlFor="nfe-files">Arquivos XML</Label>
          <Input
            id="nfe-files"
            type="file"
            accept=".xml,text/xml,application/xml"
            multiple
            disabled={busy}
            onChange={select}
          />
          {selectionError && (
            <p role="alert" className="text-sm text-destructive">
              {selectionError}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Leitura documental; não consulta a SEFAZ nem valida assinatura digital. Cada arquivo é
            registrado em uma transação independente.
          </p>
          {files.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {results.length}/{files.length} processados
              </span>
              <Button disabled={busy} onClick={() => void submit()}>
                <FileUp className="size-4" />
                {busy ? "Importando…" : "Importar arquivos"}
              </Button>
            </div>
          )}
          {results.length > 0 && (
            <ul aria-live="polite" className="grid max-h-64 gap-2 overflow-y-auto">
              {results.map((r, i) => (
                <li key={i} className="rounded-md border p-3 text-sm">
                  <div className="break-all font-medium">{r.name}</div>
                  <p
                    className={r.outcome === "error" ? "text-destructive" : "text-muted-foreground"}
                  >
                    {r.message}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <Button variant="outline" disabled={busy} onClick={close}>
            Fechar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DocumentDetail({
  doc,
  close,
}: {
  readonly doc: FiscalDocument;
  readonly close: () => void;
}) {
  const items = useDocumentItems(doc.company_id, doc.id);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>
            NF-e {doc.number} · Série {doc.series}
          </DialogTitle>
          <DialogDescription>
            {doc.issuer_name} · {doc.issue_date.split("-").reverse().join("/")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="rounded-lg border p-3 text-xs">
            <div className="font-medium">Chave de acesso</div>
            <div className="break-all font-mono">{doc.access_key}</div>
            <div className="mt-2 font-medium">Integridade do XML armazenado (SHA-256)</div>
            <div className="break-all font-mono">{doc.source_sha256}</div>
            <div className="mt-2">
              CNPJ emitente: {doc.issuer_cnpj} · Destinatário:{" "}
              {doc.recipient_kind === "CPF" ? "Pessoa física (CPF protegido)" : doc.recipient_cnpj}
            </div>
            <div>
              Protocolo declarado: {doc.protocol} · cStat {doc.status_code} · CRT do emitente:{" "}
              {doc.issuer_crt ?? "Não registrado"}
            </div>
            <div>
              {doc.direction === "received" ? "Recebida" : "Emitida"} · tpNF (emitente):{" "}
              {doc.operation_type === "1"
                ? "Saída"
                : doc.operation_type === "0"
                  ? "Entrada"
                  : "Não registrado"}
            </div>
            <p className="mt-2 text-muted-foreground">
              Evidência documental ainda não verificada perante a SEFAZ.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="vNF declarado" value={doc.invoice_total} />
            <Metric label="vNFTot (RTC)" value={doc.invoice_total_rtc} />
            <Metric label="Produtos" value={doc.product_total} />
            <Metric label="Frete" value={doc.freight} />
            <Metric label="Desconto declarado" value={doc.discount} />
            {TAX_FIELDS.map(([field, label]) => (
              <Metric key={field} label={label + " declarado"} value={doc[field]} />
            ))}
          </div>
          {doc.direction === "received" && (
            <AgneSupplierComparison companyId={doc.company_id} cnpj={doc.issuer_cnpj} />
          )}
          {doc.direction === "issued" && items.data && (
            <AgneNfeComparison companyId={doc.company_id} items={items.data} />
          )}
          <h3 className="font-medium">Itens da NF-e ({doc.item_count})</h3>
          <p className="text-xs text-muted-foreground">
            Crédito ICMS SN: valores declarados pelo emitente, sem validação do direito ao
            aproveitamento.
          </p>
          {items.isPending ? (
            <EmptyState>Carregando itens…</EmptyState>
          ) : items.error ? (
            <FiscalError error={items.error} retry={() => void items.refetch()} />
          ) : (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Descrição / código do emitente</TableHead>
                    <TableHead>NCM / CEST</TableHead>
                    <TableHead>CFOP</TableHead>
                    <TableHead>CST / CSOSN e origem</TableHead>
                    <TableHead>CST PIS/COFINS</TableHead>
                    <TableHead>IBS/CBS</TableHead>
                    <TableHead>Qtd.</TableHead>
                    <TableHead className="text-right">vProd / desconto</TableHead>
                    <TableHead className="text-right">Crédito ICMS SN declarado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.data?.map((item) => (
                    <TableRow key={item.line}>
                      <TableCell>{item.line}</TableCell>
                      <TableCell>
                        <div>{item.description}</div>
                        <div className="text-xs text-muted-foreground">{item.supplier_code}</div>
                      </TableCell>
                      <TableCell>
                        {item.ncm}
                        <div className="text-xs">{item.cest ?? "—"}</div>
                      </TableCell>
                      <TableCell>{item.cfop}</TableCell>
                      <TableCell>
                        {item.icms_code ?? "—"}
                        <div className="text-xs text-muted-foreground">
                          Origem: {item.icms_origin ?? "—"}
                        </div>
                      </TableCell>
                      <TableCell>
                        {item.pis_code ?? "—"} / {item.cofins_code ?? "—"}
                      </TableCell>
                      <TableCell>
                        {item.ibs_cbs_code ?? "—"}
                        <div className="text-xs">{item.tax_class ?? "—"}</div>
                        <div className="text-xs text-muted-foreground whitespace-nowrap">
                          BC: {formatBRL(item.rtc_base)}
                        </div>
                        <div className="text-xs whitespace-nowrap">
                          IBS: {formatBRL(item.rtc_ibs)}
                        </div>
                        <div className="text-xs whitespace-nowrap">
                          CBS: {formatBRL(item.rtc_cbs)}
                        </div>
                      </TableCell>
                      <TableCell>
                        {item.quantity} {item.unit}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div>{formatBRL(item.product_total)}</div>
                        <div className="text-xs text-muted-foreground">
                          {formatBRL(item.product_discount)}
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div>{formatBRL(item.sn_credit_amount)}</div>
                        <div className="text-xs text-muted-foreground">
                          {item.sn_credit_rate === null
                            ? "—"
                            : item.sn_credit_rate.toLocaleString("pt-BR", {
                                maximumFractionDigits: 4,
                              }) + "%"}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Metric({ label, value }: { readonly label: string; readonly value: number | null }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-semibold tabular-nums">{formatBRL(value)}</p>
    </div>
  );
}

export function DocumentsPanel({
  companyId,
  canImport,
}: {
  readonly companyId: string;
  readonly canImport: boolean;
}) {
  const [period, setPeriod] = useState(currentPeriod);
  const [direction, setDirection] = useState<FiscalDirection>("received");
  const [page, setPage] = useState(0);
  const [showImport, setShowImport] = useState(false);
  const [detail, setDetail] = useState<FiscalDocument | null>(null);
  const list = useDocuments(companyId, page, period, direction);
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <DirectionField
          value={direction}
          onChange={(value) => {
            setDirection(value);
            setPage(0);
          }}
        />
        <PeriodField
          value={period}
          onChange={(value) => {
            setPeriod(value);
            setPage(0);
          }}
        />
        {canImport && (
          <Button onClick={() => setShowImport(true)}>
            <FileUp className="size-4" /> Importar XML
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Documentos {direction === "received" ? "recebidos" : "emitidos"} com protocolo declarado no
        XML. Não equivalem à validação de autorização ou apuração de créditos.
      </p>
      {list.isPending ? (
        <EmptyState>Carregando documentos…</EmptyState>
      ) : list.error ? (
        <FiscalError error={list.error} retry={() => void list.refetch()} />
      ) : (
        <>
          {list.data?.rows.length ? (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Emissão</TableHead>
                    <TableHead>NF-e / Série</TableHead>
                    <TableHead>{direction === "received" ? "Emitente" : "Destinatário"}</TableHead>
                    <TableHead>Itens</TableHead>
                    <TableHead className="text-right">vNF declarado</TableHead>
                    <TableHead>Conferência</TableHead>
                    <TableHead>Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data.rows.map((doc) => (
                    <TableRow key={doc.id}>
                      <TableCell className="whitespace-nowrap">
                        {doc.issue_date.split("-").reverse().join("/")}
                      </TableCell>
                      <TableCell>
                        {doc.number} / {doc.series}
                      </TableCell>
                      <TableCell>
                        {doc.direction === "received" ? (
                          <>
                            {doc.issuer_name}
                            <div className="text-xs text-muted-foreground">{doc.issuer_cnpj}</div>
                          </>
                        ) : doc.recipient_kind === "CPF" ? (
                          "Pessoa física"
                        ) : (
                          doc.recipient_cnpj
                        )}
                      </TableCell>
                      <TableCell>{doc.item_count}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {formatBRL(doc.invoice_total)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">Documental</Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDetail(doc)}
                          aria-label={`Ver NF-e ${doc.number}`}
                        >
                          <FileText className="size-4" /> Ver
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState>
              Nenhuma NF-e {direction === "received" ? "recebida" : "emitida"} nesta competência.
            </EmptyState>
          )}
          <Pages page={page} count={list.data?.count ?? 0} setPage={setPage} />
        </>
      )}
      {showImport && (
        <ImportDialog
          companyId={companyId}
          direction={direction}
          close={() => setShowImport(false)}
        />
      )}
      {detail && <DocumentDetail doc={detail} close={() => setDetail(null)} />}
    </section>
  );
}
