import { SaxesParser } from "saxes";
import { z } from "zod";
import {
  isFiscalCnpj,
  isNfeAccessKey,
  MAX_NFE_BYTES,
  MAX_NFE_ITEMS,
  type FiscalDirection,
} from "./fiscal-schema";

const NS = "http://www.portalfiscal.inf.br/nfe";

type XmlNode = {
  name: string;
  uri: string;
  attrs: Record<string, string>;
  text: string;
  children: XmlNode[];
};

function fail(message: string): never {
  throw new Error(message);
}

// Strict, bounded XML parser. No DTD, external entities, network requests,
// permissive HTML parsing, or deep/unbounded recursion.
function readXml(xml: string): XmlNode {
  if (!xml || new TextEncoder().encode(xml).byteLength > MAX_NFE_BYTES)
    fail("XML vazio ou maior que 2 MiB.");
  const stack: XmlNode[] = [];
  let root: XmlNode | undefined;
  let nodes = 0;
  const parser = new SaxesParser({ xmlns: true });
  parser.on("doctype", () => fail("DTD e entidades externas não são permitidas."));
  parser.on("xmldecl", (decl) => {
    if (decl.encoding && !/^utf-8$/i.test(decl.encoding)) fail("Envie um XML UTF-8.");
  });
  parser.on("error", () => fail("XML inválido ou malformado."));
  parser.on("opentag", (tag) => {
    if (++nodes > 100000 || stack.length >= 64) fail("XML excede o limite de complexidade.");
    const node: XmlNode = {
      name: tag.local,
      uri: tag.uri,
      attrs: Object.fromEntries(
        Object.values(tag.attributes)
          .filter((a) => !a.uri)
          .map((a) => [a.local, a.value]),
      ),
      text: "",
      children: [],
    };
    if (stack.length) stack.at(-1)!.children.push(node);
    else if (!root) root = node;
    else fail("O arquivo contém mais de uma raiz.");
    stack.push(node);
  });
  const addText = (text: string) => {
    if (stack.length) stack.at(-1)!.text += text;
  };
  parser.on("text", addText);
  parser.on("cdata", addText);
  parser.on("closetag", () => {
    stack.pop();
  });
  parser.write(xml).close();
  if (!root) fail("XML sem conteúdo.");
  return root;
}

function children(parent: XmlNode | undefined, name: string): XmlNode[] {
  return parent?.children.filter((n) => n.uri === NS && n.name === name) ?? [];
}

function one(parent: XmlNode | undefined, name: string, required = true): XmlNode | undefined {
  const matches = children(parent, name);
  if (matches.length > 1 || (required && matches.length !== 1))
    fail(`Campo XML inválido: ${name}.`);
  return matches[0];
}

function val(parent: XmlNode | undefined, name: string, required = true): string | null {
  const n = one(parent, name, required);
  if (!n) return null;
  const value = n.text.trim();
  if (n.children.length || !value) fail(`Valor XML inválido: ${name}.`);
  return value;
}

function match(value: string | null, pattern: RegExp, name: string): string {
  if (value === null || !pattern.test(value)) fail(`Valor inválido: ${name}.`);
  return value;
}

function optMatch(value: string | null, pattern: RegExp, name: string): string | null {
  return value === null ? null : match(value, pattern, name);
}

function bounded(value: string | null, min: number, max: number, name: string): string {
  if (value === null || value.length < min || value.length > max) fail(`Valor inválido: ${name}.`);
  return value;
}

const amountPattern = /^\d{1,13}(?:\.\d{1,2})?$/;
const amount = (parent: XmlNode | undefined, name: string, required = false): string | null =>
  optMatch(val(parent, name, required), amountPattern, name);

function percentage(parent: XmlNode | undefined, name: string): string | null {
  const value = optMatch(val(parent, name, false), /^\d{1,3}(?:\.\d{1,4})?$/, name);
  if (value !== null && Number(value) > 100) fail(`Percentual inválido: ${name}.`);
  return value;
}

function taxVariant(parent: XmlNode | undefined, group: string): XmlNode | undefined {
  const node = one(parent, group, false);
  if (!node) return undefined;
  const variants = node.children.filter((n) => n.uri === NS);
  if (variants.length !== 1) fail(`Grupo tributário inválido: ${group}.`);
  return variants[0];
}

