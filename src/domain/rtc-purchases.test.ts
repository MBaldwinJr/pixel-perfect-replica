import { describe, expect, it } from "vitest";
import {
  centsText,
  evaluateQuote,
  parseMoney,
  rankQuotes,
  rtcPeriod,
  type PurchaseQuote,
} from "./rtc-purchases";
const regular: PurchaseQuote = {
  name: "A",
  regime: "regular",
  payable: "1100",
  freightOutside: "0",
  extrasOutside: "0",
  ibs: "10",
  cbs: "100",
  otherCredits: "0",
  reviewed: true,
};
const simples: PurchaseQuote = {
  ...regular,
  name: "B",
  regime: "simples_das",
  payable: "1030",
  ibs: "2",
  cbs: "18",
};
describe("RTC purchase scenario", () => {
  it("versioned transition and actual calendar dates", () => {
    expect(rtcPeriod("2027-02-28")).toBe("test");
    expect(rtcPeriod("2027-03-01")).toBe("planned");
    expect(rtcPeriod("2027-02-29")).toBe("unsupported");
    expect(rtcPeriod("2028-01-01")).toBe("unsupported");
  });
  it("ranks equal lots by cash and conditional net separately", () => {
    const result = rankQuotes([regular, simples], "2027-03-01", true, true);
    expect(result.cashBest).toEqual([1]);
    expect(result.potentialBest).toEqual([0]);
    expect(result.rows.map((r) => r.potential)).toEqual([99000n, 101000n]);
  });
  it("requires an explicit regular buyer scenario before reducing cost for RTC", () => {
    expect(rankQuotes([regular, simples], "2027-03-01", true, false).potentialBest).toEqual([]);
    expect(rankQuotes([regular, simples], "2027-03-01", true, true).netSavings).toEqual([
      0n,
      2000n,
    ]);
  });
  it("never subtracts IBS/CBS test highlights", () => {
    const result = rankQuotes([regular, simples], "2027-02-28", true, true);
    expect(result.potentialBest).toEqual([1]);
    expect(result.rows[0]!.credits).toEqual({ ibs: 0n, cbs: 0n, other: 0n });
  });
  it("missing, unreviewed and unknown values block net rankings, not cash comparison", () => {
    for (const incomplete of [
      { ...regular, cbs: "" },
      { ...regular, reviewed: false },
      { ...regular, regime: "unknown" as const },
    ]) {
      const result = rankQuotes([incomplete, simples], "2027-03-01", true, true);
      expect(result.cashBest).toEqual([1]);
      expect(result.potentialBest).toEqual([]);
    }
  });
  it("rejects invalid values and excess credits", () => {
    for (const value of ["", "-1", "1e2", "1.000,00", "1.234", "Infinity"])
      expect(parseMoney(value)).toBeNull();
    expect(evaluateQuote({ ...regular, ibs: "2000" }, "2027-03-01", true).potential).toBeNull();
    expect(parseMoney("0,10")).toBe(10n);
    expect(centsText(123456789012345n)).toBe("1234567890123.45");
  });
  it("explicit equivalence, ties and complete cash quotes", () => {
    expect(
      rankQuotes([regular, { ...regular, name: "B" }], "2027-03-01", true, true).cashBest,
    ).toEqual([0, 1]);
    expect(rankQuotes([regular, simples], "2027-03-01", false, true).cashBest).toEqual([]);
    expect(
      rankQuotes([regular, { ...simples, payable: "" }], "2027-03-01", true, true).cashBest,
    ).toEqual([]);
  });
  it("includes only external costs; explicitly separate other assumed credits", () => {
    expect(
      evaluateQuote(
        { ...regular, freightOutside: "30", extrasOutside: "10", otherCredits: "5" },
        "2027-03-01",
        true,
      ),
    ).toMatchObject({
      cash: 114000n,
      potential: 102500n,
      credits: { ibs: 1000n, cbs: 10000n, other: 500n },
    });
  });
});
