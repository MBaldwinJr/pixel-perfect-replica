-- P1: additive fiscal evidence foundation. Apply only after P0, first to a
-- disposable/staging database. No tax credit, liability or legal conclusion is generated.
create schema fiscal_private;
revoke all on schema fiscal_private from public, anon, authenticated;
grant usage on schema fiscal_private to authenticated;

-- RLS requires a company-wide role, not a branch-only role. The existing
-- authorization helper verifies active account/company; the own-role lookup
-- additionally requires branch_id IS NULL. This function is SECURITY INVOKER.
create function fiscal_private.has_company_wide_role(_company_id uuid, _roles public.app_role[])
returns boolean language sql stable security invoker set search_path = pg_catalog as $$
  select public.has_company_role(_company_id, _roles) and exists (
    select 1 from public.user_roles ur
    where ur.company_id = _company_id and ur.user_id = (select auth.uid())
      and ur.active and ur.branch_id is null and ur.role = any(_roles)
  );
$$;
revoke all on function fiscal_private.has_company_wide_role(uuid,public.app_role[]) from public, anon, authenticated;
grant execute on function fiscal_private.has_company_wide_role(uuid,public.app_role[]) to authenticated;

create function fiscal_private.valid_cnpj(_value text)
returns boolean language plpgsql immutable strict security invoker set search_path = pg_catalog as $$
declare base text; i integer; digit integer; weight integer; total integer; remainder integer;
begin
  if _value !~ '^[A-Z0-9]{12}[0-9]{2}$' or _value ~ '^([0-9])\1{13}$' then return false; end if;
  base := substr(_value, 1, 12);
  for digit in 1..2 loop
    total := 0; weight := 2;
    for i in reverse length(base)..1 loop
      total := total + (ascii(substr(base,i,1))-48)*weight;
      weight := case when weight=9 then 2 else weight+1 end;
    end loop;
    remainder := total % 11;
    base := base || case when remainder < 2 then '0' else (11-remainder)::text end;
  end loop;
  return base = _value;
end;
$$;
revoke all on function fiscal_private.valid_cnpj(text) from public, anon, authenticated;
grant execute on function fiscal_private.valid_cnpj(text) to authenticated, service_role;
grant usage on schema fiscal_private to service_role;

create table public.fiscal_suppliers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  cnpj text not null check (fiscal_private.valid_cnpj(cnpj)),
  legal_name text not null check (length(btrim(legal_name)) between 2 and 200),
  trade_name text check (trade_name is null or length(trade_name) between 1 and 200),
  state text not null check (state in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id,cnpj)
);
create index fiscal_suppliers_company_name_idx on public.fiscal_suppliers(company_id,legal_name,id);

