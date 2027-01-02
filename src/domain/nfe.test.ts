import { describe, it, expect } from "vitest";
import { parseIncomingNfe, parseNfe } from "./nfe";
import {
  formatBRL,
  isFiscalCnpj,
  isNfeAccessKey,
  productSchema,
  supplierSchema,
} from "./fiscal-schema";

// Synthetic NF-e fixture; no signature, no real fiscal document or taxpayer data.
function digit(value: string): number {
  const weighted = [...value]
    .reverse()
    .reduce((sum, c, index) => sum + (c.charCodeAt(0) - 48) * (2 + (index % 8)), 0);
  return weighted % 11 < 2 ? 0 : 11 - (weighted % 11);
}
const issuer = "11222333000181";
const recipient = "12345678000195";
const base = "432612" + issuer + "55001000000001112345678";
const key = base + digit(base);
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${key}" versao="4.00">
<ide><cUF>43</cUF><cNF>12345678</cNF><mod>55</mod><serie>1</serie><nNF>1</nNF><dhEmi>2026-12-01T10:10:00-03:00</dhEmi><tpNF>1</tpNF><tpEmis>1</tpEmis><cDV>${key.at(-1)}</cDV><tpAmb>1</tpAmb></ide>
<emit><CNPJ>${issuer}</CNPJ><xNome>Fornecedor fictício &amp; Cia</xNome></emit>
<dest><CNPJ>${recipient}</CNPJ></dest>
<det nItem="1"><prod><cProd>ABC</cProd><xProd>Cimento fictício</xProd><NCM>25232910</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>10.1500000000</vUnCom><vProd>20.30</vProd></prod><imposto><ICMS><ICMS00><CST>00</CST></ICMS00></ICMS><PIS><PISAliq><CST>01</CST></PISAliq></PIS><COFINS><COFINSAliq><CST>01</CST></COFINSAliq></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></IBSCBS></imposto></det>
<total><ICMSTot><vProd>20.30</vProd><vNF>20.30</vNF><vICMS>0.00</vICMS><vPIS>0.12</vPIS></ICMSTot><IBSCBSTot><gIBS><vIBS>0.10</vIBS></gIBS><gCBS><vCBS>0.20</vCBS></gCBS></IBSCBSTot><vNFTot>20.60</vNFTot></total>
</infNFe></NFe><protNFe><infProt><tpAmb>1</tpAmb><chNFe>${key}</chNFe><nProt>123456789012345</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>`;

describe("fiscal identity and exact display", () => {
  it("accepts numeric and alphanumeric CNPJ check digits", () => {
    expect(isFiscalCnpj("11.222.333/0001-81")).toBe(true);
    const prefix = "12ABC34501DE";
    const first = digit(prefix);
    const alpha = prefix + first + digit(prefix + first);
    expect(isFiscalCnpj(alpha)).toBe(true);
    expect(isFiscalCnpj(alpha.slice(0, -1) + ((Number(alpha.at(-1)) + 1) % 10))).toBe(false);
    expect(isFiscalCnpj("11111111111111")).toBe(false);
    expect(isNfeAccessKey(key)).toBe(true);
  });
  it("normalizes supplier and unclassified product data", () => {
    expect(
      supplierSchema.parse({
        cnpj: "11.222.333/0001-81",
        legal_name: " Fornecedor ",
        trade_name: "",
        state: "RS",
        active: true,
      }).cnpj,
    ).toBe(issuer);
    const product = {
      sku: " A ",
      description: "Produto teste",
      unit: "un",
      ncm: "",
      cest: "",
      active: true,
    };
    expect(productSchema.parse(product)).toMatchObject({
      sku: "A",
      unit: "UN",
      ncm: null,
      cest: null,
    });
    expect(productSchema.safeParse({ ...product, ncm: "123" }).success).toBe(false);
    expect(productSchema.safeParse({ ...product, cest: "123" }).success).toBe(false);
  });
  it("preserves missing values and exact cents including large sums", () => {
    expect(formatBRL(null)).toBe("—");
    expect(formatBRL("0.00")).toBe("R$ 0,00");
    expect(formatBRL("999999999999999999.99")).toBe("R$ 999.999.999.999.999.999,99");
  });
});
describe("NF-e documentary parser", () => {
  it("extracts only declared decimal strings, RTC fields and item classification", () => {
    const parsed = parseIncomingNfe(xml);
    expect(parsed).toMatchObject({
      access_key: key,
      issuer_name: "Fornecedor fictício & Cia",
      issue_date: "2026-12-01",
      invoice_total: "20.30",
      invoice_total_rtc: "20.60",
      icms: "0.00",
      pis: "0.12",
      cofins: null,
      ibs: "0.10",
      cbs: "0.20",
    });
    expect(parsed.items[0]).toMatchObject({
      line: 1,
      quantity: "2.0000",
      unit_price: "10.1500000000",
      ncm: "25232910",
      icms_code: "00",
      tax_class: "000001",
    });
  });
  it("reads regular IBS/CBS item values, preserves zero and absence and rejects malformed amounts", () => {
    const absent = parseIncomingNfe(xml).items[0];
    expect(absent).toMatchObject({ rtc_base: null, rtc_ibs: null, rtc_cbs: null });
    const itemXml = xml.replace(
      "</IBSCBS>",
      "<gIBSCBS><vBC>20.30</vBC><vIBS>0.00</vIBS><gCBS><vCBS>0.20</vCBS></gCBS></gIBSCBS></IBSCBS>",
    );
    expect(parseIncomingNfe(itemXml).items[0]).toMatchObject({
      rtc_base: "20.30",
      rtc_ibs: "0.00",
      rtc_cbs: "0.20",
    });
    expect(() =>
      parseIncomingNfe(itemXml.replace("<vIBS>0.00</vIBS>", "<vIBS>-1</vIBS>")),
    ).toThrow();
    expect(() =>
      parseIncomingNfe(itemXml.replace("<vIBS>0.00</vIBS>", "<vIBS>0.00</vIBS><vIBS>1.00</vIBS>")),
    ).toThrow();
    const special = xml.replace(
      "</IBSCBS>",
      "<gTransfCred><vIBS>1.00</vIBS><vCBS>2.00</vCBS></gTransfCred></IBSCBS>",
    );
    expect(parseIncomingNfe(special).items[0]).toMatchObject({ rtc_ibs: null, rtc_cbs: null });
  });
  it("supports namespace prefixes, preserving semantic fields", () => {
    const prefixed = xml
      .replace(
        'xmlns="http://www.portalfiscal.inf.br/nfe"',
        'xmlns:n="http://www.portalfiscal.inf.br/nfe"',
      )
      .replace(/<(\/?)([A-Za-z][A-Za-z0-9]*)(?=[\s>])/g, "<$1n:$2");
    expect(parseIncomingNfe(prefixed).access_key).toBe(key);
  });
  it.each([
    [
      "wrong namespace",
      xml.replace("http://www.portalfiscal.inf.br/nfe", "https://example.invalid"),
    ],
    ["wrong protocol", xml.replace("<chNFe>" + key, "<chNFe>" + key.slice(0, -1) + "9")],
    ["homologation", xml.replaceAll("<tpAmb>1", "<tpAmb>2")],
    ["NFC-e", xml.replace("<mod>55", "<mod>65")],
    ["denied status", xml.replace("<cStat>100", "<cStat>101")],
    ["incorrect number", xml.replace("<nNF>1", "<nNF>2")],
    ["invalid amount", xml.replace("<vNF>20.30", "<vNF>1e9")],
    ["invalid date", xml.replace("2026-12-01", "2026-02-30")],
    ["duplicate field", xml.replace("<vNF>20.30</vNF>", "<vNF>20.30</vNF><vNF>99.00</vNF>")],
    [
      "duplicate item",
      xml.replace("</det>", "</det>" + xml.slice(xml.indexOf("<det"), xml.indexOf("</det>") + 6)),
    ],
    [
      "DTD",
      xml.replace(
        "<nfeProc",
        '<!DOCTYPE nfeProc [<!ENTITY external SYSTEM "file:///etc/passwd">]><nfeProc',
      ),
    ],
    ["oversize", xml + " ".repeat(2 * 1024 * 1024)],
    ["malformed", xml.slice(0, -10)],
  ])("rejects %s", (_name, input) => {
    expect(() => parseIncomingNfe(input)).toThrow();
  });
  it("does not turn absent RTC groups into zero", () => {
    const parsed = parseIncomingNfe(
      xml.replace(/<IBSCBSTot>.*?<\/IBSCBSTot>/, "").replace("<vNFTot>20.60</vNFTot>", ""),
    );
    expect(parsed.ibs).toBeNull();
    expect(parsed.invoice_total_rtc).toBeNull();
  });
});

describe("issued NF-e classification and personal data minimization", () => {
  const cpfXml = xml.replace(`<CNPJ>${recipient}</CNPJ>`, "<CPF>52998224725</CPF>");
  it("supports issued NF-e to a natural person without copying CPF into the payload", () => {
    const parsed = parseNfe(cpfXml, "issued");
    expect(parsed).toMatchObject({
      direction: "issued",
      recipient_kind: "CPF",
      recipient_cnpj: null,
      operation_type: "1",
    });
    expect(JSON.stringify(parsed)).not.toContain("52998224725");
  });
  it("does not treat tpNF as tenant direction", () => {
    expect(parseNfe(xml.replace("<tpNF>1", "<tpNF>0"), "issued")).toMatchObject({
      direction: "issued",
      operation_type: "0",
    });
    expect(parseNfe(xml, "received")).toMatchObject({
      direction: "received",
      operation_type: "1",
      recipient_kind: "CNPJ",
    });
  });
  it("rejects CPF for received documents, invalid CPF, mixed identity, and invalid tpNF", () => {
    expect(() => parseNfe(cpfXml, "received")).toThrow();
    expect(() => parseNfe(cpfXml.replace("52998224725", "52998224726"), "issued")).toThrow();
    expect(() =>
      parseNfe(cpfXml.replace("</CPF>", "</CPF><CNPJ>12345678000195</CNPJ>"), "issued"),
    ).toThrow();
    expect(() => parseNfe(xml.replace("<tpNF>1", "<tpNF>2"), "issued")).toThrow();
  });
});

describe("declared Simples Nacional ICMS credit evidence", () => {
  const snXml = xml
    .replace("</emit>", "<CRT>1</CRT></emit>")
    .replace(
      "<ICMS00><CST>00</CST></ICMS00>",
      "<ICMSSN101><orig>0</orig><CSOSN>101</CSOSN><pCredSN>2.5000</pCredSN><vCredICMSSN>0.45</vCredICMSSN></ICMSSN101>",
    )
    .replace("<vProd>20.30</vProd></prod>", "<vProd>20.30</vProd><vDesc>1.20</vDesc></prod>");
  it("captures declared issuer CRT, item origin, discount, rate and amount separately from total ICMS", () => {
    const result = parseIncomingNfe(snXml);
    expect(result).toMatchObject({ issuer_crt: "1", icms: "0.00" });
    expect(result.items[0]).toMatchObject({
      icms_code: "101",
      icms_origin: "0",
      product_discount: "1.20",
      sn_credit_rate: "2.5000",
      sn_credit_amount: "0.45",
    });
  });
  it("distinguishes declared zero from absence without estimating credit", () => {
    expect(parseIncomingNfe(snXml.replace("0.45", "0.00")).items[0]?.sn_credit_amount).toBe("0.00");
    expect(parseIncomingNfe(xml).items[0]).toMatchObject({
      product_discount: null,
      sn_credit_rate: null,
      sn_credit_amount: null,
    });
    expect(parseIncomingNfe(xml).issuer_crt).toBeNull();
  });
  it("rejects invalid percentage, negative amount or unsupported CRT", () => {
    expect(() => parseIncomingNfe(snXml.replace("2.5000", "101.0000"))).toThrow();
    expect(() => parseIncomingNfe(snXml.replace("0.45", "-1.00"))).toThrow();
    expect(() => parseIncomingNfe(snXml.replace("<CRT>1", "<CRT>9"))).toThrow();
  });
});
