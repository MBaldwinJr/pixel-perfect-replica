-- Reviewed, tenant-scoped identity links from one immutable position row to
-- one immutable inbound XML item. They are not an eligibility/credit decision.
create table public.fiscal_supplier_product_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  position_id uuid not null,
  sku text not null,
  position_description text not null,
  position_date date not null,
  unit text not null check (unit=upper(btrim(unit)) and char_length(unit) between 1 and 10),
  issuer_cnpj text not null check (fiscal_private.valid_cnpj(issuer_cnpj)),
  issuer_name text not null,
  supplier_code text not null check (char_length(supplier_code) between 1 and 60),
  ncm text not null check (ncm ~ '^[0-9]{8}$' and ncm<>'00000000'),
  cfop text not null check (cfop ~ '^[0-9]{4}$'),
  evidence_document_id uuid not null,
  evidence_line integer not null,
  evidence_date date not null,
  valid_from date not null,
  valid_until date not null,
  review_note text not null check(char_length(btrim(review_note)) between 5 and 300 and review_note !~ '[[:cntrl:]]'),
  reviewed_by uuid not null references auth.users(id),
  reviewed_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id),
  revoked_at timestamptz,
  revoke_note text check(char_length(btrim(revoke_note)) between 5 and 300 and revoke_note !~ '[[:cntrl:]]'),
  check (isfinite(valid_from) and isfinite(valid_until) and valid_until-valid_from between 0 and 365 and evidence_date between valid_from and valid_until),
  check ((revoked_at is null and revoked_by is null and revoke_note is null) or (revoked_at is not null and revoked_by is not null and revoke_note is not null)),
  foreign key(company_id,position_id,sku) references public.fiscal_erp_position_rows(company_id,import_id,sku),
  foreign key(company_id,evidence_document_id) references public.fiscal_documents(company_id,id),
  foreign key(evidence_document_id,evidence_line) references public.fiscal_document_items(document_id,line)
);
create index fiscal_supplier_links_sku on public.fiscal_supplier_product_links(company_id,sku,unit,reviewed_at desc,id);
create index fiscal_supplier_links_collision on public.fiscal_supplier_product_links(company_id,issuer_cnpj,supplier_code,unit,valid_from,valid_until) where revoked_at is null;
create index fiscal_items_supplier_evidence on public.fiscal_document_items(company_id,supplier_code,ncm,cfop,document_id);
alter table public.fiscal_supplier_product_links enable row level security;
revoke all on public.fiscal_supplier_product_links from public,anon,authenticated,service_role;
grant select on public.fiscal_supplier_product_links to authenticated;
grant select,insert on public.fiscal_supplier_product_links to service_role;
grant update(revoked_by,revoked_at,revoke_note) on public.fiscal_supplier_product_links to service_role;
create policy fiscal_supplier_links_read on public.fiscal_supplier_product_links for select to authenticated using
 (fiscal_private.has_company_wide_role(company_id,array['admin','diretoria','fiscal','auditor']::public.app_role[]));

