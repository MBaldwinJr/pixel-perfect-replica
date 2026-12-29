-- Immutable AGNE 0004 supplier snapshots; keep manual suppliers and NF-e unchanged.
create table public.fiscal_erp_supplier_imports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  report_company text not null check (char_length(report_company) between 1 and 200 and report_company !~ '[[:cntrl:]]'),
  report_date timestamp without time zone not null,
  page_count integer not null check (page_count between 1 and 400),
  row_count integer not null check (row_count between 1 and 20000),
  source_sha256 text not null check (source_sha256 ~ '^[a-f0-9]{64}$'),
  rows_digest text not null check (rows_digest ~ '^[a-f0-9]{64}$'),
  imported_by uuid not null references auth.users(id),
  imported_at timestamptz not null default now(),
  unique(company_id,source_sha256),
  unique(company_id,id)
);
create table public.fiscal_erp_supplier_rows (
  company_id uuid not null,
  import_id uuid not null,
  code text not null check (code ~ '^[0-9]{1,18}$'),
  name text not null check (char_length(name) between 1 and 200 and name !~ '[[:cntrl:]]'),
  person_type text check (person_type in ('legal','natural')),
  document_kind text not null check (document_kind in ('cnpj','cpf','none')),
  cnpj text check (cnpj ~ '^[0-9]{14}$'),
  cnpj_valid boolean generated always as (fiscal_private.valid_cnpj(cnpj)) stored,
  status text not null check (status in ('active','inactive')),
  source_page integer not null check (source_page between 1 and 400),
  printed_page integer not null check (printed_page between 1 and 800),
  check ((document_kind='cnpj')=(cnpj is not null)),
  primary key(company_id,import_id,code),
  foreign key(company_id,import_id) references public.fiscal_erp_supplier_imports(company_id,id)
);
create index fiscal_erp_supplier_imports_recent on public.fiscal_erp_supplier_imports(company_id,imported_at desc,id);
create index fiscal_erp_supplier_rows_name on public.fiscal_erp_supplier_rows(company_id,import_id,name,code);
create index fiscal_erp_supplier_rows_cnpj on public.fiscal_erp_supplier_rows(company_id,import_id,cnpj) where cnpj is not null;
alter table public.fiscal_erp_supplier_imports enable row level security;
alter table public.fiscal_erp_supplier_rows enable row level security;
revoke all on public.fiscal_erp_supplier_imports,public.fiscal_erp_supplier_rows from public,anon,authenticated,service_role;
grant select on public.fiscal_erp_supplier_imports,public.fiscal_erp_supplier_rows to authenticated;
grant select,insert on public.fiscal_erp_supplier_imports,public.fiscal_erp_supplier_rows to service_role;
create policy agne_supplier_imports_read on public.fiscal_erp_supplier_imports for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));
create policy agne_supplier_rows_read on public.fiscal_erp_supplier_rows for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));

