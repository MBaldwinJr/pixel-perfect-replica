import { useState } from "react";
import { Plus, Trash2, Scale, AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { formatBRL } from "@/domain/fiscal-schema";
import {
  centsText,
  rankQuotes,
  rtcPeriod,
  RTC_REGIMES,
  RTC_RULE_VERSION,
  RTC_SOURCES,
  type PurchaseQuote,
  type RtcRegime,
} from "@/domain/rtc-purchases";

const blank = (): PurchaseQuote => ({
  name: "",
  regime: "unknown",
  payable: "",
  freightOutside: "0",
  extrasOutside: "0",
  ibs: "",
  cbs: "",
  otherCredits: "",
  reviewed: false,
});
const money = (v: bigint | null) => formatBRL(v === null ? null : centsText(v));
const control = "h-9 rounded-md border bg-background px-3 text-sm w-full";
export function PurchaseSimulatorPanel() {
  const [date, setDate] = useState("2027-03-01");
  const [sku, setSku] = useState("");
  const [lot, setLot] = useState("");
  const [comparable, setComparable] = useState(false);
  const [buyerRegular, setBuyerRegular] = useState(false);
  const [quotes, setQuotes] = useState([
    { id: 1, ...blank() },
    { id: 2, ...blank() },
  ]);
  const [nextId, setNextId] = useState(3);
  const period = rtcPeriod(date);
  const ready = comparable && !!sku.trim() && !!lot.trim() && period !== "unsupported";
  const result = rankQuotes(quotes, date, ready, buyerRegular);
  const update = (index: number, patch: Partial<PurchaseQuote>) => {
    setQuotes((old) => old.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };
  return (
    <section className="grid gap-5">
      <div className="flex gap-3 rounded-lg border bg-card p-4 text-sm">
        <Scale className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div>
          <h2 className="font-semibold">Comparação por custo líquido estimado</h2>
          <p className="mt-1 text-muted-foreground">
            Compare cotações do mesmo SKU, lote e condições de entrega. Informe o total realmente a
            pagar, já com tributos e descontos incluídos, e apenas os custos pagos separadamente.
            Não é apuração fiscal, nem autorização de crédito.
          </p>
        </div>
      </div>
      <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-3">
        <div className="grid gap-1">
          <Label htmlFor="rtc-date">Data prevista da operação</Label>
          <Input
            id="rtc-date"
            type="date"
            min="2027-01-01"
            max="2027-12-31"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setBuyerRegular(false);
              setQuotes((old) => old.map((q) => ({ ...q, reviewed: false })));
            }}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="rtc-sku">Produto / SKU AGNE</Label>
          <Input
            id="rtc-sku"
            value={sku}
            maxLength={120}
            onChange={(e) => {
              setSku(e.target.value);
              setComparable(false);
            }}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="rtc-lot">Lote e unidade (iguais)</Label>
          <Input
            id="rtc-lot"
            value={lot}
            placeholder="Ex.: 100 sacos de 50 kg"
            maxLength={120}
            onChange={(e) => {
              setLot(e.target.value);
              setComparable(false);
            }}
          />
        </div>
        <label className="flex gap-2 text-sm sm:col-span-3">
          <input
            type="checkbox"
            checked={comparable}
            onChange={(e) => setComparable(e.target.checked)}
          />{" "}
          Confirmo que todas as cotações são para produto, quantidade, unidade, prazo e condições
          comparáveis.
        </label>
        {period === "planned" && (
          <label className="flex gap-2 text-sm sm:col-span-3">
            <input
              type="checkbox"
              checked={buyerRegular}
              onChange={(e) => setBuyerRegular(e.target.checked)}
            />{" "}
            Considerar cenário com adquirente no regime regular IBS/CBS (confirmar com fiscal).
          </label>
        )}
        <p className="text-sm text-muted-foreground sm:col-span-3">
          {period === "test"
            ? "Janeiro e fevereiro de 2027: destaque de IBS/CBS em teste; não será abatido do custo. Outros créditos só mediante estimativa expressa."
            : period === "planned"
              ? "A partir de 01/03/2027: cenário condicionado à vigência e à validação fiscal dos valores informados. Não há alíquota automática."
              : "Informe uma data válida de 2027. Outras vigências não estão modeladas."}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {quotes.map((q, i) => {
          const row = result.rows[i]!;
          const change = (patch: Partial<PurchaseQuote>) => {
            update(i, { ...patch, reviewed: false });
            setComparable(false);
          };
          const fields = [
            ["payable", "Total a pagar ao fornecedor"],
            ["freightOutside", "Frete fora do total"],
            ["extrasOutside", "Outros custos fora do total"],
            ["ibs", "IBS estimado para crédito"],
            ["cbs", "CBS estimada para crédito"],
            ["otherCredits", "Outros créditos estimados"],
          ] as const;
          return (
            <div key={q.id} className="grid gap-3 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">Cotação {i + 1}</h3>
                {quotes.length > 2 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remover cotação ${i + 1}`}
                    onClick={() => {
                      setQuotes((old) => old.filter((_, idx) => idx !== i));
                      setComparable(false);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </div>
              <div className="grid gap-1">
                <Label htmlFor={`name-${q.id}`}>Fornecedor {i + 1} (nome / CNPJ)</Label>
                <Input
                  id={`name-${q.id}`}
                  value={q.name}
                  maxLength={180}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor={`regime-${q.id}`}>Regime IBS/CBS informado pelo fornecedor</Label>
                <select
                  id={`regime-${q.id}`}
                  className={control}
                  value={q.regime}
                  onChange={(e) => change({ regime: e.target.value as RtcRegime })}
                >
                  {Object.entries(RTC_REGIMES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              {q.regime === "simples_das" && (
                <p className="text-xs text-muted-foreground">
                  Informe apenas o montante equivalente ao devido no Simples, não a alíquota padrão
                  do regime regular.
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.map(([key, label]) => (
                  <div key={key} className="grid gap-1">
                    <Label htmlFor={`${key}-${q.id}`}>{label} (R$)</Label>
                    <Input
                      id={`${key}-${q.id}`}
                      inputMode="decimal"
                      value={q[key]}
                      maxLength={16}
                      disabled={period === "test" && (key === "ibs" || key === "cbs")}
                      onChange={(e) => change({ [key]: e.target.value })}
                      placeholder="0,00"
                    />
                  </div>
                ))}
              </div>
              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={q.reviewed}
                  onChange={(e) => update(i, { reviewed: e.target.checked })}
                />{" "}
                Confirmo que os valores são estimativas explícitas para este lote, sem dupla
                contagem, sujeitos à revisão fiscal (inclusive limites, documentação e
                extinção/dispensa legal do débito).
              </label>
              <div className="grid grid-cols-2 gap-2 border-t pt-3">
                <div>
                  <p className="text-xs text-muted-foreground">Desembolso total</p>
                  <p className="font-semibold tabular-nums">{money(row.cash)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Custo líquido condicional</p>
                  <p className="font-semibold tabular-nums">{money(row.potential)}</p>
                </div>
              </div>
              {row.credits && (
                <p className="text-xs text-muted-foreground">
                  Abatimentos considerados no cenário: IBS {money(row.credits.ibs)} · CBS{" "}
                  {money(row.credits.cbs)} · outros {money(row.credits.other)}.
                </p>
              )}
              {result.netSavings[i] !== null && result.netSavings[i] !== undefined && (
                <p className="text-xs text-muted-foreground">
                  {result.netSavings[i] === 0n
                    ? "Menor custo líquido no cenário."
                    : `${money(result.netSavings[i]!)} acima do menor custo líquido no cenário.`}
                </p>
              )}
              {row.reason && <p className="text-xs text-muted-foreground">{row.reason}</p>}
            </div>
          );
        })}
      </div>
      <Button
        variant="outline"
        className="w-fit"
        disabled={quotes.length >= 6}
        onClick={() => {
          setQuotes((old) => [...old, { id: nextId, ...blank() }]);
          setNextId((n) => n + 1);
          setComparable(false);
        }}
      >
        <Plus className="size-4" /> Adicionar cotação
      </Button>
      <div className="grid gap-3 rounded-lg border bg-card p-4">
        <h3 className="font-semibold">Resultado para o mesmo lote</h3>
        {!ready ? (
          <p className="text-sm text-muted-foreground">
            Preencha produto, lote, data e confirme a equivalência antes da comparação.
          </p>
        ) : (
          <>
            <p className="text-sm">
              <strong>Menor desembolso:</strong>{" "}
              {result.cashBest.length
                ? result.cashBest.map((i) => quotes[i]!.name).join(" / ")
                : "Cotações incompletas."}
            </p>
            <p className="text-sm">
              <strong>Menor custo líquido no cenário:</strong>{" "}
              {result.potentialBest.length
                ? result.potentialBest.map((i) => quotes[i]!.name).join(" / ")
                : "Créditos ou premissas ainda incompletos."}
            </p>
            {result.potentialBest.length > 0 &&
              result.cashBest.length > 0 &&
              !result.potentialBest.some((i) => result.cashBest.includes(i)) && (
                <p className="flex gap-2 text-sm">
                  <AlertTriangle className="size-4 shrink-0 text-warning" /> A escolha muda se os
                  créditos estimados forem confirmados. Considere também prazo de aproveitamento e
                  caixa.
                </p>
              )}
          </>
        )}
        <p className="text-xs text-muted-foreground">
          Sem cálculo de juros, prazo de recuperação, restrições especiais, ou aprovação de compra.
          Os créditos são entradas manuais; o simulador não determina se são legalmente
          aproveitáveis. A simulação não é salva.
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        Referências consultadas em {RTC_RULE_VERSION.split("-").reverse().join("/")}:{" "}
        <a className="underline" href={RTC_SOURCES.law} target="_blank" rel="noreferrer">
          LC 214/2025, arts. 47–49
        </a>{" "}
        ·{" "}
        <a className="underline" href={RTC_SOURCES.transition} target="_blank" rel="noreferrer">
          Cronograma RFB/CGIBS
        </a>{" "}
        ·{" "}
        <a className="underline" href={RTC_SOURCES.simples} target="_blank" rel="noreferrer">
          Simples Nacional
        </a>
        .
      </p>
    </section>
  );
}
