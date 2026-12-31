-- Historical FortesReport position evidence: reported figures, not audited accounting costs.
create table public.fiscal_erp_position_imports (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id),
 report_company text not null check(char_length(report_company) between 1 and 200 and report_company !~ '[[:cntrl:]]'),
 report_cnpj text not null check(report_cnpj ~ '^[0-9]{14}$'),
 emitted_at timestamp without time zone not null,
 position_date date not null check(position_date<=emitted_at::date),
 valuation text not null check(valuation in ('Última Compra','Custo Médio')),
 scope text not null check(scope='Sem Filtro de Empresa'),
 page_count integer not null check(page_count between 1 and 500),
 row_count integer not null check(row_count between 1 and 30000),
 declared_quantity numeric(20,2) not null, declared_value numeric(20,2) not null,
 stats jsonb not null check(jsonb_typeof(stats)='object'),
 source_sha256 text not null check(source_sha256 ~ '^[a-f0-9]{64}$'),
 rows_digest text not null check(rows_digest ~ '^[a-f0-9]{64}$'),
 imported_by uuid not null references auth.users(id),
 imported_at timestamptz not null default now(),
 unique(company_id,source_sha256),unique(company_id,id)
);
create table public.fiscal_erp_position_rows (
 company_id uuid not null, import_id uuid not null,
 sku text not null check(sku ~ '^[0-9]{1,18}$'),
 description text not null check(char_length(description) between 1 and 250 and description !~ '[[:cntrl:]]'),
 unit text not null check(char_length(unit) between 1 and 10 and unit !~ '[[:cntrl:]]'),
 quantity numeric(15,2) not null,unit_value numeric(15,2) not null,reported_total numeric(15,2) not null,
 joined_fields boolean not null,source_page integer not null check(source_page between 1 and 500),
 large_flag boolean generated always as (abs(quantity)>=50000 or abs(reported_total)>=1000000) stored,
 negative_flag boolean generated always as (quantity<0 or unit_value<0) stored,
 zero_cost_flag boolean generated always as (quantity>0 and unit_value=0) stored,
 arithmetic_flag boolean generated always as (abs(round(quantity*unit_value,2)-reported_total)>0.01) stored,
 review_flag boolean generated always as (abs(quantity)>=50000 or abs(reported_total)>=1000000 or quantity<0 or unit_value<0 or (quantity>0 and unit_value=0) or abs(round(quantity*unit_value,2)-reported_total)>0.01) stored,
 primary key(company_id,import_id,sku),
 foreign key(company_id,import_id) references public.fiscal_erp_position_imports(company_id,id)
);
create index fiscal_erp_position_imports_recent on public.fiscal_erp_position_imports(company_id,imported_at desc,id);
create index fiscal_erp_position_rows_review on public.fiscal_erp_position_rows(company_id,import_id,review_flag,sku);
alter table public.fiscal_erp_position_imports enable row level security;
alter table public.fiscal_erp_position_rows enable row level security;
revoke all on public.fiscal_erp_position_imports,public.fiscal_erp_position_rows from public,anon,authenticated,service_role;
grant select on public.fiscal_erp_position_imports,public.fiscal_erp_position_rows to authenticated;
grant select,insert on public.fiscal_erp_position_imports,public.fiscal_erp_position_rows to service_role;
create policy agne_position_imports_read on public.fiscal_erp_position_imports for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));
create policy agne_position_rows_read on public.fiscal_erp_position_rows for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));