function parseItem(det: XmlNode) {
  const line = Number(match(det.attrs["nItem"] ?? null, /^\d{1,3}$/, "nItem"));
  if (line < 1 || line > MAX_NFE_ITEMS) fail("Número de item inválido.");
  const prod = one(det, "prod");
  const tax = one(det, "imposto");
  const icms = taxVariant(tax, "ICMS");
  const pis = taxVariant(tax, "PIS");
  const cofins = taxVariant(tax, "COFINS");
  const rtc = one(tax, "IBSCBS", false);
  // Only the regular RTC group. Special groups are not inferred or summed.
  const rtcRegular = one(rtc, "gIBSCBS", false);
  return {
    line,
    supplier_code: bounded(val(prod, "cProd"), 1, 60, "cProd"),
    description: bounded(val(prod, "xProd"), 1, 120, "xProd"),
    ncm: match(val(prod, "NCM"), /^(?:\d{8}|00)$/, "NCM"),
    cest: optMatch(val(prod, "CEST", false), /^\d{7}$/, "CEST"),
    cfop: match(val(prod, "CFOP"), /^\d{4}$/, "CFOP"),
    unit: bounded(val(prod, "uCom"), 1, 6, "uCom"),
    quantity: match(val(prod, "qCom"), /^\d{1,11}(?:\.\d{1,4})?$/, "qCom"),
    unit_price: match(val(prod, "vUnCom"), /^\d{1,11}(?:\.\d{1,10})?$/, "vUnCom"),
    product_total: amount(prod, "vProd", true)!,
    product_discount: amount(prod, "vDesc"),
    icms_origin: optMatch(val(icms, "orig", false), /^[0-8]$/, "orig ICMS"),
    sn_credit_rate: percentage(icms, "pCredSN"),
    sn_credit_amount: amount(icms, "vCredICMSSN"),
    icms_code: optMatch(
      val(icms, "CST", false) ?? val(icms, "CSOSN", false),
      /^\d{2,3}$/,
      "CST/CSOSN",
    ),
    pis_code: optMatch(val(pis, "CST", false), /^\d{2}$/, "CST PIS"),
    cofins_code: optMatch(val(cofins, "CST", false), /^\d{2}$/, "CST COFINS"),
    ibs_cbs_code: optMatch(val(rtc, "CST", false), /^\d{3}$/, "CST IBS/CBS"),
    tax_class: optMatch(val(rtc, "cClassTrib", false), /^\d{6}$/, "cClassTrib"),
    rtc_base: amount(rtcRegular, "vBC"),
    rtc_ibs: amount(rtcRegular, "vIBS"),
    rtc_cbs: amount(one(rtcRegular, "gCBS", false), "vCBS"),
  };
}

/** Extracts declared values only. Does NOT verify digital signatures, live
 * SEFAZ status, full XSD conformity, eligibility for credits or tax liability. */
