# AGNE 5068 — historical product movement

Produtos → Movimentação AGNE takes the original landscape PDF, capped at
150 MiB, 8,000 sequential pages, 20,000 distinct SKUs, one million movements
and an inclusive period of up to 366 days. The browser reads and cleans up
each page; the source PDF, transaction IDs, customer IDs, times and monetary
movement values are not transmitted. Only per-SKU aggregates and the claimed
source hash are stored; the raw movements cannot be reconstructed from them.

- Require the 5068 title, period, column headers, footer page number, closed
  product groups and exact declared final total. The printed footer may
  overlap movement text; remove only its exact individual fields.
- Use integer hundredths for quantity arithmetic. Estimate opening balance
  by reversing the first movement only for a known direction. For every
  later movement, check its change against its printed quantity and known
  direction; undocumented operations require equal absolute change.
- Daily average weights each final daily balance over the inclusive period,
  carrying the opening and between-movement balances forward. Suppress
  average and negative/zero days for unknown opening, broken sequence,
  out-of-order dates or mismatch between final declared and last movement
  balance. Opening is an estimate, not an independently certified balance.
- Mixed quantity total validates report completeness only; it is not a
  business volume KPI. Price/cost movement values are heterogeneous and are
  discarded. Historical monetary inventory and accounting turnover cannot
  be established from this report.
- Same-period sales can be explicitly selected; confirm same store and
  per-SKU units (neither export verifies these). Physical turnover is
  indicative only: sales quantity / average daily balance, requiring positive
  sales and average, no negative days, and reconciliation of printed
  Venda minus Devolução minus Estorno within 0.01. This is not COGS turnover.
- Snapshot reads and imports are tenant-scoped; admin/fiscal company-wide
  import only. Atomic idempotent import uses a source hash and digest of
  normalized data; no writeback to AGNE. Compare overlapping reports rather
  than adding them.
- The evidence is browser-derived and cannot be independently authenticated
  by the database without the source PDF. Keep originals securely outside
  Git. Migration 0015 requires disposable DB/browser validation before rollout.
