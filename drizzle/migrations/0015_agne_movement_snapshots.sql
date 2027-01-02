-- AGNE 5068 local-derived movement aggregates. No documents, customers, mixed monetary values or source PDF.
create table public.fiscal_erp_movement_imports (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id),
 period_start date not null,
 period_end date not null check(period_end-period_start between 0 and 365),
 page_count integer not null check(page_count between 1 and 8000),
 row_count integer not null check(row_count between 1 and 20000),
 declared_total numeric(17,2) not null,
 stats jsonb not null check(jsonb_typeof(stats)='object'),
 source_sha256 text not null check(source_sha256 ~ '^[a-f0-9]{64}$'),
 rows_digest text not null check(rows_digest ~ '^[a-f0-9]{64}$'),
 imported_by uuid not null references auth.users(id),
 imported_at timestamptz not null default now(),
 unique(company_id,source_sha256),unique(company_id,id)
);
create table public.fiscal_erp_movement_rows (
 company_id uuid not null, import_id uuid not null,
 sku text not null check(sku ~ '^[0-9]{1,18}$'),
 description text not null check(char_length(description) between 1 and 250 and description !~ '[[:cntrl:]]'),
 first_page integer not null check(first_page between 1 and 8000),
 last_page integer not null check(last_page between first_page and 8000),
 movement_count integer not null check(movement_count between 1 and 1000000),
 first_date date not null,last_date date not null,
 opening_quantity numeric(17,2),closing_quantity numeric(17,2) not null,last_balance numeric(17,2) not null,
 balance_day_sum numeric(17,2),negative_days integer,zero_days integer,
 continuity_errors integer not null check(continuity_errors>=0 and continuity_errors<movement_count),
 order_errors integer not null check(order_errors>=0 and order_errors<movement_count),
 unknown_operations integer not null check(unknown_operations between 0 and movement_count),
 sale_quantity numeric(17,2) not null check(sale_quantity>=0),
 return_quantity numeric(17,2) not null check(return_quantity>=0),
 reversal_quantity numeric(17,2) not null check(reversal_quantity>=0),
 entry_quantity numeric(17,2) not null check(entry_quantity>=0),
 check((opening_quantity is not null and continuity_errors=0 and order_errors=0 and closing_quantity=last_balance)=(balance_day_sum is not null)),
 check((balance_day_sum is null and negative_days is null and zero_days is null)
   or (balance_day_sum is not null and negative_days is not null and zero_days is not null and negative_days>=0 and zero_days>=0 and negative_days+zero_days<=366)),
 primary key(company_id,import_id,sku),
 foreign key(company_id,import_id) references public.fiscal_erp_movement_imports(company_id,id)
);
create index fiscal_erp_movement_imports_recent on public.fiscal_erp_movement_imports(company_id,imported_at desc,id);
alter table public.fiscal_erp_movement_imports enable row level security;
alter table public.fiscal_erp_movement_rows enable row level security;
revoke all on public.fiscal_erp_movement_imports,public.fiscal_erp_movement_rows from public,anon,authenticated,service_role;
grant select on public.fiscal_erp_movement_imports,public.fiscal_erp_movement_rows to authenticated;
grant select,insert on public.fiscal_erp_movement_imports,public.fiscal_erp_movement_rows to service_role;
create policy agne_movement_imports_read on public.fiscal_erp_movement_imports for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));
create policy agne_movement_rows_read on public.fiscal_erp_movement_rows for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','compras','auditor']::public.app_role[]));

