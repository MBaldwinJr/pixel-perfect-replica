-- AGNE sales export: immutable period-specific report evidence, no stock/write-back.
create table public.fiscal_erp_sales_imports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  period_start date not null,
  period_end date not null check(period_end>=period_start),
  row_count integer not null check(row_count between 1 and 20000),
  summary jsonb not null check(jsonb_typeof(summary)='object'),
  row_sums jsonb not null check(jsonb_typeof(row_sums)='object'),
  stats jsonb not null check(jsonb_typeof(stats)='object'),
  source_sha256 text not null check(source_sha256 ~ '^[a-f0-9]{64}$'),
  rows_digest text not null check(rows_digest ~ '^[a-f0-9]{64}$'),
  imported_by uuid not null references auth.users(id),
  imported_at timestamptz not null default now(),
  unique(company_id,source_sha256),unique(company_id,id)
);
create table public.fiscal_erp_sales_rows (
  company_id uuid not null,import_id uuid not null,
  sku text not null check(sku ~ '^[0-9]{1,18}$'),
  description text not null check(char_length(description) between 1 and 250 and description !~ '[[:cntrl:]]'),
  gross_sales numeric(15,2) not null,discount numeric(15,2) not null,discount_rate numeric(15,2) not null,returns numeric(15,2) not null,freight numeric(15,2) not null,cost numeric(15,2) not null,result numeric(15,2) not null,result_rate numeric(15,2) not null,customer_count numeric(12,0) not null,avg_ticket numeric(15,2) not null,avg_price numeric(15,2) not null,quantity numeric(16,3) not null,net_sales numeric(15,2) not null,
  source_row integer not null check(source_row between 3 and 20002),
  abc_class text not null check(abc_class in ('A','B','C','N')),
  abc_rank integer not null check(abc_rank between 1 and 20000),
  primary key(company_id,import_id,sku),unique(company_id,import_id,abc_rank),
  foreign key(company_id,import_id) references public.fiscal_erp_sales_imports(company_id,id)
);
create index fiscal_erp_sales_imports_recent on public.fiscal_erp_sales_imports(company_id,imported_at desc,id);
create index fiscal_erp_sales_abc on public.fiscal_erp_sales_rows(company_id,import_id,abc_class,abc_rank);
alter table public.fiscal_erp_sales_imports enable row level security;
alter table public.fiscal_erp_sales_rows enable row level security;
revoke all on public.fiscal_erp_sales_imports,public.fiscal_erp_sales_rows from public,anon,authenticated,service_role;
grant select on public.fiscal_erp_sales_imports,public.fiscal_erp_sales_rows to authenticated;
grant select,insert on public.fiscal_erp_sales_imports,public.fiscal_erp_sales_rows to service_role;
create policy agne_sales_imports_read on public.fiscal_erp_sales_imports for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));
create policy agne_sales_rows_read on public.fiscal_erp_sales_rows for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));

