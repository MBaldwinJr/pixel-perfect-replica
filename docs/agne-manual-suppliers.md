# AGNE manual supplier catalog (report 0004)

Fornecedores → Fornecedores AGNE accepts the original text-based portrait
A4 PDF, report 0004 (Relatório de Fornecedores Cadastrados).

- PDF.js reads the file locally. The operator reviews quality counts and
  confirms the selected company (the header is not a verified CNPJ).
- Only normalized rows, report company/date, page count and browser-claimed
  source SHA-256 are transmitted. CPF values in the CNPJ/CPF column are
  discarded before transmission; the persisted document kind indicates CPF
  presence without storing the identifier.
- Numeric CNPJs, including invalid check digits, are retained and flagged.
  The database computes validity. A valid checksum does not prove official
  registration or fiscal status. Missing person type remains missing.
- Distinct internal supplier codes remain distinct even for repeated CNPJs.
  No automatic merger, update of the manual supplier master, or modification
  of the XML evidence is performed. Names remain confidential supplier data.
- The observed Rave footer sequence 1, 2, 4, 6… and conventional sequential
  numbering are supported, with physical and printed page numbers stored
  separately. Nonfinal physical pages must contain 52 positioned rows.
  This checks the supplied file layout, not completeness of the original ERP.
- Snapshots are immutable, atomic, tenant-scoped and idempotent. Admin/fiscal
  import; company-wide admin/diretoria/fiscal/compras/auditor read.
- Received NF-e detail compares the issuer CNPJ against the latest imported
  snapshot. All matching internal codes are counted and ambiguous matches
  flagged. It does not infer UF, legal status or tax regime. The source report
  does not contain UF or regime; XML evidence can support later enrichment.
- Migration 0012 must be validated in a disposable environment before rollout.
  Real company PDFs or rows must never be committed to Git.

The parser is intentionally strict about the specific report layout and numeric
document identifiers. Unsupported layouts (including future CNPJ formats not
represented in this report) require a reviewed parser update.