create function public.review_supplier_product_link(_company_id uuid,_actor_id uuid,_position_id uuid,_sku text,_document_id uuid,_line integer,_valid_from date,_valid_until date,_note text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare p public.fiscal_erp_position_imports%rowtype; r public.fiscal_erp_position_rows%rowtype;
 d public.fiscal_documents%rowtype; i public.fiscal_document_items%rowtype;
 existing_id uuid; link_id uuid; normalized_unit text;
begin
 if _company_id is null or _actor_id is null then raise exception 'Acesso negado.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(_company_id::text,0));
 if not exists(select 1 from public.user_roles ur join public.profiles u on u.id=ur.user_id join public.companies c on c.id=ur.company_id
 where ur.company_id=_company_id and ur.user_id=_actor_id and ur.branch_id is null and ur.role in ('admin','fiscal') and ur.active and u.active and c.active)
 then raise exception 'Acesso negado.' using errcode='42501'; end if;
 if _valid_from is null or _valid_until is null or not isfinite(_valid_from) or not isfinite(_valid_until)
 or _valid_until-_valid_from not between 0 and 365 or _note is null or char_length(btrim(_note)) not between 5 and 300 or _note ~ '[[:cntrl:]]'
 then raise exception 'Validade ou revisão inválida.' using errcode='22023'; end if;
 select * into p from public.fiscal_erp_position_imports where company_id=_company_id and id=_position_id;
 if not found then raise exception 'Posição indisponível.' using errcode='42501'; end if;
 select * into r from public.fiscal_erp_position_rows where company_id=_company_id and import_id=_position_id and sku=_sku;
 if not found then raise exception 'Produto indisponível.' using errcode='42501'; end if;
 select * into d from public.fiscal_documents where company_id=_company_id and id=_document_id;
 if not found then raise exception 'Documento indisponível.' using errcode='42501'; end if;
 select * into i from public.fiscal_document_items where company_id=_company_id and document_id=_document_id and line=_line;
 if not found then raise exception 'Item indisponível.' using errcode='42501'; end if;
 normalized_unit:=upper(btrim(r.unit));
 if d.direction<>'received' or d.operation_type is distinct from '1' or d.issue_date not between _valid_from and _valid_until
 or _valid_from<=p.position_date or i.quantity<=0 or i.ncm !~ '^[0-9]{8}$' or i.ncm='00000000'
 or upper(btrim(i.unit))<>normalized_unit or char_length(normalized_unit)=0
 then raise exception 'Item, classificação, data ou unidade incompatível.' using errcode='22023'; end if;
 -- Exact active retry is idempotent; changes require a new review (revocation + new link).
 select id into existing_id from public.fiscal_supplier_product_links
 where company_id=_company_id and revoked_at is null and position_id=_position_id and sku=_sku
 and evidence_document_id=_document_id and evidence_line=_line and valid_from=_valid_from and valid_until=_valid_until and review_note=btrim(_note);
 if found then return jsonb_build_object('id',existing_id,'outcome','duplicate'); end if;
 -- An overlapping identity cannot point to two SKUs; same NCM/CFOP variant
 -- cannot overlap even for the same SKU, preventing duplicate line counting.
 if exists(select 1 from public.fiscal_supplier_product_links l where l.company_id=_company_id and l.revoked_at is null
 and l.issuer_cnpj=d.issuer_cnpj and l.supplier_code=i.supplier_code and l.unit=normalized_unit
 and l.valid_from<=_valid_until and l.valid_until>=_valid_from
 and (l.sku<>_sku or l.position_description<>r.description or (l.ncm=i.ncm and l.cfop=i.cfop)))
 then raise exception 'Vínculo vigente sobreposto; revise ou revogue o anterior.' using errcode='23505'; end if;
 if (select count(*) from public.fiscal_supplier_product_links where company_id=_company_id and sku=_sku and unit=normalized_unit and revoked_at is null)>=100
 then raise exception 'Limite de vínculos ativos para este produto.' using errcode='22023'; end if;
 insert into public.fiscal_supplier_product_links(company_id,position_id,sku,position_description,position_date,unit,issuer_cnpj,issuer_name,supplier_code,ncm,cfop,evidence_document_id,evidence_line,evidence_date,valid_from,valid_until,review_note,reviewed_by)
 values(_company_id,_position_id,_sku,r.description,p.position_date,normalized_unit,d.issuer_cnpj,d.issuer_name,i.supplier_code,i.ncm,i.cfop,_document_id,_line,d.issue_date,_valid_from,_valid_until,btrim(_note),_actor_id)
 returning id into link_id;
 insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
 values(_company_id,_actor_id,'create','fiscal_supplier_product_links',link_id,jsonb_build_object('position_id',_position_id,'sku',_sku,'document_id',_document_id,'line',_line,'valid_from',_valid_from,'valid_until',_valid_until));
 return jsonb_build_object('id',link_id,'outcome','created');
end;
$$;
revoke all on function public.review_supplier_product_link(uuid,uuid,uuid,text,uuid,integer,date,date,text) from public,anon,authenticated,service_role;
grant execute on function public.review_supplier_product_link(uuid,uuid,uuid,text,uuid,integer,date,date,text) to service_role;

create function public.revoke_supplier_product_link(_company_id uuid,_actor_id uuid,_id uuid,_note text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare l public.fiscal_supplier_product_links%rowtype;
begin
 if _company_id is null or _actor_id is null then raise exception 'Acesso negado.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(_company_id::text,0));
 if not exists(select 1 from public.user_roles ur join public.profiles u on u.id=ur.user_id join public.companies c on c.id=ur.company_id
 where ur.company_id=_company_id and ur.user_id=_actor_id and ur.branch_id is null and ur.role in ('admin','fiscal') and ur.active and u.active and c.active)
 then raise exception 'Acesso negado.' using errcode='42501'; end if;
 if _note is null or char_length(btrim(_note)) not between 5 and 300 or _note ~ '[[:cntrl:]]' then raise exception 'Informe motivo.' using errcode='22023'; end if;
 select * into l from public.fiscal_supplier_product_links where company_id=_company_id and id=_id;
 if not found then raise exception 'Vínculo indisponível.' using errcode='42501'; end if;
 if l.revoked_at is not null then return jsonb_build_object('id',_id,'outcome','duplicate'); end if;
 update public.fiscal_supplier_product_links set revoked_at=now(),revoked_by=_actor_id,revoke_note=btrim(_note) where company_id=_company_id and id=_id;
 insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
 values(_company_id,_actor_id,'revoke','fiscal_supplier_product_links',_id,jsonb_build_object('sku',l.sku,'document_id',l.evidence_document_id,'line',l.evidence_line));
 return jsonb_build_object('id',_id,'outcome','revoked');
end;
$$;
revoke all on function public.revoke_supplier_product_link(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.revoke_supplier_product_link(uuid,uuid,uuid,text) to service_role;

-- Select one representative item per reported NCM, only from the exact
-- consultation scope. A user must choose and review the concrete item.
create function public.supplier_product_link_candidates(_company_id uuid,_position_id uuid,_sku text,_issuer_cnpj text,_supplier_code text,_cfop text,_start date,_end date)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p public.fiscal_erp_position_imports%rowtype; r public.fiscal_erp_position_rows%rowtype;
begin
 if not fiscal_private.has_company_wide_role(_company_id,array['admin','diretoria','fiscal','auditor']::public.app_role[]) then raise exception 'Acesso negado.' using errcode='42501'; end if;
 select * into p from public.fiscal_erp_position_imports where company_id=_company_id and id=_position_id;
 if not found then raise exception 'Posição indisponível.' using errcode='42501'; end if;
 select * into r from public.fiscal_erp_position_rows where company_id=_company_id and import_id=_position_id and sku=_sku;
 if not found then raise exception 'Produto indisponível.' using errcode='42501'; end if;
 if _issuer_cnpj is null or not fiscal_private.valid_cnpj(_issuer_cnpj) or _supplier_code is null or char_length(_supplier_code) not between 1 and 60
 or _cfop is null or _cfop !~ '^[0-9]{4}$' or _start is null or _end is null or not isfinite(_start) or not isfinite(_end)
 or _start<=p.position_date or _end-_start not between 0 and 365 then raise exception 'Filtro inválido.' using errcode='22023'; end if;
 return (with samples as (
 select distinct on (i.ncm) d.id as document_id,i.line,d.number as number,d.issue_date,d.issuer_name,i.description,i.ncm,i.cfop,i.unit,i.supplier_code
 from public.fiscal_document_items i join public.fiscal_documents d on d.company_id=i.company_id and d.id=i.document_id
 where i.company_id=_company_id and d.direction='received' and d.operation_type='1' and d.issuer_cnpj=_issuer_cnpj
 and d.issue_date between _start and _end and i.supplier_code=_supplier_code and i.cfop=_cfop
 and upper(btrim(i.unit))=upper(btrim(r.unit)) and i.quantity>0 and i.ncm ~ '^[0-9]{8}$' and i.ncm<>'00000000'
 order by i.ncm,d.issue_date desc,d.id,i.line limit 51
 ) select coalesce(jsonb_agg(to_jsonb(s) order by s.ncm),'[]'::jsonb) from samples s);
end;
$$;
revoke all on function public.supplier_product_link_candidates(uuid,uuid,text,text,text,text,date,date) from public,anon,authenticated,service_role;
grant execute on function public.supplier_product_link_candidates(uuid,uuid,text,text,text,text,date,date) to authenticated;

-- Historical gross reference, not a current quote or net credit. Separate
-- phase boundaries and include suppliers with no matching docs.
create function public.supplier_product_history(_company_id uuid,_position_id uuid,_sku text,_start date,_end date)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p public.fiscal_erp_position_imports%rowtype; r public.fiscal_erp_position_rows%rowtype; transition date:='2027-03-01';
begin
 if not fiscal_private.has_company_wide_role(_company_id,array['admin','diretoria','fiscal','auditor']::public.app_role[]) then raise exception 'Acesso negado.' using errcode='42501'; end if;
 select * into p from public.fiscal_erp_position_imports where company_id=_company_id and id=_position_id;
 if not found then raise exception 'Posição indisponível.' using errcode='42501'; end if;
 select * into r from public.fiscal_erp_position_rows where company_id=_company_id and import_id=_position_id and sku=_sku;
 if not found then raise exception 'Produto indisponível.' using errcode='42501'; end if;
 if _start is null or _end is null or not isfinite(_start) or not isfinite(_end)
 or _start<=p.position_date or _start<'2026-01-01'::date or _end>'2027-12-31'::date or _end-_start not between 0 and 365
 or (_start<transition and _end>=transition) then raise exception 'Período inválido ou mistura fases.' using errcode='22023'; end if;
 return (with links as materialized (
 select l.* from public.fiscal_supplier_product_links l where l.company_id=_company_id and l.sku=_sku and l.unit=upper(btrim(r.unit)) and l.position_description=r.description
 and l.revoked_at is null and l.valid_from<=_end and l.valid_until>=_start
 ), grouped_links as (
 select issuer_cnpj,max(issuer_name) as issuer_name,count(*) as links,
 bool_and(valid_from<=_start and valid_until>=_end) as all_links_cover_period
 from links group by issuer_cnpj
 ), evidence as (
 select l.issuer_cnpj,d.id as document_id,d.issue_date,i.quantity,i.product_total,i.rtc_ibs,i.rtc_cbs
 from links l join public.fiscal_documents d on d.company_id=l.company_id and d.issuer_cnpj=l.issuer_cnpj
 join public.fiscal_document_items i on i.company_id=d.company_id and i.document_id=d.id
 and i.supplier_code=l.supplier_code and i.ncm=l.ncm and i.cfop=l.cfop and upper(btrim(i.unit))=l.unit
 where d.direction='received' and d.operation_type='1' and d.issue_date between greatest(l.valid_from,_start) and least(l.valid_until,_end) and i.quantity>0
 ), stats as (
 select issuer_cnpj,count(*) as items,count(distinct document_id) as documents,sum(quantity) as quantity,
 sum(product_total)::text as gross_value,round(sum(product_total)/nullif(sum(quantity),0),4) as gross_unit,
 sum(rtc_ibs)::text as ibs,count(rtc_ibs) as ibs_items,sum(rtc_cbs)::text as cbs,count(rtc_cbs) as cbs_items,
 min(issue_date) as first_date,max(issue_date) as last_date
 from evidence group by issuer_cnpj
 ), result as (
 select g.issuer_cnpj,g.issuer_name,g.links,g.all_links_cover_period,coalesce(s.items,0) as items,coalesce(s.documents,0) as documents,
 s.quantity::text as quantity,s.gross_value,s.gross_unit::text as gross_unit,s.ibs,coalesce(s.ibs_items,0) as ibs_items,
 s.cbs,coalesce(s.cbs_items,0) as cbs_items,s.first_date,s.last_date
 from grouped_links g left join stats s using(issuer_cnpj)
 ) select jsonb_build_object('phase',case when _end<transition then 'test' else 'post_transition' end,
 'rows',coalesce(jsonb_agg(to_jsonb(a) order by a.gross_unit::numeric nulls last,a.issuer_cnpj),'[]'::jsonb)) from result a);
end;
$$;
revoke all on function public.supplier_product_history(uuid,uuid,text,date,date) from public,anon,authenticated,service_role;
grant execute on function public.supplier_product_history(uuid,uuid,text,date,date) to authenticated;
