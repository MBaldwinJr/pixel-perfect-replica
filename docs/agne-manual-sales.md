# AGNE manual sales by product

Produtos → Vendas AGNE accepts the original single-sheet XLSX export
**Vendas Por Produto ↓ Quantidade**. The period is extracted from the title.
The export has no verified company or store identifier: explicitly confirm
the correct company and ensure store scope before comparing reports.

- The reader checks the ZIP central directory, entry bounds, CRC, max sizes,
  workbook relationship, ordered rows, exact header and final totalizers.
  It consumes only the three expected workbook XML entries. It supports
  stored and deflated entries, no formulas, no macros or external requests.
  Formatting XML is not interpreted. Different workbook layouts (including
  other cell string representations) require a reviewed parser update.
- All 15 source columns and source row are preserved. Numeric text uses exact
  decimal strings and database NUMERIC (three fractional digits for quantity).
  Printed totals and independently calculated row sums are separate.
- Revenue, cost and result are reported evidence, not necessarily statutory
  revenue, COGS, tax base or net profit. Differences from simple gross less
  discount/return and net less cost arithmetic are flagged. No adjustment
  or inference about freight is made.
- Customer counts are per product, not distinct company customers. The totals
  of ticket/price averages are preserved only as source evidence. Mixed
  quantities are not used as a physical volume KPI.
- ABC uses positive net revenue sorted descending then SKU (binary order).
  The item crossing 80% or 95% stays in the previous class; nonpositive
  net receipts are excluded from the positive denominator and assigned N.
  Each snapshot is ranked independently. Overlapping periods must not be added.
- Compare selected catalog and stock snapshots by exact SKU. Positive stock
  lacking a sales row is distinguished from positive stock with a nonpositive
  sale. The review lists up to 50 highest reported costs. Absence is not proof
  of no sale or dead inventory. Turnover requires historical average stock
  and compatible movement/period scope, so no turnover estimate is shown.
- Admin/fiscal import, company-wide admin/diretoria/fiscal/compras/auditor read.
  Import is atomic, immutable, idempotent, with tenant RLS and audit record.
  Source hash is browser-claimed; a server digest covers normalized evidence.
- Migration 0014 must be validated in disposable services before rollout.
  Never commit private source workbooks or records to Git.
