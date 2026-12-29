import type { FiscalDirection } from "@/domain/fiscal-schema";
import { useState, type ReactNode } from "react";
import { AlertCircle, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PAGE_SIZE } from "./fiscal-service";

export function FiscalError({
  error,
  retry,
}: {
  readonly error: Error;
  readonly retry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-card p-4 text-sm"
    >
      <AlertCircle className="size-4 text-destructive" aria-hidden />
      <span className="flex-1">Não foi possível carregar a base fiscal. {error.message}</span>
      {retry && (
        <Button variant="outline" size="sm" onClick={retry}>
          Tentar novamente
        </Button>
      )}
    </div>
  );
}
export function EmptyState({ children }: { readonly children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed p-9 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}
export function SearchBox({
  placeholder,
  onSearch,
}: {
  readonly placeholder: string;
  readonly onSearch: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <form
      className="flex min-w-0 flex-1 gap-2 sm:max-w-md"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(value);
      }}
    >
      <Input
        aria-label="Buscar cadastro"
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button variant="outline" type="submit" aria-label="Buscar">
        <Search className="size-4" />
      </Button>
    </form>
  );
}
export function Pages({
  page,
  count,
  setPage,
}: {
  readonly page: number;
  readonly count: number;
  readonly setPage: (n: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <span>
        {count.toLocaleString("pt-BR")} registro(s) · Página {page + 1} de {totalPages}
      </span>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={page === 0}
          onClick={() => setPage(page - 1)}
          aria-label="Página anterior"
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={page + 1 >= totalPages}
          onClick={() => setPage(page + 1)}
          aria-label="Próxima página"
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
export function PeriodField({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1.5 sm:w-48">
      <Label htmlFor="fiscal-period">Competência de emissão</Label>
      <Input
        id="fiscal-period"
        type="month"
        min="1900-01"
        max="9998-12"
        value={value}
        onChange={(e) => {
          if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) onChange(e.target.value);
        }}
      />
    </div>
  );
}

export function DirectionField({
  value,
  onChange,
}: {
  readonly value: FiscalDirection;
  readonly onChange: (value: FiscalDirection) => void;
}) {
  return (
    <div className="grid gap-1.5 sm:w-48">
      <Label htmlFor="fiscal-direction">Tipo de NF-e</Label>
      <select
        id="fiscal-direction"
        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value as FiscalDirection)}
      >
        <option value="received">Recebidas</option>
        <option value="issued">Emitidas</option>
      </select>
    </div>
  );
}