create function public.import_agne_supplier_report(_company_id uuid,_actor_id uuid,_source_hash text,_report_company text,_report_date text,_page_count integer,_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
  snapshot_id uuid;
  digest_value text;
  report_ts timestamp without time zone;
  existing public.fiscal_erp_supplier_imports%rowtype;
  total integer;
begin
  if _company_id is null or _actor_id is null or _source_hash is null or _source_hash !~ '^[a-f0-9]{64}$'
    or _report_company is null or char_length(_report_company) not between 1 and 200 or _report_company ~ '[[:cntrl:]]'
    or _report_date is null or _report_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$'
    or _page_count is null or _page_count not between 1 and 400
    or jsonb_typeof(_rows) is distinct from 'array' or octet_length(_rows::text)>8388608 then
    raise exception 'Relatório inválido.' using errcode='22023';
  end if;
  report_ts:=_report_date::timestamp;
  if to_char(report_ts,'YYYY-MM-DD"T"HH24:MI:SS')<>_report_date then
    raise exception 'Data inválida.' using errcode='22023';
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
  -- The only document value allowed is a 14-digit CNPJ. Unknown fields,
  -- including full CPF fields, are rejected rather than stored in a digest.
  if exists (
    select 1 from jsonb_array_elements(_rows) r(value)
    where jsonb_typeof(r.value) is distinct from 'object'
    or case when jsonb_typeof(r.value)='object' then
       not (r.value ?& array['code','name','person_type','document_kind','cnpj','status','source_page','printed_page'])
       or r.value-array['code','name','person_type','document_kind','cnpj','status','source_page','printed_page'] <> '{}'::jsonb
       else true end
    or jsonb_typeof(r.value->'code') is distinct from 'string'
    or jsonb_typeof(r.value->'name') is distinct from 'string'
    or coalesce(r.value->>'code','') !~ '^[0-9]{1,18}$'
    or jsonb_typeof(r.value->'person_type') not in ('string','null')
    or jsonb_typeof(r.value->'document_kind') is distinct from 'string'
    or jsonb_typeof(r.value->'status') is distinct from 'string'
    or jsonb_typeof(r.value->'cnpj') not in ('string','null')
    or (r.value->>'document_kind'='cnpj') is distinct from (r.value->>'cnpj' is not null)
    or (r.value->>'cnpj' is not null and r.value->>'cnpj' !~ '^[0-9]{14}$')
    or jsonb_typeof(r.value->'source_page') is distinct from 'number'
    or jsonb_typeof(r.value->'printed_page') is distinct from 'number'
    or coalesce(r.value->>'source_page','') !~ '^[0-9]{1,3}$'
    or coalesce(r.value->>'printed_page','') !~ '^[0-9]{1,3}$'
  ) then raise exception 'Linhas inválidas.' using errcode='22023'; end if;
  if exists (
    select 1 from jsonb_to_recordset(_rows) as r(source_page integer,printed_page integer)
    where source_page not between 1 and _page_count or printed_page not between 1 and 800
  ) or exists (
    select 1 from generate_series(1,_page_count) as p(n)
    left join (select source_page,count(*) as total,count(distinct printed_page) as labels
      from jsonb_to_recordset(_rows) as r(source_page integer,printed_page integer) group by source_page) x
      on x.source_page=p.n
    where coalesce(x.total,0) not between 1 and 52 or (p.n<_page_count and x.total<>52) or x.labels<>1
  ) or exists (
    select 1 from (select bool_and(source_page=printed_page) as sequential,
      bool_and(printed_page=case when source_page=1 then 1 else (source_page-1)*2 end) as rave_double
      from jsonb_to_recordset(_rows) as r(source_page integer,printed_page integer)) x
    where not sequential and not rave_double
  ) then raise exception 'Numeração ou quantidade de linhas inválidas.' using errcode='22023'; end if;
  digest_value:=encode(sha256(convert_to(_rows::text,'UTF8')),'hex');
  select * into existing from public.fiscal_erp_supplier_imports where company_id=_company_id and source_sha256=_source_hash;
  if found then
    if existing.rows_digest<>digest_value or existing.report_company<>_report_company or existing.report_date<>report_ts or existing.page_count<>_page_count then
      raise exception 'Conflito de conteúdo.' using errcode='23505';
    end if;
    return jsonb_build_object('id',existing.id,'outcome','duplicate','count',existing.row_count);
  end if;
  insert into public.fiscal_erp_supplier_imports(company_id,report_company,report_date,page_count,row_count,source_sha256,rows_digest,imported_by)
    values(_company_id,_report_company,report_ts,_page_count,total,_source_hash,digest_value,_actor_id) returning id into snapshot_id;
  insert into public.fiscal_erp_supplier_rows(company_id,import_id,code,name,person_type,document_kind,cnpj,status,source_page,printed_page)
    select _company_id,snapshot_id,r.code,r.name,r.person_type,r.document_kind,r.cnpj,r.status,r.source_page,r.printed_page
    from jsonb_to_recordset(_rows) as r(code text,name text,person_type text,document_kind text,cnpj text,status text,source_page integer,printed_page integer);
  insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
    values(_company_id,_actor_id,'import','fiscal_erp_supplier_imports',snapshot_id,jsonb_build_object('row_count',total,'page_count',_page_count,'source_sha256',_source_hash,'rows_digest',digest_value));
  return jsonb_build_object('id',snapshot_id,'outcome','imported','count',total);
end;
$$;
revoke all on function public.import_agne_supplier_report(uuid,uuid,text,text,text,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_agne_supplier_report(uuid,uuid,text,text,text,integer,jsonb) to service_role;
