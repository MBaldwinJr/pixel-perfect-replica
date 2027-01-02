# Historical stock position (AGNE / FortesReport)

Produtos → Posição histórica accepts the original portrait PDF **Relatório de
Posição de Estoque**, with the observed Listar Geral and Sem Filtro de
Empresa filters. It supports the displayed Última Compra and Custo Médio
valuation labels; an unknown layout or different filter requires a reviewed
parser update. A printed company CNPJ must match the selected tenant. A matching
header is not proof that every row of an unfiltered report belongs to that
company/store.

- The browser validates dimensions, identity and emission on each page,
  column headings, exact page sequence, full row counts and final filter
  block. Limits are 65 MiB, 500 pages and 30,000 distinct SKUs. This reader
  handles overlapped numeric fields and split descriptions; a merged
  description/quantity requires uniquely corroborating printed amounts.
  The original PDF, header address and other unnecessary personal data
  are not transmitted. Retain the PDF securely outside Git.
- Preserve exact signed quantity, displayed unit value, printed row total,
  unit, snapshot date, emission date, valuation criterion and source page.
  Independently sum rows and keep printed total separate. Quantity must
  reconcile exactly; a monetary discrepancy of at most one cent per row is
  retained rather than corrected, to accommodate displayed rounding.
- Flag absolute quantity of at least 50,000 or absolute reported total of
  at least BRL 1,000,000, negative quantity/value, positive quantity with
  zero unit value, and arithmetic discrepancies above one cent. These
  fixed initial thresholds are review heuristics, not accounting rules.
  The sensitivity total excluding large items is explicitly not a correction.
- Compare movement only at the exact opening boundary (position date equals
  period start minus one day) or closing boundary (position date equals
  period end), after explicit scope/unit confirmation. Full outer join on
  exact SKU differentiates absent, unknown and conflicting quantities.
  Reference-valued subset requires positive coincident quantity, positive
  unit value, complete chain without negative days and no review flags.
  Never replace reported quantities or infer zero for missing rows.
- For authorized fiscal-document readers, explicitly select a position SKU,
  supplier tax ID, external XML item code, CFOP and period after the position.
  Confirm supplier-code equivalence and unit manually. Query received NF-e
  with supplier operation type 1, exact CNPJ/code/CFOP and matching commercial
  unit; only positive quantities. Return gross XML item value/quantity,
  not landed or statutory inventory cost; partial files, returns, invoice
  cancellation events, tax recoverability, discounts/freight and historical
  purchase sequence are not reconstructed. The temporary mapping confirmation
  is not persisted. Missing lines do not prove no purchase.
- Import is atomic, immutable and idempotent, with company-wide role checks,
  RLS, source hash/digest and audit trail. Browser-derived evidence is not
  independent verification of the source's authenticity. Migration 0016
  requires disposable database and browser verification before rollout.
