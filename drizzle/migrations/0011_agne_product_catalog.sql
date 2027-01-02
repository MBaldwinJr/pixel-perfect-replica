-- Immutable AGNE 5067 catalog snapshots, independent of the manual fiscal master.
create table public.fiscal_erp_product_imports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  report_company text not null check (char_length(report_company) between 1 and 200 and report_company !~ '[[:cntrl:]]'),
  page_count integer not null check (page_count between 1 and 400),
  row_count integer not null check (row_count between 1 and 20000),
  source_sha256 text not null check (source_sha256 ~ '^[a-f0-9]{64}$'),
  rows_digest text not null check (rows_digest ~ '^[a-f0-9]{64}$'),
  imported_by uuid not null references auth.users(id),
  imported_at timestamptz not null default now(),
  unique (company_id, source_sha256),
  unique (company_id, id)
);
create table public.fiscal_erp_product_rows (
  company_id uuid not null,
  import_id uuid not null,
  sku text not null check (sku ~ '^[0-9]{1,18}$'),
  barcode text check (char_length(barcode) between 1 and 80 and barcode !~ '[[:cntrl:]]'),
  description text not null check (char_length(description) between 1 and 200 and description !~ '[[:cntrl:]]'),
  ncm text not null check (ncm ~ '^[0-9]{8}$'),
  cest text check (cest ~ '^[0-9]{7}$'),
  st_flag text not null check (st_flag in ('S','N')),
  icms_rate numeric(15,2) not null,
  mva_rate numeric(15,2) not null,
  base_reduction numeric(15,2) not null,
  last_purchase numeric(15,2) not null,
  real_cost numeric(15,2) not null,
  sale_price numeric(15,2) not null,
  source_page integer not null check (source_page between 1 and 400),
  primary key (company_id, import_id, sku),
  foreign key (company_id,import_id) references public.fiscal_erp_product_imports(company_id,id)
);
create index fiscal_erp_imports_recent on public.fiscal_erp_product_imports(company_id,imported_at desc,id);
create index fiscal_erp_rows_description on public.fiscal_erp_product_rows(company_id,import_id,description,sku);
create index fiscal_erp_rows_barcode on public.fiscal_erp_product_rows(company_id,import_id,barcode);
alter table public.fiscal_erp_product_imports enable row level security;
alter table public.fiscal_erp_product_rows enable row level security;
revoke all on public.fiscal_erp_product_imports,public.fiscal_erp_product_rows from public,anon,authenticated,service_role;
grant select on public.fiscal_erp_product_imports,public.fiscal_erp_product_rows to authenticated;
grant select,insert on public.fiscal_erp_product_imports,public.fiscal_erp_product_rows to service_role;
create policy agne_imports_read on public.fiscal_erp_product_imports for select to authenticated using
  (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));
create policy agne_rows_read on public.fiscal_erp_product_rows for select to authenticated using
  (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));

-- Source SHA is claimed by the browser, whereas rows_digest covers the server's received normalized rows.
create function public.import_agne_product_report(_company_id uuid,_actor_id uuid,_source_hash text,_report_company text,_page_count integer,_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
  snapshot_id uuid;
  digest_value text;
  existing public.fiscal_erp_product_imports%rowtype;
  total integer;
begin
  if _company_id is null or _actor_id is null or _source_hash is null or _source_hash !~ '^[a-f0-9]{64}$'
    or _report_company is null or char_length(_report_company) not between 1 and 200 or _report_company ~ '[[:cntrl:]]'
    or _page_count is null or _page_count not between 1 and 400
    or jsonb_typeof(_rows) is distinct from 'array' or octet_length(_rows::text)>8388608 then
    raise exception 'Relatório inválido.' using errcode='22023';
  end if;
  total:=jsonb_array_length(_rows);
  if total not between 1 and 20000 then raise exception 'Quantidade inválida.' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_company_id::text,0));
  if not exists (
    select 1 from public.user_roles ur join public.profiles p on p.id=ur.user_id
    join public.companies c on c.id=ur.company_id
    where ur.company_id=_company_id and ur.user_id=_actor_id and ur.branch_id is null
    and ur.role in ('admin','fiscal') and ur.active and p.active and c.active
  ) then raise exception 'Acesso negado.' using errcode='42501'; end if;
  digest_value:=encode(sha256(convert_to(_rows::text,'UTF8')),'hex');
  select * into existing from public.fiscal_erp_product_imports where company_id=_company_id and source_sha256=_source_hash;
  if found then
    if existing.rows_digest<>digest_value or existing.report_company<>_report_company or existing.page_count<>_page_count then
      raise exception 'Conflito de conteúdo.' using errcode='23505';
    end if;
    return jsonb_build_object('id',existing.id,'outcome','duplicate','count',existing.row_count);
  end if;
  if exists (
    select 1 from jsonb_array_elements(_rows) as r(value)
    where jsonb_typeof(r.value) is distinct from 'object'
    or coalesce(r.value->>'source_page','') !~ '^[0-9]{1,3}$'
    or case when coalesce(r.value->>'source_page','') ~ '^[0-9]{1,3}$'
       then (r.value->>'source_page')::integer not between 1 and _page_count else true end
    or exists (select 1 from unnest(array['icms_rate','mva_rate','base_reduction','last_purchase','real_cost','sale_price']) as k(key)
      where jsonb_typeof(r.value->k.key) is distinct from 'string' or coalesce(r.value->>k.key,'') !~ '^-?[0-9]{1,13}\.[0-9]{2}$')
  ) then raise exception 'Linhas inválidas.' using errcode='22023'; end if;
  insert into public.fiscal_erp_product_imports(company_id,report_company,page_count,row_count,source_sha256,rows_digest,imported_by)
    values(_company_id,_report_company,_page_count,total,_source_hash,digest_value,_actor_id) returning id into snapshot_id;
  insert into public.fiscal_erp_product_rows(company_id,import_id,sku,barcode,description,ncm,cest,st_flag,icms_rate,mva_rate,base_reduction,last_purchase,real_cost,sale_price,source_page)
    select _company_id,snapshot_id,r.sku,r.barcode,r.description,r.ncm,r.cest,r.st_flag,r.icms_rate::numeric,r.mva_rate::numeric,
      r.base_reduction::numeric,r.last_purchase::numeric,r.real_cost::numeric,r.sale_price::numeric,r.source_page
    from jsonb_to_recordset(_rows) as r(sku text,barcode text,description text,ncm text,cest text,st_flag text,icms_rate text,mva_rate text,
      base_reduction text,last_purchase text,real_cost text,sale_price text,source_page integer);
  insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
    values(_company_id,_actor_id,'import','fiscal_erp_product_imports',snapshot_id,jsonb_build_object('row_count',total,'page_count',_page_count,'source_sha256',_source_hash,'rows_digest',digest_value));
  return jsonb_build_object('id',snapshot_id,'outcome','imported','count',total);
end;
$$;
revoke all on function public.import_agne_product_report(uuid,uuid,text,text,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_agne_product_report(uuid,uuid,text,text,integer,jsonb) to service_role;
