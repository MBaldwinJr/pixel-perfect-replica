import {
  agneImportSchema,
  MAX_AGNE_PDF_BYTES,
  MAX_AGNE_PAGES,
  MAX_AGNE_ROWS,
  MAX_AGNE_PAYLOAD_BYTES,
  parseAgnePage,
  type PdfText,
} from "@/domain/agne-catalog";

import { agneStockImportSchema, parseAgneStockPage, type StockSummary } from "@/domain/agne-stock";
import { agneSupplierImportSchema, parseAgneSupplierPage } from "@/domain/agne-suppliers";

async function readReport<Row>(
  parser: (
    items: PdfText[],
    page: number,
    width: number,
    height: number,
  ) => { company: string; rows: Row[]; date?: string; summary?: StockSummary | undefined },
  file: File,
  companyId: string,
  onProgress: (done: number, total: number) => void,
  stock = false,
) {
  if (file.size < 1 || file.size > MAX_AGNE_PDF_BYTES)
    throw new Error("Selecione um PDF de até 20 MiB.");
  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const buffer = await file.arrayBuffer();
  const sourceHash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    stopAtErrors: true,
    disableFontFace: true,
    useSystemFonts: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages < 1 || doc.numPages > MAX_AGNE_PAGES)
      throw new Error("Relatório deve ter de 1 a 400 páginas.");
    const rows: Row[] = [];
    let reportDate: string | undefined;
    const pageDates: string[] = [];
    let summary: StockSummary | undefined;
    let reportCompany = "";
    onProgress(0, doc.numPages);
    for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
      const page = await doc.getPage(pageNo);
      const { items } = await page.getTextContent();
      const [xMin, yMin, xMax, yMax] = page.view;
      if (
        xMin === undefined ||
        yMin === undefined ||
        xMax === undefined ||
        yMax === undefined ||
        ![xMin, yMin, xMax, yMax].every(Number.isFinite)
      )
        throw new Error("Dimensões da página inválidas.");
      const parsed = parser(
        items.flatMap((i) =>
          "str" in i
            ? [{ text: i.str, x: i.transform[4], y: i.transform[5], end: i.transform[4] + i.width }]
            : [],
        ),
        pageNo,
        xMax - xMin,
        yMax - yMin,
      );
      if (reportCompany && reportCompany !== parsed.company)
        throw new Error("Identificação da empresa mudou entre as páginas.");
      if (!stock && pageNo > 1 && reportDate !== parsed.date)
        throw new Error("Data do relatório mudou entre as páginas.");
      reportDate = parsed.date;
      if (stock) {
        if (!parsed.date || (pageNo === doc.numPages) !== !!parsed.summary)
          throw new Error("Resumo final ou data ausente/inválido.");
        pageDates.push(parsed.date);
        summary = parsed.summary;
      }
      reportCompany = parsed.company;
      rows.push(...parsed.rows);
      if (rows.length > MAX_AGNE_ROWS) throw new Error("Limite de 20 mil produtos excedido.");
      page.cleanup();
      onProgress(pageNo, doc.numPages);
    }
    if (new TextEncoder().encode(JSON.stringify(rows)).length > MAX_AGNE_PAYLOAD_BYTES)
      throw new Error("Relatório excede limite de dados.");
    return {
      companyId,
      sourceHash,
      reportCompany,
      ...(stock ? { pageDates, summary } : { reportDate }),
      pageCount: doc.numPages,
      rows,
    };
  } finally {
    await task.destroy();
  }
}

export async function readAgneReport(
  file: File,
  companyId: string,
  onProgress: (done: number, total: number) => void,
) {
  return agneImportSchema.parse(await readReport(parseAgnePage, file, companyId, onProgress));
}
export async function readAgneSupplierReport(
  file: File,
  companyId: string,
  onProgress: (done: number, total: number) => void,
) {
  return agneSupplierImportSchema.parse(
    await readReport(parseAgneSupplierPage, file, companyId, onProgress),
  );
}

export async function readAgneStockReport(
  file: File,
  companyId: string,
  onProgress: (done: number, total: number) => void,
) {
  return agneStockImportSchema.parse(
    await readReport(parseAgneStockPage, file, companyId, onProgress, true),
  );
}