create table public.fiscal_products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  sku text not null check (length(btrim(sku)) between 1 and 80 and sku=btrim(sku)),
  description text not null check (length(btrim(description)) between 2 and 200),
  unit text not null check (length(btrim(unit)) between 1 and 10),
  ncm text check (ncm is null or ncm ~ '^[0-9]{8}$'),
  cest text check (cest is null or cest ~ '^[0-9]{7}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index fiscal_products_company_sku_idx on public.fiscal_products(company_id,lower(sku));
create index fiscal_products_company_desc_idx on public.fiscal_products(company_id,description,id);

create table public.fiscal_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  access_key text not null check (access_key ~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$'),
  issued_at timestamptz not null,
  issue_date date not null,
  series text not null check (series ~ '^[0-9]{1,3}$'),
  number text not null check (number ~ '^[0-9]{1,9}$'),
  issuer_cnpj text not null check (fiscal_private.valid_cnpj(issuer_cnpj)),
  issuer_name text not null check (length(issuer_name) between 2 and 200),
  recipient_cnpj text not null check (fiscal_private.valid_cnpj(recipient_cnpj)),
  protocol text not null check (protocol ~ '^[0-9]{15,17}$'),
  status_code text not null check (status_code in ('100','150')),
  invoice_total numeric(15,2) not null check (invoice_total >= 0),
  product_total numeric(15,2) not null check (product_total >= 0),
  invoice_total_rtc numeric(15,2) check (invoice_total_rtc >= 0),
  freight numeric(15,2) check (freight >= 0),
  discount numeric(15,2) check (discount >= 0),
  icms numeric(15,2) check (icms >= 0),
  icms_st numeric(15,2) check (icms_st >= 0),
  ipi numeric(15,2) check (ipi >= 0),
  pis numeric(15,2) check (pis >= 0),
  cofins numeric(15,2) check (cofins >= 0),
  ibs numeric(15,2) check (ibs >= 0),
  cbs numeric(15,2) check (cbs >= 0),
  item_count integer not null check (item_count between 1 and 990),
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  imported_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (company_id,access_key),
  unique (company_id,id)
);
create index fiscal_documents_company_date_idx on public.fiscal_documents(company_id,issue_date desc,id);
create index fiscal_documents_company_issuer_idx on public.fiscal_documents(company_id,issuer_cnpj);

create table public.fiscal_document_items (
  company_id uuid not null,
  document_id uuid not null,
  line integer not null check (line between 1 and 990),
  supplier_code text not null check (length(supplier_code) between 1 and 60),
  description text not null check (length(description) between 1 and 120),
  ncm text not null check (ncm ~ '^([0-9]{8}|00)$'),
  cest text check (cest ~ '^[0-9]{7}$'),
  cfop text not null check (cfop ~ '^[0-9]{4}$'),
  unit text not null check (length(unit) between 1 and 6),
  quantity numeric(15,4) not null check (quantity >= 0),
  unit_price numeric(21,10) not null check (unit_price >= 0),
  product_total numeric(15,2) not null check (product_total >= 0),
  icms_code text check (icms_code ~ '^[0-9]{2,3}$'),
  pis_code text check (pis_code ~ '^[0-9]{2}$'),
  cofins_code text check (cofins_code ~ '^[0-9]{2}$'),
  ibs_cbs_code text check (ibs_cbs_code ~ '^[0-9]{3}$'),
  tax_class text check (tax_class ~ '^[0-9]{6}$'),
  primary key (document_id,line),
  foreign key(company_id,document_id) references public.fiscal_documents(company_id,id) on delete restrict
);

create index fiscal_items_company_document_idx on public.fiscal_document_items(company_id,document_id,line);

-- Raw XML is never exposed by PostgREST table grants to browser users.
create table public.fiscal_document_sources (
  company_id uuid not null,
  document_id uuid primary key,
  xml_text text not null check (octet_length(xml_text) between 1 and 2097152),
  foreign key(company_id,document_id) references public.fiscal_documents(company_id,id) on delete restrict
);

alter table public.fiscal_suppliers enable row level security;
alter table public.fiscal_products enable row level security;
alter table public.fiscal_documents enable row level security;
alter table public.fiscal_document_items enable row level security;
alter table public.fiscal_document_sources enable row level security;

revoke all on public.fiscal_suppliers,public.fiscal_products,public.fiscal_documents,
  public.fiscal_document_items,public.fiscal_document_sources from public,anon,authenticated,service_role;
grant select on public.fiscal_suppliers,public.fiscal_products,public.fiscal_documents,public.fiscal_document_items to authenticated;
grant insert (company_id,cnpj,legal_name,trade_name,state,active) on public.fiscal_suppliers to authenticated;
grant update (legal_name,trade_name,state,active) on public.fiscal_suppliers to authenticated;
grant insert (company_id,sku,description,unit,ncm,cest,active) on public.fiscal_products to authenticated;
grant update (description,unit,ncm,cest,active) on public.fiscal_products to authenticated;
grant select,insert on public.fiscal_documents,public.fiscal_document_items to service_role;
grant insert,select on public.fiscal_document_sources to service_role;

create policy fiscal_supplier_read on public.fiscal_suppliers for select to authenticated using
  (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));
create policy fiscal_supplier_insert on public.fiscal_suppliers for insert to authenticated with check
  (fiscal_private.has_company_wide_role(company_id,array['admin','fiscal','compras']::public.app_role[]));
create policy fiscal_supplier_update on public.fiscal_suppliers for update to authenticated using
  (fiscal_private.has_company_wide_role(company_id,array['admin','fiscal','compras']::public.app_role[])) with check
  (fiscal_private.has_company_wide_role(company_id,array['admin','fiscal','compras']::public.app_role[]));

