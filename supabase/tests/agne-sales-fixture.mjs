import { deflateRawSync } from "node:zlib";
function crc32(data) {
  let crc = 0xffffffff;
  for (const b of data) {
    crc ^= b;
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(entries, compressed = true) {
  const locals = [],
    central = [];
  let offset = 0;
  for (const [name, xml] of Object.entries(entries)) {
    const n = Buffer.from(name),
      data = Buffer.from(xml),
      body = compressed ? deflateRawSync(data) : data,
      crc = crc32(data);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50);
    l.writeUInt16LE(20, 4);
    l.writeUInt16LE(compressed ? 8 : 0, 8);
    l.writeUInt32LE(crc, 14);
    l.writeUInt32LE(body.length, 18);
    l.writeUInt32LE(data.length, 22);
    l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(compressed ? 8 : 0, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    locals.push(l, n, body);
    central.push(c, n);
    offset += l.length + n.length + body.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
export function syntheticAgneSalesXlsx(compressed = true) {
  const rows = [
    ["📆 01/01/2026 até 30/12/2026 - Vendas Por Produto ↓ Quantidade"],
    [
      "Código",
      "Produto",
      "Venda Bruta",
      "Desconto",
      "% Desc.",
      "Devolução",
      "Frete",
      "Custo",
      "Resultado",
      "% Result.",
      "Clientes",
      "Ticket Médio",
      "Preço Médio",
      "Quantidade",
      "Venda Líquida",
    ],
    [
      "00123",
      "Produto vendas sintético",
      "R$ 100,00",
      "R$ 10,00",
      "10 %",
      "R$ 5,00",
      "R$ 2,00",
      "R$ 50,00",
      "R$ 36,00",
      "41.86 %",
      "2",
      "R$ 43,00",
      "R$ 10,00",
      "8,125",
      "R$ 86,00",
    ],
    [
      "Totalizadores:",
      "TOTAL",
      "R$ 100,00",
      "R$ 10,00",
      "-",
      "R$ 5,00",
      "R$ 2,00",
      "R$ 50,00",
      "R$ 36,00",
      "-",
      "2",
      "R$ 43,00",
      "R$ 10,00",
      "8,13",
      "R$ 86,00",
    ],
  ];
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const esc = (v) => v.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  return zip(
    {
      "xl/workbook.xml": `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Vendas Por Produto ↓ Quantidade" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/worksheets/sheet1.xml":
        `<worksheet xmlns="${ns}"><sheetData>` +
        rows
          .map(
            (r, i) =>
              `<row r="${i + 1}">` +
              r
                .map(
                  (v, c) =>
                    `<c r="${String.fromCharCode(65 + c)}${i + 1}" t="str"><v>${esc(v)}</v></c>`,
                )
                .join("") +
              "</row>",
          )
          .join("") +
        "</sheetData></worksheet>",
    },
    compressed,
  );
}