import {
  MAX_MOVEMENT_BYTES,
  MAX_MOVEMENT_PAGES,
  MovementAccumulator,
} from "@/domain/agne-movement";

export async function readAgneMovementReport(
  file: File,
  companyId: string,
  onProgress: (done: number, total: number) => void,
) {
  if (file.size < 1 || file.size > MAX_MOVEMENT_BYTES)
    throw new Error("Selecione um PDF AGNE 5068 de até 150 MiB.");
  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const buffer = await file.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    stopAtErrors: true,
    disableFontFace: true,
    useSystemFonts: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages < 1 || doc.numPages > MAX_MOVEMENT_PAGES)
      throw new Error("Relatório deve ter até 8.000 páginas.");
    const acc = new MovementAccumulator();
    onProgress(0, doc.numPages);
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n);
      const { items } = await p.getTextContent();
      acc.addPage(
        items.flatMap((i) =>
          "str" in i
            ? [{ text: i.str, x: i.transform[4], y: i.transform[5], end: i.transform[4] + i.width }]
            : [],
        ),
        n,
      );
      p.cleanup();
      if (n % 25 === 0 || n === doc.numPages) onProgress(n, doc.numPages);
    }
    const report = acc.finish(companyId, hash, doc.numPages);
    if (new TextEncoder().encode(JSON.stringify(report)).length > MAX_AGNE_PAYLOAD_BYTES)
      throw new Error("Resumo excede o limite de dados.");
    return report;
  } finally {
    await task.destroy();
  }
}

import {
  MAX_POSITION_BYTES,
  MAX_POSITION_PAGES,
  MAX_POSITION_ROWS,
  parsePositionPage,
  positionImportSchema,
  type PositionRow,
  type PositionSummary,
} from "@/domain/agne-position";
export async function readAgnePositionReport(
  file: File,
  companyId: string,
  onProgress: (done: number, total: number) => void,
) {
  if (file.size < 1 || file.size > MAX_POSITION_BYTES)
    throw new Error("Selecione um PDF de posição de estoque de até 65 MiB.");
  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const buffer = await file.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    stopAtErrors: true,
    disableFontFace: true,
    useSystemFonts: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages < 1 || doc.numPages > MAX_POSITION_PAGES)
      throw new Error("Relatório deve conter até 500 páginas.");
    let companyName = "",
      reportCnpj = "",
      emittedAt = "",
      summary: PositionSummary | undefined;
    const rows: PositionRow[] = [];
    onProgress(0, doc.numPages);
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n),
        { items } = await page.getTextContent();
      const [xMin, yMin, xMax, yMax] = page.view;
      if (xMin === undefined || yMin === undefined || xMax === undefined || yMax === undefined)
        throw new Error("Dimensões inválidas.");
      const r = parsePositionPage(
        items.flatMap((i) =>
          "str" in i
            ? [{ text: i.str, x: i.transform[4], y: i.transform[5], end: i.transform[4] + i.width }]
            : [],
        ),
        n,
        doc.numPages,
        xMax - xMin,
        yMax - yMin,
      );
      if (
        n > 1 &&
        (r.companyName !== companyName || r.cnpj !== reportCnpj || r.emittedAt !== emittedAt)
      )
        throw new Error("Cabeçalhos divergentes.");
      companyName = r.companyName;
      reportCnpj = r.cnpj;
      emittedAt = r.emittedAt;
      rows.push(...r.rows);
      if (rows.length > MAX_POSITION_ROWS) throw new Error("Limite de produtos excedido.");
      if (r.summary) summary = r.summary;
      page.cleanup();
      if (n % 10 === 0 || n === doc.numPages) onProgress(n, doc.numPages);
    }
    const parsed = positionImportSchema.parse({
      companyId,
      sourceHash: hash,
      companyName,
      reportCnpj,
      emittedAt,
      pageCount: doc.numPages,
      summary,
      rows,
    });
    if (new TextEncoder().encode(JSON.stringify(parsed)).length > MAX_AGNE_PAYLOAD_BYTES)
      throw new Error("Relatório excede limite de dados.");
    return parsed;
  } finally {
    await task.destroy();
  }
}
