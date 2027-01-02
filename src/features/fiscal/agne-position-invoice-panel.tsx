import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePositionInvoiceEvidence } from "./use-agne-position";
import type { InvoiceEvidenceInput } from "./agne-position-service";
import { FiscalError } from "./fiscal-ui";
import { SupplierLinksPanel } from "./supplier-links-panel";

const isoDayAfter = (s: string) =>
  new Date(Date.parse(s + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
const money = (v: string | number) =>
  Number(v).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 4,
  });
export function PositionInvoiceEvidencePanel({
  companyId,
  positionId,
  positionDate,
  product,
  canReview,
  close,
}: {
  companyId: string;
  positionId: string;
  positionDate: string;
  product: { sku: string; description: string; unit: string; unit_value: number };
  canReview: boolean;
  close: () => void;
}) {
  const [issuer, setIssuer] = useState(""),
    [code, setCode] = useState(""),
    [cfop, setCfop] = useState(""),
    [start, setStart] = useState(isoDayAfter(positionDate)),
    [end, setEnd] = useState(isoDayAfter(positionDate)),
    [confirmed, setConfirmed] = useState(false),
    [input, setInput] = useState<InvoiceEvidenceInput | null>(null);
  const result = usePositionInvoiceEvidence(companyId, positionId, product.sku, input);
  const valid =
    /^\d{14}$/.test(issuer.replace(/\D/g, "")) &&
    !!code.trim() &&
    /^\d{4}$/.test(cfop) &&
    start > positionDate &&
    end >= start &&
    (Date.parse(end) - Date.parse(start)) / 86400000 <= 365 &&
    confirmed;
  function change() {
    setInput(null);
    setConfirmed(false);
  }
  return (
    <section className="rounded-lg border bg-card p-3 grid gap-3 text-sm">
      <div className="flex justify-between items-start gap-3">
        <div>
          <h3 className="font-medium">Evidências de aquisição nos XMLs</h3>
          <p>
            {product.sku} · {product.description} · {product.unit} · Referência do PDF:{" "}
            {money(product.unit_value)}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={close}>
          Fechar
        </Button>
      </div>
      <p className="text-muted-foreground">
        Informe o CNPJ emissor, o código externo do fornecedor e o CFOP efetivamente observado no
        XML. Somente itens recebidos de NF-e de saída do fornecedor, com unidade equivalente, e
        emitidos após a posição serão considerados. Não há correspondência automática nem conversão
        de unidade.
      </p>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            setInput({ issuer: issuer.replace(/\D/g, ""), code: code.trim(), cfop, start, end });
        }}
      >
        <div className="grid sm:grid-cols-3 gap-2">
          <div>
            <Label htmlFor="evidence-issuer">CNPJ do fornecedor</Label>
            <Input
              id="evidence-issuer"
              value={issuer}
              maxLength={18}
              onChange={(e) => {
                change();
                setIssuer(e.target.value);
              }}
              required
            />
          </div>
          <div>
            <Label htmlFor="evidence-code">Código no XML (cProd)</Label>
            <Input
              id="evidence-code"
              value={code}
              maxLength={60}
              onChange={(e) => {
                change();
                setCode(e.target.value);
              }}
              required
            />
          </div>
          <div>
            <Label htmlFor="evidence-cfop">CFOP do item no XML</Label>
            <Input
              id="evidence-cfop"
              value={cfop}
              maxLength={4}
              onChange={(e) => {
                change();
                setCfop(e.target.value);
              }}
              required
            />
          </div>
          <div>
            <Label htmlFor="evidence-start">Início</Label>
            <Input
              id="evidence-start"
              type="date"
              value={start}
              min={isoDayAfter(positionDate)}
              onChange={(e) => {
                change();
                setStart(e.target.value);
              }}
              required
            />
          </div>
          <div>
            <Label htmlFor="evidence-end">Fim</Label>
            <Input
              id="evidence-end"
              type="date"
              value={end}
              min={start}
              onChange={(e) => {
                change();
                setEnd(e.target.value);
              }}
              required
            />
          </div>
        </div>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => {
              setConfirmed(e.target.checked);
              setInput(null);
            }}
          />
          Confirmo que este código e unidade do fornecedor equivalem a este produto AGNE e que o
          CFOP selecionado é relevante à aquisição.
        </label>
        <Button disabled={!valid || result.isFetching} type="submit" className="w-fit">
          Consultar XMLs
        </Button>
      </form>
      {input &&
        (result.isError ? (
          <FiscalError error={result.error} retry={() => void result.refetch()} />
        ) : result.isPending ? (
          <p>Consultando…</p>
        ) : result.data.lines === 0 ? (
          <p>
            Nenhum item de XML compatível encontrado. Ausência de dados não significa ausência de
            compra.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                ["NF-e / itens", result.data.documents + " / " + result.data.lines],
                ["Quantidade", Number(result.data.quantity).toLocaleString("pt-BR")],
                ["Valor bruto dos itens", money(result.data.gross_value)],
                [
                  "Preço bruto ponderado",
                  result.data.gross_weighted_price === null
                    ? "—"
                    : money(result.data.gross_weighted_price),
                ],
              ].map(([k, v]) => (
                <div key={k} className="rounded border p-2">
                  <p className="text-muted-foreground">{k}</p>
                  <p className="font-semibold">{v}</p>
                </div>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["2026 a 28/02/2027 — destaques de teste", result.data.rtc_test],
                  ["01/03 a 31/12/2027 — destaques documentais", result.data.rtc_2027],
                ] as const
              ).map(([label, rtc]) => (
                <div key={label} className="rounded border p-2">
                  <p className="font-medium">{label}</p>
                  <p>
                    IBS: {rtc.ibs === null ? "—" : money(rtc.ibs)} · {rtc.ibs_items}/{rtc.items}{" "}
                    itens
                  </p>
                  <p>
                    CBS: {rtc.cbs === null ? "—" : money(rtc.cbs)} · {rtc.cbs_items}/{rtc.items}{" "}
                    itens
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Valores do grupo regular informado; não são créditos apurados.
                  </p>
                </div>
              ))}
            </div>
            <p className="text-muted-foreground">
              Base parcial dos XMLs importados. Preço bruto ponderado = valor de produtos /
              quantidade; não inclui cálculo de frete, tributos recuperáveis, descontos, devoluções,
              eventos de cancelamento ou custo médio móvel. A confirmação de equivalência não é
              salva.
            </p>
          </>
        ))}
      <SupplierLinksPanel
        companyId={companyId}
        positionId={positionId}
        positionDate={positionDate}
        sku={product.sku}
        unit={product.unit}
        description={product.description}
        canReview={canReview}
        input={input && result.isSuccess && result.data.lines > 0 ? input : null}
      />
    </section>
  );
}