create function public.import_agne_sales_report(_company_id uuid,_actor_id uuid,_source_hash text,_period_start text,_period_end text,_summary jsonb,_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
  snapshot_id uuid;
  digest_value text;
  existing public.fiscal_erp_sales_imports%rowtype;
  total integer;
  sums jsonb;
  metadata jsonb;
begin
  if _company_id is null or _actor_id is null or _source_hash is null or _source_hash !~ '^[a-f0-9]{64}$'
    or _period_start is null or _period_start !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or _period_end is null or _period_end !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or jsonb_typeof(_summary) is distinct from 'object' or jsonb_typeof(_rows) is distinct from 'array'
    or octet_length(_rows::text)>8388608 then raise exception 'Relatório inválido.' using errcode='22023'; end if;
  if to_char(_period_start::date,'YYYY-MM-DD')<>_period_start or to_char(_period_end::date,'YYYY-MM-DD')<>_period_end or _period_start::date>_period_end::date
    then raise exception 'Período inválido.' using errcode='22023'; end if;
  total:=jsonb_array_length(_rows);
  if total not between 1 and 20000 then raise exception 'Quantidade inválida.' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_company_id::text,0));
  if not exists (select 1 from public.user_roles ur join public.profiles p on p.id=ur.user_id
    join public.companies c on c.id=ur.company_id where ur.company_id=_company_id and ur.user_id=_actor_id and ur.branch_id is null
    and ur.role in ('admin','fiscal') and ur.active and p.active and c.active)
    then raise exception 'Acesso negado.' using errcode='42501'; end if;
  if not (_summary ?& array['gross_sales','discount','returns','freight','cost','result','customer_count','avg_ticket','avg_price','quantity','net_sales']) or _summary-array['gross_sales','discount','returns','freight','cost','result','customer_count','avg_ticket','avg_price','quantity','net_sales']<>'{}'::jsonb
    or jsonb_typeof(_summary->'gross_sales') is distinct from 'string' or (_summary->>'gross_sales') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'discount') is distinct from 'string' or (_summary->>'discount') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'returns') is distinct from 'string' or (_summary->>'returns') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'freight') is distinct from 'string' or (_summary->>'freight') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'cost') is distinct from 'string' or (_summary->>'cost') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'result') is distinct from 'string' or (_summary->>'result') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'customer_count') is distinct from 'string' or (_summary->>'customer_count') !~ '^[0-9]{1,18}$'
    or jsonb_typeof(_summary->'avg_ticket') is distinct from 'string' or (_summary->>'avg_ticket') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'avg_price') is distinct from 'string' or (_summary->>'avg_price') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    or jsonb_typeof(_summary->'quantity') is distinct from 'string' or (_summary->>'quantity') !~ '^-?[0-9]{1,18}\.[0-9]{3}$'
    or jsonb_typeof(_summary->'net_sales') is distinct from 'string' or (_summary->>'net_sales') !~ '^-?[0-9]{1,18}\.[0-9]{2}$'
    then raise exception 'Totalizadores inválidos.' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(_rows) with ordinality r(value,n)
    where jsonb_typeof(r.value) is distinct from 'object'
    or case when jsonb_typeof(r.value)='object' then not(r.value ?& array['sku','description','gross_sales','discount','discount_rate','returns','freight','cost','result','result_rate','customer_count','avg_ticket','avg_price','quantity','net_sales','source_row']) or r.value-array['sku','description','gross_sales','discount','discount_rate','returns','freight','cost','result','result_rate','customer_count','avg_ticket','avg_price','quantity','net_sales','source_row']<>'{}'::jsonb else true end
    or jsonb_typeof(r.value->'sku') is distinct from 'string' or (r.value->>'sku') !~ '^[0-9]{1,18}$'
    or jsonb_typeof(r.value->'description') is distinct from 'string'
    or jsonb_typeof(r.value->'gross_sales') is distinct from 'string' or (r.value->>'gross_sales') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'discount') is distinct from 'string' or (r.value->>'discount') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'discount_rate') is distinct from 'string' or (r.value->>'discount_rate') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'returns') is distinct from 'string' or (r.value->>'returns') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'freight') is distinct from 'string' or (r.value->>'freight') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'cost') is distinct from 'string' or (r.value->>'cost') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'result') is distinct from 'string' or (r.value->>'result') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'result_rate') is distinct from 'string' or (r.value->>'result_rate') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'customer_count') is distinct from 'string' or (r.value->>'customer_count') !~ '^[0-9]{1,12}$'
    or jsonb_typeof(r.value->'avg_ticket') is distinct from 'string' or (r.value->>'avg_ticket') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'avg_price') is distinct from 'string' or (r.value->>'avg_price') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'quantity') is distinct from 'string' or (r.value->>'quantity') !~ '^-?[0-9]{1,13}\.[0-9]{3}$'
    or jsonb_typeof(r.value->'net_sales') is distinct from 'string' or (r.value->>'net_sales') !~ '^-?[0-9]{1,13}\.[0-9]{2}$'
    or jsonb_typeof(r.value->'source_row') is distinct from 'number'
    or (r.value->>'source_row') is distinct from (n+2)::text)
    then raise exception 'Linhas inválidas.' using errcode='22023'; end if;
  digest_value:=encode(sha256(convert_to(jsonb_build_object('rows',_rows,'summary',_summary,'period_start',_period_start,'period_end',_period_end)::text,'UTF8')),'hex');
  select * into existing from public.fiscal_erp_sales_imports where company_id=_company_id and source_sha256=_source_hash;
  if found then
    if existing.rows_digest<>digest_value then raise exception 'Conflito de conteúdo.' using errcode='23505'; end if;
    return jsonb_build_object('id',existing.id,'outcome','duplicate','count',existing.row_count);
  end if;
  select jsonb_build_object('gross_sales',sum(gross_sales)::text,'discount',sum(discount)::text,'returns',sum(returns)::text,'freight',sum(freight)::text,'cost',sum(cost)::text,'result',sum(result)::text,'customer_count',sum(customer_count)::text,'avg_ticket',sum(avg_ticket)::text,'avg_price',sum(avg_price)::text,'quantity',sum(quantity)::text,'net_sales',sum(net_sales)::text),
    jsonb_build_object('negative',count(*) filter(where result<0),'zero_net',count(*) filter(where net_sales=0),
      'positive_zero_cost',count(*) filter(where net_sales>0 and cost=0),
      'net_mismatch',count(*) filter(where gross_sales-discount-returns<>net_sales),
      'result_mismatch',count(*) filter(where net_sales-cost<>result))
    into sums,metadata from jsonb_to_recordset(_rows) as r(sku text,description text,gross_sales numeric,discount numeric,discount_rate numeric,returns numeric,freight numeric,cost numeric,result numeric,result_rate numeric,customer_count numeric,avg_ticket numeric,avg_price numeric,quantity numeric,net_sales numeric,source_row integer);
  insert into public.fiscal_erp_sales_imports(company_id,period_start,period_end,row_count,summary,row_sums,stats,source_sha256,rows_digest,imported_by)
    values(_company_id,_period_start::date,_period_end::date,total,_summary,sums,metadata,_source_hash,digest_value,_actor_id) returning id into snapshot_id;
  insert into public.fiscal_erp_sales_rows(company_id,import_id,sku,description,gross_sales,discount,discount_rate,returns,freight,cost,result,result_rate,customer_count,avg_ticket,avg_price,quantity,net_sales,source_row,abc_class,abc_rank)
    select _company_id,snapshot_id,r.sku,r.description,r.gross_sales,r.discount,r.discount_rate,r.returns,r.freight,r.cost,r.result,r.result_rate,r.customer_count,r.avg_ticket,r.avg_price,r.quantity,r.net_sales,r.source_row,
      case when net_sales<=0 then 'N' when previous_positive*100<positive_total*80 then 'A'
        when previous_positive*100<positive_total*95 then 'B' else 'C' end,r.rank
    from (
      select x.*,row_number() over(order by net_sales desc,sku collate "C") as rank,
       coalesce(sum(greatest(net_sales,0)) over(order by net_sales desc,sku collate "C" rows between unbounded preceding and 1 preceding),0) as previous_positive,
       sum(greatest(net_sales,0)) over() as positive_total
      from jsonb_to_recordset(_rows) as x(sku text,description text,gross_sales numeric,discount numeric,discount_rate numeric,returns numeric,freight numeric,cost numeric,result numeric,result_rate numeric,customer_count numeric,avg_ticket numeric,avg_price numeric,quantity numeric,net_sales numeric,source_row integer)
    ) r;
  insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
    values(_company_id,_actor_id,'import','fiscal_erp_sales_imports',snapshot_id,jsonb_build_object('row_count',total,'period_start',_period_start,'period_end',_period_end,'source_sha256',_source_hash,'rows_digest',digest_value));
  return jsonb_build_object('id',snapshot_id,'outcome','imported','count',total);