create policy fiscal_product_read on public.fiscal_products for select to authenticated using
  (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','comercial','auditor']::public.app_role[]));
create policy fiscal_product_insert on public.fiscal_products for insert to authenticated with check
  (fiscal_private.has_company_wide_role(company_id,array['admin','fiscal','compras']::public.app_role[]));
create policy fiscal_product_update on public.fiscal_products for update to authenticated using
  (fiscal_private.has_company_wide_role(company_id,array['admin','fiscal','compras']::public.app_role[])) with check
  (fiscal_private.has_company_wide_role(company_id,array['admin','fiscal','compras']::public.app_role[]));

create policy fiscal_document_read on public.fiscal_documents for select to authenticated using
  (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','auditor']::public.app_role[]));
create policy fiscal_item_read on public.fiscal_document_items for select to authenticated using
  (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','auditor']::public.app_role[]));

create trigger fiscal_suppliers_updated before update on public.fiscal_suppliers for each row execute function public.set_updated_at();
create trigger fiscal_products_updated before update on public.fiscal_products for each row execute function public.set_updated_at();
create trigger fiscal_suppliers_audit after insert or update on public.fiscal_suppliers for each row execute function public.write_audit_log();
create trigger fiscal_products_audit after insert or update on public.fiscal_products for each row execute function public.write_audit_log();

-- Server authorization preflight uses the same branch-aware policy.
create function public.can_import_fiscal_nfe(_company_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog as $$
  select fiscal_private.has_company_wide_role(_company_id,array['admin','fiscal']::public.app_role[]);
$$;
revoke all on function public.can_import_fiscal_nfe(uuid) from public,anon,authenticated;
grant execute on function public.can_import_fiscal_nfe(uuid) to authenticated;

-- Only trusted server calls this RPC after parsing XML. Rechecks membership
-- under the P0 tenant lock; authenticated clients cannot insert fiscal records.
-- Atomic source, document, items and audit. Idempotent only for identical XML.
create function public.import_fiscal_nfe(_company_id uuid,_actor_id uuid,_xml text,_data jsonb)
returns jsonb language plpgsql security invoker set search_path = pg_catalog as $$
declare
  doc_id uuid;
  source_hash text;
  existing_hash text;
  lines integer;
begin
  if _company_id is null or _actor_id is null or _xml is null or octet_length(_xml) not between 1 and 2097152
    or _xml ~* '<!\s*(DOCTYPE|ENTITY)' or jsonb_typeof(_data) is distinct from 'object'
    or jsonb_typeof(_data->'items') is distinct from 'array' then
    raise exception 'Documento inválido.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(_company_id::text,0));
  if not exists (
    select 1 from public.user_roles ur join public.profiles p on p.id=ur.user_id
    join public.companies c on c.id=ur.company_id
    where ur.company_id=_company_id and ur.user_id=_actor_id and ur.branch_id is null
      and ur.role in ('admin','fiscal') and ur.active and p.active and c.active
  ) then raise exception 'Acesso negado.' using errcode='42501'; end if;

  -- A received invoice must name this company or one of its active branches
  -- as recipient; an arbitrary document cannot be assigned to another tenant.
  if not exists (
    select 1 from public.companies c where c.id=_company_id and c.active and c.cnpj::text=_data->>'recipient_cnpj'
    union all
    select 1 from public.branches b where b.company_id=_company_id and b.active and b.cnpj::text=_data->>'recipient_cnpj'
  ) then raise exception 'CNPJ destinatário não pertence à empresa selecionada.' using errcode='22023'; end if;
  lines := jsonb_array_length(_data->'items');
  if lines not between 1 and 990 then raise exception 'Quantidade de itens inválida.' using errcode='22023'; end if;
  source_hash := encode(sha256(convert_to(_xml,'UTF8')),'hex');

  select id,source_sha256 into doc_id,existing_hash from public.fiscal_documents
    where company_id=_company_id and access_key=_data->>'access_key';
  if found then
    if existing_hash<>source_hash then raise exception 'Chave já importada com conteúdo diferente. Revise o XML.' using errcode='23505'; end if;
    return jsonb_build_object('id',doc_id,'outcome','duplicate');
  end if;

  insert into public.fiscal_documents (
    company_id,access_key,issued_at,issue_date,series,number,issuer_cnpj,issuer_name,recipient_cnpj,
    protocol,status_code,invoice_total,product_total,invoice_total_rtc,freight,discount,
    icms,icms_st,ipi,pis,cofins,ibs,cbs,item_count,source_sha256,imported_by
  ) values (
    _company_id,_data->>'access_key',(_data->>'issued_at')::timestamptz,(_data->>'issue_date')::date,
    _data->>'series',_data->>'number',_data->>'issuer_cnpj',_data->>'issuer_name',_data->>'recipient_cnpj',
    _data->>'protocol',_data->>'status_code',(_data->>'invoice_total')::numeric,(_data->>'product_total')::numeric,
    (_data->>'invoice_total_rtc')::numeric,(_data->>'freight')::numeric,(_data->>'discount')::numeric,
    (_data->>'icms')::numeric,(_data->>'icms_st')::numeric,(_data->>'ipi')::numeric,(_data->>'pis')::numeric,
    (_data->>'cofins')::numeric,(_data->>'ibs')::numeric,(_data->>'cbs')::numeric,lines,source_hash,_actor_id
  ) returning id into doc_id;
  insert into public.fiscal_document_sources(company_id,document_id,xml_text) values(_company_id,doc_id,_xml);
  insert into public.fiscal_document_items (
    company_id,document_id,line,supplier_code,description,ncm,cest,cfop,unit,quantity,unit_price,product_total,
    icms_code,pis_code,cofins_code,ibs_cbs_code,tax_class
  )
  select _company_id,doc_id,t.line,t.supplier_code,t.description,t.ncm,t.cest,t.cfop,t.unit,
    t.quantity,t.unit_price,t.product_total,t.icms_code,t.pis_code,t.cofins_code,t.ibs_cbs_code,t.tax_class
  from jsonb_to_recordset(_data->'items') as t(
    line integer,supplier_code text,description text,ncm text,cest text,cfop text,unit text,
    quantity numeric,unit_price numeric,product_total numeric,icms_code text,pis_code text,
    cofins_code text,ibs_cbs_code text,tax_class text
  );
  insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
    values(_company_id,_actor_id,'import','fiscal_documents',doc_id,
    jsonb_build_object('access_key',_data->>'access_key','source_sha256',source_hash,'item_count',lines));
  return jsonb_build_object('id',doc_id,'outcome','imported');
end;
$$;
revoke all on function public.import_fiscal_nfe(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_fiscal_nfe(uuid,uuid,text,jsonb) to service_role;

-- Evidence only: exact decimal sums serialized as strings, with coverage counts
-- so absent tax fields are never silently treated as zero. Subject to RLS.
create function public.fiscal_document_summary(_company_id uuid,_period date)
returns jsonb language plpgsql stable security invoker set search_path = pg_catalog as $$
declare result jsonb;
begin
  if _period is null or extract(day from _period)<>1 then
    raise exception 'Informe o primeiro dia do mês.' using errcode='22023';
  end if;
  if not fiscal_private.has_company_wide_role(_company_id,array['admin','diretoria','fiscal','auditor']::public.app_role[])
    then raise exception 'Acesso negado.' using errcode='42501'; end if;
  select jsonb_build_object(
    'documents',count(*),'invoice_total',sum(invoice_total)::text,'invoice_total_rtc',sum(invoice_total_rtc)::text,
    'rtc_coverage',count(invoice_total_rtc),
    'taxes',jsonb_build_object(
      'icms',jsonb_build_object('amount',sum(icms)::text,'documents',count(icms)),
      'icms_st',jsonb_build_object('amount',sum(icms_st)::text,'documents',count(icms_st)),
      'ipi',jsonb_build_object('amount',sum(ipi)::text,'documents',count(ipi)),
      'pis',jsonb_build_object('amount',sum(pis)::text,'documents',count(pis)),
      'cofins',jsonb_build_object('amount',sum(cofins)::text,'documents',count(cofins)),
      'ibs',jsonb_build_object('amount',sum(ibs)::text,'documents',count(ibs)),
      'cbs',jsonb_build_object('amount',sum(cbs)::text,'documents',count(cbs))
    )
  ) into result from public.fiscal_documents
    where company_id=_company_id and issue_date>=_period and issue_date<(_period+interval '1 month')::date;
  return result;
end;
$$;
revoke all on function public.fiscal_document_summary(uuid,date) from public,anon,authenticated;
grant execute on function public.fiscal_document_summary(uuid,date) to authenticated;
