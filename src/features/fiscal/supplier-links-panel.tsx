import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import {
  formatEvidenceDecimal,
  supplierReviewNote,
  validHistoryRange,
  validLinkRange,
} from "@/domain/supplier-links";
import { FiscalError } from "./fiscal-ui";
import {
  useSupplierCandidates,
  useSupplierLinks,
  useSupplierHistory,
  useReviewSupplierLink,
  useRevokeSupplierLink,
} from "./use-supplier-links";
import type { InvoiceEvidenceInput } from "./agne-position-service";
import type { HistoryRange } from "./supplier-links-service";

const brl = (v: string | null, decimals = 2) =>
  v === null ? "—" : "R$ " + formatEvidenceDecimal(v, decimals);
const date = (v: string) => v.split("-").reverse().join("/");
const dayAfter = (v: string) =>
  new Date(Date.parse(v + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);

export function SupplierLinksPanel({
  companyId,
  positionId,
  positionDate,
  sku,
  unit,
  description,
  canReview,
  input,
}: {
  companyId: string;
  positionId: string;
  positionDate: string;
  sku: string;
  unit: string;
  description: string;
  canReview: boolean;
  input: InvoiceEvidenceInput | null;
}) {
  const links = useSupplierLinks(companyId, sku, unit);
  const [reviewId, setReviewId] = useState("");
  const [revokeNote, setRevokeNote] = useState("");
  const [message, setMessage] = useState("");
  const revoker = useRevokeSupplierLink(companyId);
  const [start, setStart] = useState(dayAfter(positionDate));
  const [end, setEnd] = useState(dayAfter(positionDate));
  const [range, setRange] = useState<HistoryRange | null>(null);
  const history = useSupplierHistory(companyId, positionId, sku, range);
  const valid = validHistoryRange(start, end, positionDate);

  return (
    <section className="grid gap-4 border-t pt-4">
      <div>
        <h3 className="font-semibold">Vínculos de fornecedor e histórico por SKU</h3>
        <p className="text-muted-foreground">
          Vínculos fiscalmente revisados de identidade de produto (não de crédito), na unidade{" "}
          {unit}. Não faça equivalência apenas por descrição ou NCM; confira marca, especificação e
          embalagem. Alterações requerem revogar e revisar novo vínculo. A análise exige a mesma
          descrição do SKU na posição de origem.
        </p>
      </div>
      {canReview && input && (
        <ReviewLinkForm
          key={JSON.stringify(input)}
          companyId={companyId}
          positionId={positionId}
          sku={sku}
          unit={unit}
          input={input}
        />
      )}
      {canReview && !input && (
        <p className="text-muted-foreground">
          Para registrar um vínculo, consulte um XML acima com CNPJ, cProd, CFOP e datas.
        </p>
      )}
      {links.isPending ? (
        <p>Carregando vínculos…</p>
      ) : links.isError ? (
        <FiscalError error={links.error} retry={() => void links.refetch()} />
      ) : links.data.length === 0 ? (
        <p className="text-muted-foreground">Nenhum vínculo revisado para este SKU e unidade.</p>
      ) : (
        <>
          <div className="rounded-lg border overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fornecedor / CNPJ</TableHead>
                  <TableHead>Código externo</TableHead>
                  <TableHead>NCM / CFOP</TableHead>
                  <TableHead>Período revisado</TableHead>
                  <TableHead>Revisão / evidência</TableHead>
                  <TableHead>Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {links.data.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <div>{l.issuer_name}</div>
                      <div className="text-xs text-muted-foreground">{l.issuer_cnpj}</div>
                    </TableCell>
                    <TableCell>{l.supplier_code}</TableCell>
                    <TableCell>
                      {l.ncm} / {l.cfop}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {date(l.valid_from)} a {date(l.valid_until)}
                    </TableCell>
                    <TableCell>
                      <div className="max-w-64 break-words">{l.review_note}</div>
                      <div className="text-xs text-muted-foreground">
                        XML de {date(l.evidence_date)} · item {l.evidence_line}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Revisão: {date(l.reviewed_at.slice(0, 10))} · Posição{" "}
                        {date(l.position_date)}
                      </div>
                      {l.revoke_note && (
                        <p className="text-xs max-w-64 break-words">Revogação: {l.revoke_note}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      {l.revoked_at ? (
                        <span className="text-muted-foreground">Revogado</span>
                      ) : (
                        <>
                          <span className="font-medium">
                            {l.position_description === description
                              ? "Revisado"
                              : "Revisar descrição alterada"}
                          </span>
                          {canReview && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="block mt-1"
                              onClick={() => {
                                setReviewId(l.id);
                                setRevokeNote("");
                                setMessage("");
                                revoker.reset();
                              }}
                            >
                              Revogar vínculo
                            </Button>
                          )}
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {links.data.length === 100 && (
            <p className="text-xs text-muted-foreground">
              Exibindo até 100 vínculos, com ativos primeiro.
            </p>
          )}
        </>
      )}
      {reviewId && (
        <form
          className="rounded-lg border p-3 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!supplierReviewNote.safeParse(revokeNote).success) return;
            revoker.mutate(
              { companyId, id: reviewId, note: revokeNote },
              {
                onSuccess: () => {
                  setMessage("Vínculo revogado. Histórico preservado.");
                  setReviewId("");
                },
              },
            );
          }}
        >
          <Label htmlFor="supplier-revoke-note">Motivo da revogação</Label>
          <Input
            id="supplier-revoke-note"
            maxLength={300}
            value={revokeNote}
            onChange={(e) => setRevokeNote(e.target.value)}
          />
          <p className="text-muted-foreground">
            A revogação retira este vínculo de futuras análises, inclusive de períodos anteriores.
            As notas e a trilha de revisão são preservadas.
          </p>
          <div className="flex gap-2">
            <Button
              variant="destructive"
              type="submit"
              disabled={!supplierReviewNote.safeParse(revokeNote).success || revoker.isPending}
            >
              Confirmar revogação
            </Button>
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                setReviewId("");
                revoker.reset();
              }}
            >
              Cancelar
            </Button>
          </div>
          {revoker.isError && <p role="alert">{revoker.error.message}</p>}
        </form>
      )}
      {message && (
        <p role="status" className="font-medium">
          {message}
        </p>
      )}
      <div className="rounded-lg border p-3 grid gap-3">
        <h4 className="font-semibold">Comparar preços documentais dos fornecedores vinculados</h4>
        <p className="text-muted-foreground">
          Use um intervalo de até 366 dias dentro de uma única fase (2026 até fevereiro de 2027 ou
          março a dezembro de 2027), sempre após a posição. Somente vínculos não revogados e válidos
          em cada data são considerados.
        </p>
        <form
          className="flex flex-wrap gap-3 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) setRange({ start, end });
          }}
        >
          <div className="grid gap-1">
            <Label htmlFor="link-history-start">Início do histórico</Label>
            <Input
              id="link-history-start"
              type="date"
              min={dayAfter(positionDate)}
              max="2027-12-31"
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
                setRange(null);
              }}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="link-history-end">Fim do histórico</Label>
            <Input
              id="link-history-end"
              type="date"
              min={start}
              max="2027-12-31"
              value={end}
              onChange={(e) => {
                setEnd(e.target.value);
                setRange(null);
              }}
            />
          </div>
          <Button type="submit" disabled={!valid || history.isFetching}>
            Comparar histórico
          </Button>
        </form>
        {!valid && (
          <p className="text-xs text-muted-foreground">
            Intervalo inválido ou mistura de fases tributárias.
          </p>
        )}
        {range &&
          (history.isPending ? (
            <p>Calculando histórico…</p>
          ) : history.isError ? (
            <FiscalError error={history.error} retry={() => void history.refetch()} />
          ) : history.data.rows.length === 0 ? (
            <p>Nenhum vínculo vigente para o intervalo.</p>
          ) : (
            <>
              <p className="font-medium">
                {history.data.phase === "test"
                  ? "Fase de teste — IBS/CBS apenas para conferência."
                  : "Fase prevista pós-transição — valores ainda exclusivamente documentais."}
              </p>
              <div className="rounded-lg border overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fornecedor</TableHead>
                      <TableHead>NF-e / Itens</TableHead>
                      <TableHead>Qtd. ({unit})</TableHead>
                      <TableHead>Valor vProd</TableHead>
                      <TableHead>Preço bruto / {unit}</TableHead>
                      <TableHead>IBS declarado</TableHead>
                      <TableHead>CBS declarada</TableHead>
                      <TableHead>Cobertura</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.data.rows.map((r) => (
                      <TableRow key={r.issuer_cnpj}>
                        <TableCell>
                          <div className="font-medium">{r.issuer_name}</div>
                          <div className="text-xs text-muted-foreground">{r.issuer_cnpj}</div>
                        </TableCell>
                        <TableCell>
                          {r.documents} / {r.items}
                        </TableCell>
                        <TableCell>{formatEvidenceDecimal(r.quantity, 4)}</TableCell>
                        <TableCell className="whitespace-nowrap">{brl(r.gross_value)}</TableCell>
                        <TableCell className="whitespace-nowrap font-medium">
                          {brl(r.gross_unit, 4)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {brl(r.ibs)}
                          <div className="text-xs text-muted-foreground">
                            {r.ibs_items}/{r.items} itens
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {brl(r.cbs)}
                          <div className="text-xs text-muted-foreground">
                            {r.cbs_items}/{r.items} itens
                          </div>
                        </TableCell>
                        <TableCell>
                          <div>
                            {r.links} vínculo(s) ·{" "}
                            {r.all_links_cover_period ? "vigência integral" : "vigência parcial"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {r.first_date && r.last_date
                              ? date(r.first_date) + " a " + date(r.last_date)
                              : "Sem XML compatível"}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="text-muted-foreground">
                Ordenado por preço bruto ponderado observado (vProd / qCom), não por mérito de
                fornecedor. Sem conversão de embalagem, conferência de cancelamento/retorno, frete,
                descontos, custos financeiros ou crédito apropriado. Cobertura da vigência não é
                completude de XMLs.
              </p>
            </>
          ))}
        <p>
          Para comparar propostas atuais com estimativa de créditos, use o{" "}
          <Link
            to="/modulos/$slug"
            params={{ slug: "simulador-compras" }}
            className="underline font-medium"
          >
            Simulador de Compras
          </Link>
          ; não deduza IBS/CBS diretamente de vProd.
        </p>
      </div>
    </section>
  );
}
function ReviewLinkForm({
  companyId,
  positionId,
  sku,
  unit,
  input,
}: {
  companyId: string;
  positionId: string;
  sku: string;
  unit: string;
  input: InvoiceEvidenceInput;
}) {
  const candidates = useSupplierCandidates(companyId, positionId, sku, input);
  const review = useReviewSupplierLink(companyId);
  const [selection, setSelection] = useState("");
  const [from, setFrom] = useState(input.start);
  const [until, setUntil] = useState(input.end);
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const sample = candidates.data?.find((s) => s.document_id + ":" + s.line === selection);
  // Validity is explicit, restricted to the consultation range.
  const valid =
    !!sample &&
    validLinkRange(from, until) &&
    from >= input.start &&
    until <= input.end &&
    sample.issue_date >= from &&
    sample.issue_date <= until &&
    supplierReviewNote.safeParse(note).success &&
    confirm;
  return (
    <div className="rounded-lg border p-3 grid gap-3">
      <h4 className="font-semibold">Registrar vínculo revisado</h4>
      {candidates.isPending ? (
        <p>Localizando linhas de XML…</p>
      ) : candidates.isError ? (
        <FiscalError error={candidates.error} retry={() => void candidates.refetch()} />
      ) : candidates.data.length === 0 ? (
        <p>
          Nenhuma linha com NCM de mercadoria e unidade compatível está disponível para vínculo.
        </p>
      ) : candidates.data.length > 50 ? (
        <p>
          Muitos NCMs distintos. Restrinja o período e revise a classificação antes de vincular.
        </p>
      ) : (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || !sample) return;
            review.mutate(
              {
                companyId,
                positionId,
                sku,
                documentId: sample.document_id,
                line: sample.line,
                validFrom: from,
                validUntil: until,
                note,
                confirmed: true,
              },
              {
                onSuccess: (r) => {
                  setMessage(
                    r.outcome === "duplicate"
                      ? "Vínculo já registrado."
                      : "Vínculo revisado registrado.",
                  );
                  setConfirm(false);
                },
              },
            );
          }}
        >
          <div className="grid gap-1">
            <Label htmlFor="supplier-link-sample">Linha de evidência (uma por NCM observado)</Label>
            <select
              id="supplier-link-sample"
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={selection}
              onChange={(e) => {
                setSelection(e.target.value);
                setConfirm(false);
                setMessage("");
              }}
            >
              <option value="">Selecione a linha revisada</option>
              {candidates.data.map((s) => (
                <option key={s.document_id + ":" + s.line} value={s.document_id + ":" + s.line}>
                  {s.ncm} · NF-e {s.number} · item {s.line} · {date(s.issue_date)}
                </option>
              ))}
            </select>
          </div>
          {sample && (
            <p className="rounded border p-2">
              {sample.issuer_name} · {sample.supplier_code} · {sample.description} · NCM{" "}
              {sample.ncm} · CFOP {sample.cfop} · unidade {sample.unit}. SKU AGNE {sku}, unidade{" "}
              {unit}.
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <Label htmlFor="supplier-link-from">Válido desde</Label>
              <Input
                id="supplier-link-from"
                type="date"
                min={input.start}
                max={input.end}
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setConfirm(false);
                }}
              />
            </div>
            <div>
              <Label htmlFor="supplier-link-until">Válido até</Label>
              <Input
                id="supplier-link-until"
                type="date"
                min={input.start}
                max={input.end}
                value={until}
                onChange={(e) => {
                  setUntil(e.target.value);
                  setConfirm(false);
                }}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="supplier-link-note">Justificativa da equivalência</Label>
            <Input
              id="supplier-link-note"
              maxLength={300}
              value={note}
              placeholder="Marca, dimensões, embalagem e unidade conferidas"
              onChange={(e) => {
                setNote(e.target.value);
                setConfirm(false);
              }}
            />
          </div>
          <label className="flex gap-2 items-start">
            <input
              type="checkbox"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
            />{" "}
            Confirmo a identidade e embalagem do produto, a unidade sem conversão e o NCM/CFOP
            documental para este período. Não é aprovação de crédito.
          </label>
          <Button type="submit" className="w-fit" disabled={!valid || review.isPending}>
            Registrar vínculo
          </Button>
          {review.isError && <p role="alert">{review.error.message}</p>}
          {message && (
            <p role="status" className="font-medium">
              {message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
