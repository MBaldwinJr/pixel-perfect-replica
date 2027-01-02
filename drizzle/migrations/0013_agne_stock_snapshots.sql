-- Immutable, store-specific AGNE 5055 inventory evidence. No ERP or master-data writes.
create table public.fiscal_erp_stock_imports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  report_company text not null check (char_length(report_company) between 1 and 200 and report_company !~ '[[:cntrl:]]'),
  page_count integer not null check (page_count between 1 and 400),
  page_dates jsonb not null check (jsonb_typeof(page_dates)='array' and jsonb_array_length(page_dates)=page_count),
  row_count integer not null check (row_count between 1 and 20000),
  store_code text not null check (store_code ~ '^[0-9]{1,18}$'),
  store_name text not null check (char_length(store_name) between 1 and 200 and store_name !~ '[[:cntrl:]]'),
  reported_quantity numeric(20,2) not null,reported_cost numeric(20,2) not null,reported_wholesale numeric(20,2) not null,reported_retail numeric(20,2) not null,
  rows_quantity numeric(20,2) not null,
  rows_cost numeric(20,2) not null,
  rows_wholesale numeric(20,2) not null,
  rows_retail numeric(20,2) not null,
  positive_count integer not null check (positive_count>=0),
  negative_count integer not null check (negative_count>=0),
  zero_count integer not null check (zero_count>=0),
  positive_zero_cost_count integer not null check (positive_zero_cost_count>=0 and positive_zero_cost_count<=positive_count),
  joined_reference_count integer not null check (joined_reference_count>=0 and joined_reference_count<=row_count),
  source_sha256 text not null check (source_sha256 ~ '^[a-f0-9]{64}$'),
  rows_digest text not null check (rows_digest ~ '^[a-f0-9]{64}$'),
  imported_by uuid not null references auth.users(id),
  imported_at timestamptz not null default now(),
  check (positive_count+negative_count+zero_count=row_count),
  unique(company_id,source_sha256), unique(company_id,id)
);
create table public.fiscal_erp_stock_rows (
  company_id uuid not null,
  import_id uuid not null,
  sku text not null check (sku ~ '^[0-9]{1,18}$'),
  description text not null check (char_length(description) between 1 and 250 and description !~ '[[:cntrl:]]'),
  reference text check (char_length(reference) between 1 and 100 and reference !~ '[[:cntrl:]]'),
  reference_joined boolean not null check (not reference_joined or reference is null),
  barcode text check (char_length(barcode) between 1 and 80 and barcode !~ '[[:cntrl:]]'),
  unit text not null check (char_length(unit) between 1 and 10 and unit !~ '[[:cntrl:]]'),
  quantity numeric(15,2) not null,unit_cost numeric(15,2) not null,total_cost numeric(15,2) not null,wholesale_price numeric(15,2) not null,total_wholesale numeric(15,2) not null,retail_price numeric(15,2) not null,total_retail numeric(15,2) not null,
  flag text not null check (char_length(flag) between 1 and 10 and flag !~ '[[:cntrl:]]'),
  source_page integer not null check (source_page between 1 and 400),
  primary key(company_id,import_id,sku),
  foreign key(company_id,import_id) references public.fiscal_erp_stock_imports(company_id,id)
);
create index fiscal_erp_stock_imports_recent on public.fiscal_erp_stock_imports(company_id,imported_at desc,id);
create index fiscal_erp_stock_rows_description on public.fiscal_erp_stock_rows(company_id,import_id,description,sku);
alter table public.fiscal_erp_stock_imports enable row level security;
alter table public.fiscal_erp_stock_rows enable row level security;
revoke all on public.fiscal_erp_stock_imports,public.fiscal_erp_stock_rows from public,anon,authenticated,service_role;
grant select on public.fiscal_erp_stock_imports,public.fiscal_erp_stock_rows to authenticated;
grant select,insert on public.fiscal_erp_stock_imports,public.fiscal_erp_stock_rows to service_role;
create policy agne_stock_imports_read on public.fiscal_erp_stock_imports for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));
create policy agne_stock_rows_read on public.fiscal_erp_stock_rows for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));

