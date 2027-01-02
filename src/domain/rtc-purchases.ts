// Versioned managerial scenario, not a tax calculation or tax-credit ledger.
// RFB/CGIBS communiqué of December 2026: testing until 28 Feb 2027.
// LC 214/2025 arts. 47–49 (as amended), consulted 02 Jan 2027.
export const RTC_RULE_VERSION = "2027-01-02";
export const RTC_2027_EFFECTIVE = "2027-03-01";
export const RTC_SOURCES = {
  transition:
    "https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/comunicado-conjunto-receita-federal-do-brasil-2013-rfb-e-comite-gestor-do-ibs-2013-cgibs/",
  simples:
    "https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/simples-nacional-mudancas-na-tributacao-decorrentes-da-reforma-tributaria-ficam-para-marco-de-2027/",
  law: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214compilado.htm",
} as const;

export const RTC_REGIMES = {
  unknown: "Não confirmado",
  regular: "Regime regular IBS/CBS",
  simples_das: "Simples Nacional — IBS/CBS no DAS",
  simples_regular: "Simples Nacional — IBS/CBS no regime regular",
  other: "Especial / fora do escopo",
} as const;
export type RtcRegime = keyof typeof RTC_REGIMES;

export function rtcPeriod(date: string): "test" | "planned" | "unsupported" {
  if (!/^2027-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) return "unsupported";
  const d = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== date) return "unsupported";
  return date < RTC_2027_EFFECTIVE ? "test" : "planned";
}

export type PurchaseQuote = {
  name: string;
  regime: RtcRegime;
  payable: string;
  freightOutside: string;
  extrasOutside: string;
  ibs: string;
  cbs: string;
  otherCredits: string;
  // Manual scope/amount confirmation, never legal approval.
  reviewed: boolean;
};

// Currency fields use plain decimal dot or comma, never grouping separators or exponents.
// Integer cents throughout to prevent floating-point ranking errors.
export function parseMoney(value: string): bigint | null {
  const match = /^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}
export function centsText(amount: bigint): string {
  const sign = amount < 0n ? "-" : "";
  const abs = amount < 0n ? -amount : amount;
  return sign + abs / 100n + "." + String(abs % 100n).padStart(2, "0");
}

export function evaluateQuote(quote: PurchaseQuote, date: string, buyerRegular: boolean) {
  const period = rtcPeriod(date);
  const payable = parseMoney(quote.payable);
  const freight = parseMoney(quote.freightOutside);
  const extra = parseMoney(quote.extrasOutside);
  if (!quote.name.trim() || payable === null || payable <= 0n || freight === null || extra === null)
    return {
      cash: null,
      potential: null,
      credits: null,
      reason: "Informe fornecedor e valores completos.",
    } as const;
  const cash = payable + freight + extra;
  if (period === "unsupported")
    return {
      cash,
      potential: null,
      credits: null,
      reason: "Data fora da regra de simulação de 2027.",
    } as const;

  if (!quote.reviewed)
    return {
      cash,
      potential: null,
      credits: null,
      reason: "Confirme as premissas de crédito e equivalência.",
    } as const;
  const other = parseMoney(quote.otherCredits);
  if (other === null)
    return {
      cash,
      potential: null,
      credits: null,
      reason: "Informe outros créditos estimados, inclusive zero.",
    } as const;
  // Test highlights are not deducted, even if values were entered before changing date.
  const ibs = period === "test" ? 0n : parseMoney(quote.ibs);
  const cbs = period === "test" ? 0n : parseMoney(quote.cbs);
  if (period === "planned" && !buyerRegular)
    return {
      cash,
      potential: null,
      credits: null,
      reason: "Confirme o enquadramento do adquirente no regime regular IBS/CBS.",
    } as const;
  if (period === "planned" && (quote.regime === "unknown" || quote.regime === "other"))
    return {
      cash,
      potential: null,
      credits: null,
      reason: "Regime IBS/CBS não confirmado ou fora do escopo.",
    } as const;
  if (ibs === null || cbs === null)
    return {
      cash,
      potential: null,
      credits: null,
      reason: "Informe IBS e CBS estimados separadamente, inclusive zero.",
    } as const;
  if (ibs + cbs + other > cash)
    return {
      cash,
      potential: null,
      credits: null,
      reason: "Créditos estimados superam o desembolso.",
    } as const;
  return {
    cash,
    potential: cash - ibs - cbs - other,
    credits: { ibs, cbs, other },
    reason: null,
  } as const;
}

export function rankQuotes(
  quotes: readonly PurchaseQuote[],
  date: string,
  comparable: boolean,
  buyerRegular: boolean,
) {
  const rows = quotes.map((quote, index) => ({
    index,
    ...evaluateQuote(quote, date, buyerRegular),
  }));
  const rank = (key: "cash" | "potential") => {
    // Unknown is never zero and never silently excluded from a comparative recommendation.
    if (!comparable || rows.length < 2 || rows.some((r) => r[key] === null)) return [];
    const sorted = [...rows].sort((a, b) => (a[key]! < b[key]! ? -1 : a[key]! > b[key]! ? 1 : 0));
    const best = sorted[0]![key];
    return sorted.filter((r) => r[key] === best).map((r) => r.index);
  };
  const cashBest = rank("cash");
  const potentialBest = rank("potential");
  const bestNet = potentialBest.length ? rows[potentialBest[0]!]!.potential : null;
  return {
    rows,
    cashBest,
    potentialBest,
    netSavings: rows.map((r) =>
      bestNet === null || r.potential === null ? null : r.potential - bestNet,
    ),
  };
}
