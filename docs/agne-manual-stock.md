# AGNE manual inventory snapshot (5055)

Produtos → Estoque AGNE reads the original text-based A4 landscape
**Relatório Estoque Produto (5055)** with PDF.js. The operator must confirm
the selected company; the printed name is not a verified CNPJ.

- Each page must have the expected columns, report number, sequential page
  number and positioned rows (43 per full page). The last page must include
  the report totals and single-store summary. Unexpected layouts fail closed.
- Timestamp per page is preserved; seconds may change during report generation.
  Source timestamps are local and have no declared timezone.
- Signed quantity and cost/price cells are kept as printed, including negatives
  and zero values. The printed aggregate totals and independent exact sums of
  the printed rows are stored separately. Divergence is surfaced, not adjusted.
  Mixed units are retained but not presented as a total physical quantity KPI.
- An inseparable reference/description is kept in the description, flagged for
  review. The flag column is preserved without interpreting its meaning.
- Import is transactional, immutable, tenant isolated and idempotent by the
  claimed source hash plus a server-computed normalized content digest. The PDF
  is read locally; only the normalized report is sent to the server.
- Admin/fiscal can import. Company-wide admin/diretoria/fiscal/compras/auditor
  can read; commercial and branch-only roles cannot read company-wide costs.
- Compare explicit product and stock snapshots by exact internal SKU, with
  overall match counts plus NCM/CEST on paginated rows. Matching is not a tax
  classification validation. No automatic changes to products or XML evidence.
- No live stock movement, stock reconciliation or tax assessment is asserted
  from a snapshot. Prices are not realized revenue. The parser verifies the
  supplied PDF layout, not completeness of the original ERP database.
- Migration 0013 requires disposable/staging validation prior to rollout.
  Do not commit real AGNE PDFs, identifiers, rows or production reports to Git.