end;
$$;
revoke all on function public.import_agne_sales_report(uuid,uuid,text,text,text,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_agne_sales_report(uuid,uuid,text,text,text,jsonb,jsonb) to service_role;

create function public.agne_sales_abc(_company_id uuid,_sales_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
begin
  if not exists(select 1 from public.fiscal_erp_sales_imports where company_id=_company_id and id=_sales_id)
    then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('class',abc_class,'count',n,'net',net::text) order by abc_class),'[]'::jsonb)
    from (select abc_class,count(*) n,sum(net_sales) net from public.fiscal_erp_sales_rows
      where company_id=_company_id and import_id=_sales_id group by abc_class) a);
end;
$$;
create function public.agne_sales_catalog_coverage(_company_id uuid,_sales_id uuid,_product_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
begin
  if not exists(select 1 from public.fiscal_erp_sales_imports where company_id=_company_id and id=_sales_id)
    or not exists(select 1 from public.fiscal_erp_product_imports where company_id=_company_id and id=_product_id)
    then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
  return (select jsonb_build_object('matched',count(p.sku),'unmatched',count(*)-count(p.sku))
    from public.fiscal_erp_sales_rows s left join public.fiscal_erp_product_rows p
      on p.company_id=s.company_id and p.import_id=_product_id and p.sku=s.sku
    where s.company_id=_company_id and s.import_id=_sales_id);
end;
$$;
-- Explicit comparison; absence is not proof of inactivity. Costs are from stock snapshot only.
create function public.agne_sales_stock_review(_company_id uuid,_sales_id uuid,_stock_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare counts jsonb; top_rows jsonb;
begin
  if not exists(select 1 from public.fiscal_erp_sales_imports where company_id=_company_id and id=_sales_id)
    or not exists(select 1 from public.fiscal_erp_stock_imports where company_id=_company_id and id=_stock_id)
    then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
  with pairs as (
    select k.sku stock_sku,k.quantity,k.total_cost,s.sku sales_sku,s.net_sales
    from (select * from public.fiscal_erp_stock_rows where company_id=_company_id and import_id=_stock_id) k
    full join (select * from public.fiscal_erp_sales_rows where company_id=_company_id and import_id=_sales_id) s on k.sku=s.sku
  )
  select jsonb_build_object('matched',count(*) filter(where stock_sku is not null and sales_sku is not null),
    'sales_unmatched',count(*) filter(where stock_sku is null),
    'stock_absent',count(*) filter(where quantity>0 and sales_sku is null),
    'stock_absent_cost',coalesce(sum(total_cost) filter(where quantity>0 and sales_sku is null),0)::text,
    'stock_nonpositive',count(*) filter(where quantity>0 and sales_sku is not null and net_sales<=0),
    'stock_nonpositive_cost',coalesce(sum(total_cost) filter(where quantity>0 and sales_sku is not null and net_sales<=0),0)::text,
    'sold_nonpositive_stock',count(*) filter(where quantity<=0 and net_sales>0))
  into counts from pairs;
  select coalesce(jsonb_agg(q order by total_cost desc,sku),'[]'::jsonb) into top_rows from (
    select k.sku,k.description,k.unit,k.quantity,k.total_cost,
      case when s.sku is null then 'absent' else 'nonpositive' end reason
    from public.fiscal_erp_stock_rows k left join public.fiscal_erp_sales_rows s
      on s.company_id=k.company_id and s.import_id=_sales_id and s.sku=k.sku
    where k.company_id=_company_id and k.import_id=_stock_id and k.quantity>0 and (s.sku is null or s.net_sales<=0)
    order by k.total_cost desc,k.sku limit 50
  ) q;
  return counts||jsonb_build_object('top_rows',top_rows);
end;
$$;
revoke all on function public.agne_sales_abc(uuid,uuid),public.agne_sales_catalog_coverage(uuid,uuid,uuid),public.agne_sales_stock_review(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.agne_sales_abc(uuid,uuid),public.agne_sales_catalog_coverage(uuid,uuid,uuid),public.agne_sales_stock_review(uuid,uuid,uuid) to authenticated;