create function public.import_agne_stock_report(_company_id uuid,_actor_id uuid,_source_hash text,_report_company text,_page_count integer,_page_dates jsonb,_summary jsonb,_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
  snapshot_id uuid;
  digest_value text;
  existing public.fiscal_erp_stock_imports%rowtype;
  stats_row record;
  total integer;
begin
  if _company_id is null or _actor_id is null or _source_hash is null or _source_hash !~ '^[a-f0-9]{64}$'
    or _report_company is null or char_length(_report_company) not between 1 and 200 or _report_company ~ '[[:cntrl:]]'
    or _page_count is null or _page_count not between 1 and 400
    or jsonb_typeof(_page_dates) is distinct from 'array' or jsonb_typeof(_summary) is distinct from 'object'
    or jsonb_typeof(_rows) is distinct from 'array' or octet_length(_rows::text)>8388608 then
    raise exception 'Relatório inválido.' using errcode='22023';
  end if;
  total:=jsonb_array_length(_rows);
  if total not between 1 and 20000 or jsonb_array_length(_page_dates)<>_page_count then
    raise exception 'Quantidade inválida.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(_company_id::text,0));
  if not exists (
    select 1 from public.user_roles ur join public.profiles p on p.id=ur.user_id
    join public.companies c on c.id=ur.company_id
    where ur.company_id=_company_id and ur.user_id=_actor_id and ur.branch_id is null
    and ur.role in ('admin','fiscal') and ur.active and p.active and c.active
  ) then raise exception 'Acesso negado.' using errcode='42501'; end if;
  if exists (select 1 from jsonb_array_elements(_page_dates) d(v)
    where jsonb_typeof(v) is distinct from 'string' or (v#>>'{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$')
  then raise exception 'Datas inválidas.' using errcode='22023'; end if;
  if exists (select 1 from jsonb_array_elements_text(_page_dates) with ordinality d(v,n)
    where to_char(v::timestamp,'YYYY-MM-DD"T"HH24:MI:SS')<>v
    or left(v,10)<>left(_page_dates->>0,10)
    or (n>1 and v < (_page_dates->>((n-2)::int))))
  then raise exception 'Datas inconsistentes.' using errcode='22023'; end if;
  if not (_summary ?& array['store_code','store_name','reported_quantity','reported_cost','reported_wholesale','reported_retail'])
    or _summary-array['store_code','store_name','reported_quantity','reported_cost','reported_wholesale','reported_retail']<>'{}'::jsonb
    or jsonb_typeof(_summary->'store_code') is distinct from 'string' or (_summary->>'store_code') !~ '^[0-9]{1,18}$'
    or substring(_report_company from '^([0-9]+)[[:space:]]*-') is distinct from _summary->>'store_code'
    or jsonb_typeof(_summary->'store_name') is distinct from 'string'
    or jsonb_typeof(_summary->'reported_quantity') is distinct from 'string' or (_summary->>'reported_quantity') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'reported_cost') is distinct from 'string' or (_summary->>'reported_cost') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'reported_wholesale') is distinct from 'string' or (_summary->>'reported_wholesale') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'reported_retail') is distinct from 'string' or (_summary->>'reported_retail') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
  then raise exception 'Resumo inválido.' using errcode='22023'; end if;
  if exists (select 1 from jsonb_array_elements(_rows) r(value)
    where jsonb_typeof(r.value) is distinct from 'object'
    or case when jsonb_typeof(r.value)='object' then
       not (r.value ?& array['sku','description','reference','reference_joined','barcode','unit','quantity','unit_cost','total_cost','wholesale_price','total_wholesale','retail_price','total_retail','flag','source_page']) or r.value-array['sku','description','reference','reference_joined','barcode','unit','quantity','unit_cost','total_cost','wholesale_price','total_wholesale','retail_price','total_retail','flag','source_page'] <> '{}'::jsonb
       else true end
    or jsonb_typeof(r.value->'sku') is distinct from 'string' or (r.value->>'sku') !~ '^[0-9]{1,18}$'
    or jsonb_typeof(r.value->'description') is distinct from 'string'
    or jsonb_typeof(r.value->'reference') not in ('null','string')
    or jsonb_typeof(r.value->'reference_joined') is distinct from 'boolean'
    or jsonb_typeof(r.value->'barcode') not in ('null','string')
    or jsonb_typeof(r.value->'unit') is distinct from 'string' or jsonb_typeof(r.value->'flag') is distinct from 'string'
    or jsonb_typeof(r.value->'quantity') is distinct from 'string' or (r.value->>'quantity') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'unit_cost') is distinct from 'string' or (r.value->>'unit_cost') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'total_cost') is distinct from 'string' or (r.value->>'total_cost') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'wholesale_price') is distinct from 'string' or (r.value->>'wholesale_price') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'total_wholesale') is distinct from 'string' or (r.value->>'total_wholesale') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'retail_price') is distinct from 'string' or (r.value->>'retail_price') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'total_retail') is distinct from 'string' or (r.value->>'total_retail') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'source_page') is distinct from 'number'
    or (r.value->>'source_page') !~ '^[0-9]{1,3}$'
  ) then raise exception 'Linhas inválidas.' using errcode='22023'; end if;
  if exists (select 1 from jsonb_to_recordset(_rows) as r(source_page integer) where source_page not between 1 and _page_count)
    or exists (select 1 from generate_series(1,_page_count) p(n)
      left join (select source_page,count(*) as total from jsonb_to_recordset(_rows) as r(source_page integer) group by source_page) x on x.source_page=p.n
      where coalesce(x.total,0) not between 1 and 43 or (p.n<_page_count and x.total<>43))
    then raise exception 'Páginas incompletas.' using errcode='22023'; end if;
  digest_value:=encode(sha256(convert_to(jsonb_build_object('rows',_rows,'summary',_summary,'dates',_page_dates,'company',_report_company,'pages',_page_count)::text,'UTF8')),'hex');
  select * into existing from public.fiscal_erp_stock_imports where company_id=_company_id and source_sha256=_source_hash;
  if found then
    if existing.rows_digest<>digest_value then raise exception 'Conflito de conteúdo.' using errcode='23505'; end if;
    return jsonb_build_object('id',existing.id,'outcome','duplicate','count',existing.row_count);
  end if;
  select sum(quantity) as qty,sum(total_cost) as cost,sum(total_wholesale) as wholesale,sum(total_retail) as retail,
    count(*) filter(where quantity>0) as positive,count(*) filter(where quantity<0) as negative,
    count(*) filter(where quantity=0) as zero,count(*) filter(where quantity>0 and unit_cost=0) as zero_cost,
    count(*) filter(where reference_joined) as joined into stats_row
  from jsonb_to_recordset(_rows) as r(quantity numeric,total_cost numeric,total_wholesale numeric,total_retail numeric,unit_cost numeric,reference_joined boolean);
  insert into public.fiscal_erp_stock_imports(company_id,report_company,page_count,page_dates,row_count,store_code,store_name,reported_quantity,reported_cost,reported_wholesale,reported_retail,
    rows_quantity,rows_cost,rows_wholesale,rows_retail,positive_count,negative_count,zero_count,positive_zero_cost_count,joined_reference_count,source_sha256,rows_digest,imported_by)
    values(_company_id,_report_company,_page_count,_page_dates,total,_summary->>'store_code',_summary->>'store_name',
      (_summary->>'reported_quantity')::numeric,(_summary->>'reported_cost')::numeric,(_summary->>'reported_wholesale')::numeric,(_summary->>'reported_retail')::numeric,
      stats_row.qty,stats_row.cost,stats_row.wholesale,stats_row.retail,stats_row.positive,stats_row.negative,stats_row.zero,stats_row.zero_cost,stats_row.joined,
      _source_hash,digest_value,_actor_id) returning id into snapshot_id;
  insert into public.fiscal_erp_stock_rows(company_id,import_id,sku,description,reference,reference_joined,barcode,unit,quantity,unit_cost,total_cost,wholesale_price,total_wholesale,retail_price,total_retail,flag,source_page)
    select _company_id,snapshot_id,r.sku,r.description,r.reference,r.reference_joined,r.barcode,r.unit,r.quantity,r.unit_cost,r.total_cost,r.wholesale_price,r.total_wholesale,r.retail_price,r.total_retail,r.flag,r.source_page
    from jsonb_to_recordset(_rows) as r(sku text,description text,reference text,reference_joined boolean,barcode text,unit text,quantity numeric,unit_cost numeric,total_cost numeric,wholesale_price numeric,total_wholesale numeric,retail_price numeric,total_retail numeric,flag text,source_page integer);
  insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
    values(_company_id,_actor_id,'import','fiscal_erp_stock_imports',snapshot_id,jsonb_build_object('row_count',total,'page_count',_page_count,'source_sha256',_source_hash,'rows_digest',digest_value));
  return jsonb_build_object('id',snapshot_id,'outcome','imported','count',total);
end;
$$;
revoke all on function public.import_agne_stock_report(uuid,uuid,text,text,integer,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_agne_stock_report(uuid,uuid,text,text,integer,jsonb,jsonb,jsonb) to service_role;

-- Explicit snapshot comparison; security invoker keeps both sides subject to RLS.
create function public.agne_stock_catalog_coverage(_company_id uuid,_stock_id uuid,_product_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare result jsonb;
begin
  if not exists(select 1 from public.fiscal_erp_stock_imports where company_id=_company_id and id=_stock_id)
    or not exists(select 1 from public.fiscal_erp_product_imports where company_id=_company_id and id=_product_id)
  then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
  select jsonb_build_object('stock',count(*),'matched',count(p.sku),'unmatched',count(*)-count(p.sku)) into result
  from public.fiscal_erp_stock_rows s left join public.fiscal_erp_product_rows p
    on p.company_id=s.company_id and p.import_id=_product_id and p.sku=s.sku
  where s.company_id=_company_id and s.import_id=_stock_id;
  return result;
end;
$$;
revoke all on function public.agne_stock_catalog_coverage(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.agne_stock_catalog_coverage(uuid,uuid,uuid) to authenticated;
