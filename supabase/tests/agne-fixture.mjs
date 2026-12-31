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

export function syntheticAgneStockPdf() {
  const y = 515.9499,
    t = y - 28.3465;
  const number = (s, end, row) => [s, end - s.length * 5, row];
  return syntheticPdf(
    [
      ["1 - Empresa sintética", 14.2, 566.97],
      ["Relatório Estoque Produto", 14.2, 552.8],
      ["Data", 425.22, 566.97],
      [": 01/12/2026 às 12:00:00", 460.25, 566.97],
      ...[
        [14.2, "Código Descrição"],
        [277.66, "Referencia"],
        [340.19, "Cod.Barra"],
        [411.05, "UND"],
        [442.4, "Estoque"],
        [498.32, "Custo"],
        [534.8, "Total C"],
        [586.96, "Atacado"],
        [634.61, "Total A"],
        [693.96, "Varejo"],
        [733.82, "Total V"],
        [779.56, "Flag"],
      ].map(([x, s]) => [s, x, 535.79, 6]),
      ["Relatório : [ 5055 ]", 14.2, 17.05],
      ["Página : 1", 510.27, 17.05],
      ["00123", 14.2, y],
      ["Produto estoque sintético", 51.05, y],
      ["UN", 411.05, y],
      ["L", 788.06, y],
      ...[
        ["-2,00", 481.9138],
        ["3,00", 527.2681],
        ["-6,00", 569.7878],
        ["0,00", 626.4807],
        ["0,00", 669.0004],
        ["4,50", 725.6933],
        ["-9,00", 768.213],
      ].map(([s, e]) => number(s, e, y)),
      ["Totais", 425.22, t],
      number("-6,01", 569.7908, t),
      number("0,00", 654.8301, t),
      number("-9,00", 751.2081, t),
      ["Totais Estoque Por Loja", 425.22, t - 17.0078],
      number("1", 14.2, t - 28.3464),
      ["Empresa sintética", 51.05, t - 28.3464],
      number("-2,00", 481.9168, t - 28.3464),
    ],
    841.92,
    595.32,
  );
}

export function syntheticAgneMovementPdf() {
  const y = 513.12;
  return syntheticPdf(
    [
      ["Relação Movimento por Produto", 28.38, 566.97, 10],
      ["Período: 01/01/2026 - 30/12/2026", 226.8, 566.97, 10],
      ...[
        [28.38, "Código"],
        [133.26, "Descrição"],
        [326.01, "Data"],
        [382.71, "Hora"],
        [439.4, "Nro"],
        [476.25, "Clie"],
        [527.27, "Oper"],
        [611.16, "Quantidade"],
        [677.5, "Saldo Est"],
        [768.72, "Valor"],
      ].map(([x, s]) => [s, x, 547.13]),
      ["Relatório:", 28.37, 17.05],
      ["[5068]", 73.73, 17.05],
      ["AGNE", 368.53, 17.05],
      ["Pág.:", 510.26, 17.05],
      ["1", 793.73, 17.05],
      ["00123", 28.37, 524.45],
      ["Produto movimento sintético", 133.26, 524.45],
      ["02/01/2026", 326.01, y],
      ["10:00", 382.7, y],
      ["1", 439.4, y],
      ["0", 476.25, y],
      ["Venda", 527.27, y],
      ["2,00", 646.17, y],
      ["8,00", 702.86, y],
      ["5,00", 773.73, y],
      ["Último Estoque:", 85.07, 480],
      ["8,00", 192.63, 480],
      ["Total Estoque:8,00", 85.07, 450],
    ],
    841.92,
    595.32,
  );
}

export function syntheticAgnePositionPdf(cnpj) {
  const y = 705.75,
    t = y - 14.25;
  const money = (s, end, row) => [s, end - s.length * 5, row];
  const formatted = cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  return syntheticPdf(
    [
      ["Empresa sintética", 102.75, 803.25],
      ["CNPJ:", 102, 792],
      [formatted, 129, 791.25],
      ["Emitido em:", 387.75, 755.25],
      ["31/12/2026", 443.25, 755.25],
      ["15:00:00", 515.25, 755.25],
      ["Relatório de Posição de Estoque", 226.5, 737.25],
      ...[
        [36, "Código"],
        [72, "Nome Produto"],
        [357.75, "UN"],
        [390, "Estoque"],
        [444.75, "Valor"],
        [493.5, "Total"],
      ].map(([x, s]) => [s, x, 718.5]),
      ["00123", 38.25, y],
      ["Produto posição sintético", 72, y],
      ["UN", 364.5, y],
      money("10,00", 424.3, y),
      money("2,00", 473.8, y),
      money("20,00", 520.9, y),
      ["Total Itens:", 39.75, t],
      ["Tot Estoque", 357.75, t],
      ["Total", 444.75, t],
      ["1", 79.5, t - 9],
      ["10,00", 350.25, t - 9.75],
      ["R$ 20,00", 421.5, t - 9],
      ["Filtros:", 30, t - 25.5],
      ["Listar Geral", 30, t - 35.25],
      ["Valor utilizado: Última Compra", 30, t - 45],
      ["Data da Posição:: 31/12/2025", 30, t - 54.75],
      ["Sem Filtro de Empresa", 30, t - 64.5],
      ["AGNE - www.agne.com.br", 30.75, 32.25],
      ["1", 235.5, 32.25],
      ["/", 245.25, 32.25],
      ["1", 249.75, 32.25],
    ],
    595.5,
    842.25,
  );
}
