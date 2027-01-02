# AGNE product report 5067 — manual import

The product module now has two distinct sources: the existing manual fiscal
catalog and immutable AGNE report snapshots. No ERP database access is needed.

1. Export **Relação de Produtos**, report **5067**, filter **Todos**, in original
   text-based A4 landscape PDF. Scans and other layouts are deliberately rejected.
2. Open Produtos → Catálogo AGNE. Admin/fiscal users choose a PDF, review page
   count, row count and quality flags, confirm the selected company, and import.
3. The latest registered snapshot is displayed by default; the UI exposes
   the ten most recent snapshots with paginated search by description, SKU or barcode.

PDF.js runs in the browser, lazily loaded; the original PDF does not leave it.
The parser recognizes the report's exact layout and refuses ambiguous or absent
required cells rather than skipping rows. Only normalized rows and report metadata
are transmitted. The browser-provided source hash is not independent proof of the
source document; the database computes a separate digest of the received rows.
Import is transactional, tenant-scoped, idempotent by source hash plus normalized
content, and auditable. There is no update/delete from the browser. Missing codes,
leading zeros, duplicated barcodes, negative and zero values are preserved.
Company display name in the PDF is not a verified CNPJ: confirmation is required,
and the operator must retain the original report separately.

Costs and prices are readable by company-wide admin, diretoria, fiscal, compras,
auditor; not comercial, financeiro, branch-only, or another company. Manual
products are not changed: the report has no reliable unit or active status.
Comparisons on issued NF-e use exact cProd and the most recently registered report
for NCM/CEST; this is a discrepancy check, not tax determination or historical
validity. Received NF-e supplier codes must not be matched automatically by cProd.

Limits: 20 MiB input, 400 pages, 20,000 rows, 8 MiB normalized records, subject to
host-specific request size limits. If a report is larger than the hosting transport
allows, it fails without a partial import; the actual production host must be
validated before rollout. Do not strip pages or split the PDF to bypass page
integrity checks. Real company files and values must never be committed to Git.
Migration 0011 requires disposable/staging validation before production rollout.