create function public.import_agne_movement_report(_company_id uuid,_actor_id uuid,_source_hash text,_period_start date,_period_end date,_page_count integer,_declared_total numeric,_rows jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare snapshot_id uuid; digest_value text; existing public.fiscal_erp_movement_imports%rowtype;
 total integer; metadata jsonb; sum_closing numeric; days integer;
begin
 if _company_id is null or _actor_id is null or _source_hash is null or _source_hash !~ '^[a-f0-9]{64}$'
 or _period_start is null or _period_end is null or _period_end-_period_start not between 0 and 365
 or _page_count is null or _page_count not between 1 and 8000 or _declared_total is null
 or jsonb_typeof(_rows) is distinct from 'array' or octet_length(_rows::text)>8388608
 then raise exception 'Relatório inválido.' using errcode='22023'; end if;
 total:=jsonb_array_length(_rows); days:=_period_end-_period_start+1;
 if total not between 1 and 20000 then raise exception 'Quantidade inválida.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(_company_id::text,0));
 if not exists(select 1 from public.user_roles ur join public.profiles p on p.id=ur.user_id join public.companies c on c.id=ur.company_id
 where ur.company_id=_company_id and ur.user_id=_actor_id and ur.branch_id is null and ur.role in ('admin','fiscal') and ur.active and p.active and c.active)
 then raise exception 'Acesso negado.' using errcode='42501'; end if;
 if exists(select 1 from jsonb_array_elements(_rows) r(v)
 where jsonb_typeof(v) is distinct from 'object'
 or case when jsonb_typeof(v)='object' then
   not(v ?& array['sku','description','first_page','last_page','movement_count','first_date','last_date','opening_quantity','closing_quantity','last_balance','balance_day_sum','negative_days','zero_days','continuity_errors','order_errors','unknown_operations','sale_quantity','return_quantity','reversal_quantity','entry_quantity'])
   or v-array['sku','description','first_page','last_page','movement_count','first_date','last_date','opening_quantity','closing_quantity','last_balance','balance_day_sum','negative_days','zero_days','continuity_errors','order_errors','unknown_operations','sale_quantity','return_quantity','reversal_quantity','entry_quantity']<>'{}'::jsonb
   else true end)
 then raise exception 'Campos inválidos.' using errcode='22023'; end if;
 digest_value:=encode(sha256(convert_to(jsonb_build_object('rows',_rows,'period_start',_period_start,'period_end',_period_end,'page_count',_page_count,'declared_total',_declared_total)::text,'UTF8')),'hex');
 select * into existing from public.fiscal_erp_movement_imports where company_id=_company_id and source_sha256=_source_hash;
 if found then
   if existing.rows_digest<>digest_value then raise exception 'Conflito de conteúdo.' using errcode='23505'; end if;
   return jsonb_build_object('id',existing.id,'outcome','duplicate','count',existing.row_count);
 end if;
 select sum(closing_quantity),jsonb_build_object('movements',sum(movement_count),'valid',count(*) filter(where balance_day_sum is not null),
 'divergent',count(*) filter(where closing_quantity<>last_balance),'breaks',count(*) filter(where continuity_errors>0),
 'negative',count(*) filter(where negative_days>0),'zero',count(*) filter(where zero_days>0),'unknown',sum(unknown_operations))
 into sum_closing,metadata
 from jsonb_to_recordset(_rows) as r(closing_quantity numeric,last_balance numeric,movement_count integer,balance_day_sum numeric,continuity_errors integer,negative_days integer,zero_days integer,unknown_operations integer);
 if sum_closing is distinct from _declared_total or (metadata->>'movements')::numeric not between 1 and 1000000
 then raise exception 'Total divergente.' using errcode='22023'; end if;
 insert into public.fiscal_erp_movement_imports(company_id,period_start,period_end,page_count,row_count,declared_total,stats,source_sha256,rows_digest,imported_by)
 values(_company_id,_period_start,_period_end,_page_count,total,_declared_total,metadata,_source_hash,digest_value,_actor_id) returning id into snapshot_id;
 insert into public.fiscal_erp_movement_rows(company_id,import_id,sku,description,first_page,last_page,movement_count,first_date,last_date,opening_quantity,closing_quantity,last_balance,balance_day_sum,negative_days,zero_days,continuity_errors,order_errors,unknown_operations,sale_quantity,return_quantity,reversal_quantity,entry_quantity)
 select _company_id,snapshot_id,r.*
 from jsonb_to_recordset(_rows) as r(sku text,description text,first_page integer,last_page integer,movement_count integer,first_date date,last_date date,opening_quantity numeric,closing_quantity numeric,last_balance numeric,balance_day_sum numeric,negative_days integer,zero_days integer,continuity_errors integer,order_errors integer,unknown_operations integer,sale_quantity numeric,return_quantity numeric,reversal_quantity numeric,entry_quantity numeric);
 if exists(select 1 from public.fiscal_erp_movement_rows where company_id=_company_id and import_id=snapshot_id
 and (last_page>_page_count or first_date not between _period_start and _period_end or last_date not between _period_start and _period_end or negative_days+zero_days>days))
 then raise exception 'Limites do relatório inválidos.' using errcode='22023'; end if;
 insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
 values(_company_id,_actor_id,'import','fiscal_erp_movement_imports',snapshot_id,jsonb_build_object('row_count',total,'page_count',_page_count,'period_start',_period_start,'period_end',_period_end,'source_sha256',_source_hash,'rows_digest',digest_value));
 return jsonb_build_object('id',snapshot_id,'outcome','imported','count',total);
end;
$$;
revoke all on function public.import_agne_movement_report(uuid,uuid,text,date,date,integer,numeric,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_agne_movement_report(uuid,uuid,text,date,date,integer,numeric,jsonb) to service_role;

-- Explicit same-period cross-check; a match is evidence of compatibility, not proof of scope.
create function public.agne_movement_sales_review(_company_id uuid,_movement_id uuid,_sales_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare m public.fiscal_erp_movement_imports%rowtype; s public.fiscal_erp_sales_imports%rowtype;
begin
 select * into m from public.fiscal_erp_movement_imports where company_id=_company_id and id=_movement_id;
 if not found then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
 select * into s from public.fiscal_erp_sales_imports where company_id=_company_id and id=_sales_id;
 if not found then raise exception 'Relatório indisponível.' using errcode='42501'; end if;
 if m.period_start<>s.period_start or m.period_end<>s.period_end then raise exception 'Períodos incompatíveis.' using errcode='22023'; end if;
 return (select jsonb_build_object('matched',count(*),
   'quantity_match',count(*) filter(where abs(a.sale_quantity-a.return_quantity-a.reversal_quantity-b.quantity)<=0.01),
   'eligible',count(*) filter(where a.balance_day_sum>0 and a.negative_days=0 and b.quantity>0 and abs(a.sale_quantity-a.return_quantity-a.reversal_quantity-b.quantity)<=0.01))
 from public.fiscal_erp_movement_rows a join public.fiscal_erp_sales_rows b on b.company_id=a.company_id and a.sku=b.sku and b.import_id=_sales_id
 where a.company_id=_company_id and a.import_id=_movement_id);
end;
$$;
revoke all on function public.agne_movement_sales_review(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.agne_movement_sales_review(uuid,uuid,uuid) to authenticated;