create function public.import_agne_position_report(_company_id uuid,_actor_id uuid,_source_hash text,_report_company text,_report_cnpj text,_emitted_at timestamp without time zone,_page_count integer,_summary jsonb,_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare snapshot_id uuid; digest_value text; existing public.fiscal_erp_position_imports%rowtype;
 total integer; metadata jsonb; sum_quantity numeric; sum_value numeric; declared_quantity numeric; declared_value numeric; position_date date;
begin
 if _company_id is null or _actor_id is null or _source_hash is null or _source_hash !~ '^[a-f0-9]{64}$'
 or _report_company is null or char_length(_report_company) not between 1 and 200 or _report_cnpj is null or _report_cnpj !~ '^[0-9]{14}$'
 or _emitted_at is null or not isfinite(_emitted_at) or _page_count is null or _page_count not between 1 and 500
 or jsonb_typeof(_summary) is distinct from 'object' or jsonb_typeof(_rows) is distinct from 'array' or octet_length(_rows::text)>8388608
 then raise exception 'Relatório inválido.' using errcode='22023'; end if;
 total:=jsonb_array_length(_rows);
 if total not between 1 and 30000 then raise exception 'Quantidade inválida.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(_company_id::text,0));
 if not exists(select 1 from public.user_roles ur join public.profiles p on p.id=ur.user_id join public.companies c on c.id=ur.company_id
 where ur.company_id=_company_id and ur.user_id=_actor_id and ur.branch_id is null and ur.role in ('admin','fiscal') and ur.active and p.active and c.active)
 then raise exception 'Acesso negado.' using errcode='42501'; end if;
 if not exists(select 1 from public.companies where id=_company_id and regexp_replace(cnpj,'[^0-9]','','g')=_report_cnpj)
 then raise exception 'CNPJ incompatível com a empresa.' using errcode='22023'; end if;
 if not(_summary ?& array['position_date','valuation','scope','item_count','declared_quantity','declared_value'])
 or _summary-array['position_date','valuation','scope','item_count','declared_quantity','declared_value']<>'{}'::jsonb
 or jsonb_typeof(_summary->'position_date') is distinct from 'string' or (_summary->>'position_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 or jsonb_typeof(_summary->'valuation') is distinct from 'string' or (_summary->>'valuation') not in ('Última Compra','Custo Médio')
 or jsonb_typeof(_summary->'scope') is distinct from 'string' or (_summary->>'scope')<>'Sem Filtro de Empresa'
 or jsonb_typeof(_summary->'item_count') is distinct from 'number' or (_summary->>'item_count') is distinct from total::text
 or jsonb_typeof(_summary->'declared_quantity') is distinct from 'string' or (_summary->>'declared_quantity') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
 or jsonb_typeof(_summary->'declared_value') is distinct from 'string' or (_summary->>'declared_value') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
 then raise exception 'Totalizadores inválidos.' using errcode='22023'; end if;
 position_date:=(_summary->>'position_date')::date;
 declared_quantity:=(_summary->>'declared_quantity')::numeric;declared_value:=(_summary->>'declared_value')::numeric;
 if position_date>_emitted_at::date then raise exception 'Data inválida.' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(_rows) r(v)
 where jsonb_typeof(v) is distinct from 'object'
 or case when jsonb_typeof(v)='object' then
 not(v ?& array['sku','description','unit','quantity','unit_value','reported_total','joined_fields','source_page'])
 or v-array['sku','description','unit','quantity','unit_value','reported_total','joined_fields','source_page']<>'{}'::jsonb
 else true end
 or jsonb_typeof(v->'sku') is distinct from 'string' or (v->>'sku') !~ '^[0-9]{1,18}$'
 or jsonb_typeof(v->'description') is distinct from 'string' or jsonb_typeof(v->'unit') is distinct from 'string'
 or jsonb_typeof(v->'quantity') is distinct from 'string' or (v->>'quantity') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
 or jsonb_typeof(v->'unit_value') is distinct from 'string' or (v->>'unit_value') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
 or jsonb_typeof(v->'reported_total') is distinct from 'string' or (v->>'reported_total') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
 or jsonb_typeof(v->'joined_fields') is distinct from 'boolean'
 or jsonb_typeof(v->'source_page') is distinct from 'number' or (v->>'source_page') !~ '^[0-9]{1,3}$')
 then raise exception 'Linhas inválidas.' using errcode='22023'; end if;
 if exists(select 1 from generate_series(1,_page_count) p left join
   (select (v->>'source_page')::int n,count(*) cnt from jsonb_array_elements(_rows) r(v) group by 1) q on q.n=p
   where q.cnt is null or q.cnt>case when p=1 then 64 else 66 end
   or (p<_page_count and q.cnt<>case when p=1 then 64 else 66 end))
 or exists(select 1 from jsonb_array_elements(_rows) r(v) where (v->>'source_page')::int not between 1 and _page_count)
 then raise exception 'Páginas incompletas.' using errcode='22023'; end if;
 digest_value:=encode(sha256(convert_to(jsonb_build_object('rows',_rows,'summary',_summary,'company',_report_company,'cnpj',_report_cnpj,'emitted_at',_emitted_at,'page_count',_page_count)::text,'UTF8')),'hex');
 select * into existing from public.fiscal_erp_position_imports where company_id=_company_id and source_sha256=_source_hash;
 if found then
   if existing.rows_digest<>digest_value then raise exception 'Conflito de conteúdo.' using errcode='23505'; end if;
   return jsonb_build_object('id',existing.id,'outcome','duplicate','count',existing.row_count);
 end if;
 with flags as (
 select r.*,abs(quantity)>=50000 or abs(reported_total)>=1000000 as large,quantity<0 or unit_value<0 as negative,
 quantity>0 and unit_value=0 as zero_cost, abs(round(quantity*unit_value,2)-reported_total)>0.01 as arithmetic
 from jsonb_to_recordset(_rows) as r(quantity numeric,unit_value numeric,reported_total numeric,joined_fields boolean)
 ), review as (select *,large or negative or zero_cost or arithmetic as needs_review from flags)
 select sum(quantity),sum(reported_total),jsonb_build_object(
 'negative',count(*) filter(where negative),'zero_cost',count(*) filter(where zero_cost),'large',count(*) filter(where large),
 'arithmetic',count(*) filter(where arithmetic),'joined',count(*) filter(where joined_fields),'review',count(*) filter(where needs_review),
 'row_value',sum(reported_total)::text,'review_value',coalesce(sum(reported_total) filter(where needs_review),0)::text,
 'large_value',coalesce(sum(reported_total) filter(where large),0)::text,'without_large',coalesce(sum(reported_total) filter(where not large),0)::text,
 'without_review',coalesce(sum(reported_total) filter(where not needs_review),0)::text)
 into sum_quantity,sum_value,metadata from review;
 if sum_quantity is distinct from declared_quantity or abs(sum_value-declared_value)>total*0.01
 then raise exception 'Total divergente.' using errcode='22023'; end if;
 insert into public.fiscal_erp_position_imports(company_id,report_company,report_cnpj,emitted_at,position_date,valuation,scope,page_count,row_count,declared_quantity,declared_value,stats,source_sha256,rows_digest,imported_by)
 values(_company_id,_report_company,_report_cnpj,_emitted_at,position_date,_summary->>'valuation',_summary->>'scope',_page_count,total,declared_quantity,declared_value,metadata,_source_hash,digest_value,_actor_id) returning id into snapshot_id;
 insert into public.fiscal_erp_position_rows(company_id,import_id,sku,description,unit,quantity,unit_value,reported_total,joined_fields,source_page)
 select _company_id,snapshot_id,r.* from jsonb_to_recordset(_rows) as r(sku text,description text,unit text,quantity numeric,unit_value numeric,reported_total numeric,joined_fields boolean,source_page integer);
 insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
 values(_company_id,_actor_id,'import','fiscal_erp_position_imports',snapshot_id,jsonb_build_object('row_count',total,'position_date',position_date,'valuation',_summary->>'valuation','scope',_summary->>'scope','source_sha256',_source_hash,'rows_digest',digest_value));
 return jsonb_build_object('id',snapshot_id,'outcome','imported','count',total);
end;
$$;
revoke all on function public.import_agne_position_report(uuid,uuid,text,text,text,timestamp without time zone,integer,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_agne_position_report(uuid,uuid,text,text,text,timestamp without time zone,integer,jsonb,jsonb) to service_role;

-- A position can be compared only at the exact opening/closing boundary, and
-- scope/units need user confirmation. Never infer zero from missing SKU.
create function public.agne_position_movement_review(_company_id uuid,_position_id uuid,_movement_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p public.fiscal_erp_position_imports%rowtype; m public.fiscal_erp_movement_imports%rowtype; opening boolean;
begin
 select * into p from public.fiscal_erp_position_imports where company_id=_company_id and id=_position_id;
 if not found then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
 select * into m from public.fiscal_erp_movement_imports where company_id=_company_id and id=_movement_id;
 if not found then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
 opening:=p.position_date=m.period_start-1;
 if not opening and p.position_date<>m.period_end then raise exception 'Datas incompatíveis.' using errcode='22023'; end if;
 return (with pairs as (
 select a.sku as position_sku,b.sku as movement_sku,a.quantity,a.reported_total,a.unit_value,a.review_flag,b.balance_day_sum,b.negative_days,
 case when opening then b.opening_quantity else b.closing_quantity end as movement_quantity
 from (select * from public.fiscal_erp_position_rows where company_id=_company_id and import_id=_position_id) a
 full join (select * from public.fiscal_erp_movement_rows where company_id=_company_id and import_id=_movement_id) b on a.sku=b.sku
 ), evaluated as (
 select *,position_sku is not null and movement_sku is not null and quantity=movement_quantity and balance_day_sum is not null
 and negative_days=0 and quantity>0 and unit_value>0 and not review_flag as eligible from pairs
 )
 select jsonb_build_object('boundary',case when opening then 'opening' else 'closing' end,
 'both',count(*) filter(where position_sku is not null and movement_sku is not null),
 'position_only',count(*) filter(where movement_sku is null),'movement_only',count(*) filter(where position_sku is null),
 'unknown',count(*) filter(where position_sku is not null and movement_sku is not null and movement_quantity is null),
 'match',count(*) filter(where quantity=movement_quantity),'difference',count(*) filter(where quantity<>movement_quantity),
 'eligible',count(*) filter(where eligible),'reference_value',coalesce(sum(reported_total) filter(where eligible),0)::text)
 from evaluated);
end;
$$;
revoke all on function public.agne_position_movement_review(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.agne_position_movement_review(uuid,uuid,uuid) to authenticated;

-- Gross item-price evidence for one explicitly selected supplier item and CFOP.
-- The user confirms the mapping; do not persist an unverified SKU equivalence.
-- Existing fiscal document authorization remains narrower than position access.
create function public.agne_position_invoice_evidence(_company_id uuid,_position_id uuid,_sku text,_issuer_cnpj text,_supplier_code text,_cfop text,_start date,_end date)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p public.fiscal_erp_position_imports%rowtype; r public.fiscal_erp_position_rows%rowtype;
begin
 if not fiscal_private.has_company_wide_role(_company_id,array['admin','diretoria','fiscal','auditor']::public.app_role[]) then
   raise exception 'Acesso negado.' using errcode='42501'; end if;
 select * into p from public.fiscal_erp_position_imports where company_id=_company_id and id=_position_id;
 if not found then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
 select * into r from public.fiscal_erp_position_rows where company_id=_company_id and import_id=_position_id and sku=_sku;
 if not found then raise exception 'Produto indisponível.' using errcode='42501'; end if;
 if _issuer_cnpj is null or _issuer_cnpj !~ '^[0-9]{14}$' or _supplier_code is null or char_length(_supplier_code) not between 1 and 60
 or _supplier_code ~ '[[:cntrl:]]' or _cfop is null or _cfop !~ '^[0-9]{4}$'
 or _start is null or _end is null or _start<=p.position_date or _end-_start not between 0 and 365
 then raise exception 'Filtro inválido.' using errcode='22023'; end if;
 return (with evidence as (
 select i.quantity,i.product_total,i.unit_price,d.issue_date,d.id as document_id
 from public.fiscal_document_items i join public.fiscal_documents d on d.company_id=i.company_id and d.id=i.document_id
 where i.company_id=_company_id and d.direction='received' and d.operation_type='1' and d.issuer_cnpj=_issuer_cnpj
 and d.issue_date between _start and _end and i.supplier_code=_supplier_code and i.cfop=_cfop
 and upper(btrim(i.unit))=upper(btrim(r.unit)) and i.quantity>0
 )
 select jsonb_build_object('lines',count(*),'documents',count(distinct document_id),'quantity',coalesce(sum(quantity),0)::text,
 'gross_value',coalesce(sum(product_total),0)::text,'gross_weighted_price',round(sum(product_total)/nullif(sum(quantity),0),4)::text,
 'unit_price_min',min(unit_price)::text,'unit_price_max',max(unit_price)::text,'first_date',min(issue_date),'last_date',max(issue_date))
 from evidence);
end;
$$;
revoke all on function public.agne_position_invoice_evidence(uuid,uuid,text,text,text,text,date,date) from public,anon,authenticated,service_role;
grant execute on function public.agne_position_invoice_evidence(uuid,uuid,text,text,text,text,date,date) to authenticated;