export function parseNfe(xml: string, direction: FiscalDirection) {
  if (direction !== "received" && direction !== "issued") fail("Tipo de importação inválido.");
  const root = readXml(xml);
  if (root.uri !== NS || root.name !== "nfeProc" || root.attrs["versao"] !== "4.00")
    fail("Importe o XML processado de NF-e 4.00 (nfeProc).");
  const nfe = one(root, "NFe");
  const info = one(nfe, "infNFe")!;
  const prot = one(one(root, "protNFe"), "infProt");
  if (info.attrs["versao"] !== "4.00") fail("Versão de NF-e não suportada.");
  const accessKey = match(
    info.attrs["Id"] ?? null,
    /^NFe[0-9]{6}[A-Z0-9]{12}[0-9]{26}$/,
    "Id",
  ).slice(3);
  if (!isNfeAccessKey(accessKey) || val(prot, "chNFe") !== accessKey)
    fail("Chave de acesso ou protocolo inconsistente.");
  const statusCode = match(val(prot, "cStat"), /^(100|150)$/, "cStat");
  const protocol = match(val(prot, "nProt"), /^\d{15,17}$/, "nProt");
  const ide = one(info, "ide");
  if (val(ide, "mod") !== "55" || accessKey.slice(20, 22) !== "55")
    fail("Somente NF-e modelo 55 é suportada.");
  if (val(ide, "tpAmb") !== "1" || val(prot, "tpAmb") !== "1")
    fail("XML de homologação não pode compor a base fiscal.");
  const issuer = one(info, "emit");
  const recipient = one(info, "dest");
  const issuerCnpj = match(val(issuer, "CNPJ"), /^[A-Z0-9]{12}\d{2}$/, "CNPJ emitente");
  const recipientCnpj = optMatch(
    val(recipient, "CNPJ", false),
    /^[A-Z0-9]{12}\d{2}$/,
    "CNPJ destinatário",
  );
  const recipientCpf = optMatch(val(recipient, "CPF", false), /^\d{11}$/, "CPF destinatário");
  const foreign = val(recipient, "idEstrangeiro", false);
  if (foreign !== null || (recipientCnpj === null) === (recipientCpf === null))
    fail("Destinatário deve possuir exclusivamente CNPJ ou CPF.");
  if (direction === "received" && !recipientCnpj)
    fail("NF-e recebida exige CNPJ destinatário da empresa.");
  if (
    !isFiscalCnpj(issuerCnpj) ||
    (recipientCnpj !== null && !isFiscalCnpj(recipientCnpj)) ||
    accessKey.slice(6, 20) !== issuerCnpj
  )
    fail("CNPJ inválido ou incompatível com a chave de acesso.");
  if (recipientCpf !== null && !validCpf(recipientCpf)) fail("CPF destinatário inválido.");
  const operationType = match(val(ide, "tpNF"), /^[01]$/, "tpNF") as "0" | "1";
  const issueAt = val(ide, "dhEmi")!;
  if (
    !z.iso.datetime({ offset: true }).safeParse(issueAt).success ||
    !Number.isFinite(Date.parse(issueAt))
  )
    fail("Data de emissão inválida.");
  const series = match(val(ide, "serie"), /^\d{1,3}$/, "serie");
  const number = match(val(ide, "nNF"), /^\d{1,9}$/, "nNF");
  if (
    accessKey.slice(2, 6) !== issueAt.slice(2, 4) + issueAt.slice(5, 7) ||
    accessKey.slice(22, 25) !== series.padStart(3, "0") ||
    accessKey.slice(25, 34) !== number.padStart(9, "0") ||
    accessKey.slice(0, 2) !== val(ide, "cUF") ||
    accessKey[34] !== val(ide, "tpEmis") ||
    accessKey.slice(35, 43) !== val(ide, "cNF") ||
    accessKey[43] !== val(ide, "cDV")
  )
    fail("Identificação da NF-e incompatível com a chave.");
  const total = one(info, "total");
  const icmsTotal = one(total, "ICMSTot");
  const rtcTotal = one(total, "IBSCBSTot", false);
  const items = children(info, "det").map(parseItem);
  if (
    items.length < 1 ||
    items.length > MAX_NFE_ITEMS ||
    new Set(items.map((item) => item.line)).size !== items.length
  )
    fail("Itens ausentes, duplicados ou acima do limite.");
  return {
    access_key: accessKey,
    issued_at: issueAt,
    issue_date: issueAt.slice(0, 10),
    series,
    number,
    issuer_cnpj: issuerCnpj,
    issuer_name: bounded(val(issuer, "xNome"), 2, 200, "xNome"),
    issuer_crt: optMatch(val(issuer, "CRT", false), /^[1-4]$/, "CRT"),
    direction,
    operation_type: operationType,
    recipient_kind: recipientCnpj ? ("CNPJ" as const) : ("CPF" as const),
    recipient_cnpj: recipientCnpj,
    protocol,
    status_code: statusCode,
    invoice_total: amount(icmsTotal, "vNF", true)!,
    product_total: amount(icmsTotal, "vProd", true)!,
    invoice_total_rtc: amount(total, "vNFTot"),
    freight: amount(icmsTotal, "vFrete"),
    discount: amount(icmsTotal, "vDesc"),
    icms: amount(icmsTotal, "vICMS"),
    icms_st: amount(icmsTotal, "vST"),
    ipi: amount(icmsTotal, "vIPI"),
    pis: amount(icmsTotal, "vPIS"),
    cofins: amount(icmsTotal, "vCOFINS"),
    ibs: amount(one(rtcTotal, "gIBS", false), "vIBS"),
    cbs: amount(one(rtcTotal, "gCBS", false), "vCBS"),
    items,
  };
}

export function parseIncomingNfe(xml: string) {
  return parseNfe(xml, "received");
}

export type ParsedNfe = ReturnType<typeof parseNfe>;

// Do not return the CPF in the normalized payload. The source XML remains private.
function validCpf(value: string): boolean {
  if (!/^\d{11}$/.test(value) || /^([0-9])\1{10}$/.test(value)) return false;
  const digit = (base: string) => {
    const remainder =
      [...base].reduce((sum, c, index) => sum + Number(c) * (base.length + 1 - index), 0) % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  return (
    digit(value.slice(0, 9)) === Number(value[9]) && digit(value.slice(0, 10)) === Number(value[10])
  );
}
