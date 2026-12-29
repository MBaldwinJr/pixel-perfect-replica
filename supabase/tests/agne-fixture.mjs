// Synthetic one-page AGNE 5067 layout, no production data.
function syntheticPdf(fields, width, height) {
  const text = (value, x, y, size = 8.333333) => {
    const escaped = Array.from(value, (c) => {
      if (c.charCodeAt(0) > 127) return "\\" + c.charCodeAt(0).toString(8).padStart(3, "0");
      return /[()\\]/.test(c) ? "\\" + c : c;
    }).join("");
    return `BT /${/[A-Za-zÀ-ÿ]/.test(value) ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escaped}) Tj ET\n`;
  };
  const stream = fields.map((args) => text(...args)).join("");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 4 0 R /F2 6 0 R >> >> /Contents 5 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [i, obj] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

export function syntheticAgnePdf() {
  const fields = [
    ["Empresa sintética", 14.17, 567],
    ["Relação de Produtos", 255.2, 552.8],
    ["Filtro: (Todos)", 538.6, 552.8],
    ...[
      [14.17, "Código"],
      [51.07, "Cód Barra"],
      [127.56, "Descrição"],
      [453.56, "NCM"],
      [504.57, "CEST"],
      [552.76, "ST"],
      [572.6, "ICMS"],
      [603.8, "MVA"],
      [632.2, "Red.Bs"],
      [669, "Ult.Comp"],
      [714.4, "Custo Real"],
      [768.4, "Vlr.Venda"],
    ].map(([x, s]) => [s, x, 538.6, 6.5]),
    ["Relatório: [ 5067 ]", 14.17, 25],
    ["Pág.: 1", 770, 25],
    ["00123", 14.17, 521.6],
    ["1234567890123", 51.07, 521.6],
    ["Produto AGNE sintético", 127.56, 521.6],
    ["25232910", 453.56, 521.6],
    ["1234567", 504.57, 521.6],
    ["S", 552.76, 521.6],
    ...[
      ["17,00", 595.28],
      ["0,00", 623.62],
      ["0,00", 660.47],
      ["12,30", 705.83],
      ["-0,01", 759.69],
      ["22,50", 807.87],
    ].map(([s, end]) => [s, end - s.length * 5, 521.6]),
  ];
  return syntheticPdf(fields, 841.92, 595.32);
}

export function syntheticAgneSupplierPdf() {
  const fields = [
    ["Empresa sintética", 14.2, 813.57],
    ["Relatório de Fornecedores Cadastrados", 14.2, 793.73],
    ["Data", 396.88, 793.73],
    [": 01/12/2026 às 12:00:00", 431.9, 793.73],
    ...[
      [14.2, "Código"],
      [56.72, "Nome"],
      [340.19, "Pessoa"],
      [396.88, "CNPJ/CPF"],
      [510.27, "Status"],
    ].map(([x, s]) => [s, x, 776.72]),
    ["Relatório : [ 0004 ]", 14.2, 17.04],
    ["Página : 1", 510.27, 17.04],
    ["001", 14.2, 756.88],
    ["Fornecedor AGNE sintético", 56.72, 756.88],
    ["Jurídica", 340.19, 756.88],
    ["11.222.333/0001-81", 396.88, 756.88],
    ["Ativo", 510.27, 756.88],
    ["002", 14.2, 742.7068],
    ["Fornecedor duplicado", 56.72, 742.7068],
    ["11.222.333/0001-81", 396.88, 742.7068],
    ["Inativo", 510.27, 742.7068],
    ["003", 14.2, 728.5336],
    ["Pessoa sintética", 56.72, 728.5336],
    ["Física", 340.19, 728.5336],
    ["123.456.789-00", 396.88, 728.5336],
    ["Ativo", 510.27, 728.5336],
  ];
  return syntheticPdf(fields, 595.32, 841.92);
}
