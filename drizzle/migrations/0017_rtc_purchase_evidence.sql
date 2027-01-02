-- Documentary regular-group IBS/CBS evidence; never an automatically recognized credit.
-- Existing rows remain NULL for unextracted item amounts. Exact duplicate imports are read-only.
alter table public.fiscal_document_items
  add column rtc_base numeric(15,2) check(rtc_base>=0),
  add column rtc_ibs numeric(15,2) check(rtc_ibs>=0),
  add column rtc_cbs numeric(15,2) check(rtc_cbs>=0);

create or replace function public.import_fiscal_nfe(_company_id uuid,_actor_id uuid,_xml text,_data jsonb)
returns jsonb language plpgsql security invoker set search_path = pg_catalog as $$
declare
  doc_id uuid;
  source_hash text;
  existing_hash text;
  existing_direction text;
  doc_direction text;
  doc_recipient_kind text;
  tenant_cnpj text;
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

  -- The selected direction is relative to the tenant, not the emitter's tpNF.
  -- Legacy P1 payloads have no direction and were exclusively received/CNPJ.
  doc_direction := coalesce(_data->>'direction','received');
  doc_recipient_kind := coalesce(_data->>'recipient_kind','CNPJ');
  if doc_direction not in ('received','issued') or doc_recipient_kind not in ('CNPJ','CPF')
    or (doc_direction='received' and doc_recipient_kind <> 'CNPJ')
    or (doc_recipient_kind='CNPJ' and _data->>'recipient_cnpj' is null)
    or (doc_recipient_kind='CPF' and _data->>'recipient_cnpj' is not null)
    or (_data ? 'direction' and coalesce(_data->>'operation_type','') not in ('0','1')) then
    raise exception 'Tipo de documento ou destinatário inválido.' using errcode='22023';
  end if;
  tenant_cnpj := case when doc_direction='received' then _data->>'recipient_cnpj' else _data->>'issuer_cnpj' end;
  if not exists (
    select 1 from public.companies c where c.id=_company_id and c.active and c.cnpj::text=tenant_cnpj
    union all
    select 1 from public.branches b where b.company_id=_company_id and b.active and b.cnpj::text=tenant_cnpj
  ) then raise exception 'CNPJ da parte selecionada não pertence à empresa.' using errcode='22023'; end if;
  lines := jsonb_array_length(_data->'items');
  if lines not between 1 and 990 then raise exception 'Quantidade de itens inválida.' using errcode='22023'; end if;
  source_hash := encode(sha256(convert_to(_xml,'UTF8')),'hex');

  select id,source_sha256,direction into doc_id,existing_hash,existing_direction from public.fiscal_documents
    where company_id=_company_id and access_key=_data->>'access_key';
  if found then
    if existing_direction<>doc_direction then raise exception 'Chave já registrada em outra direção.' using errcode='23505'; end if;
    if existing_hash<>source_hash then raise exception 'Chave já importada com conteúdo diferente. Revise o XML.' using errcode='23505'; end if;
    return jsonb_build_object('id',doc_id,'outcome','duplicate');
  end if;

  insert into public.fiscal_documents (
    company_id,access_key,issued_at,issue_date,series,number,issuer_cnpj,issuer_name,issuer_crt,recipient_cnpj,direction,recipient_kind,operation_type,
    protocol,status_code,invoice_total,product_total,invoice_total_rtc,freight,discount,
    icms,icms_st,ipi,pis,cofins,ibs,cbs,item_count,source_sha256,imported_by
  ) values (
    _company_id,_data->>'access_key',(_data->>'issued_at')::timestamptz,(_data->>'issue_date')::date,
    _data->>'series',_data->>'number',_data->>'issuer_cnpj',_data->>'issuer_name',_data->>'issuer_crt',_data->>'recipient_cnpj',doc_direction,doc_recipient_kind,_data->>'operation_type',
    _data->>'protocol',_data->>'status_code',(_data->>'invoice_total')::numeric,(_data->>'product_total')::numeric,
    (_data->>'invoice_total_rtc')::numeric,(_data->>'freight')::numeric,(_data->>'discount')::numeric,
    (_data->>'icms')::numeric,(_data->>'icms_st')::numeric,(_data->>'ipi')::numeric,(_data->>'pis')::numeric,
    (_data->>'cofins')::numeric,(_data->>'ibs')::numeric,(_data->>'cbs')::numeric,lines,source_hash,_actor_id
  ) returning id into doc_id;
  insert into public.fiscal_document_sources(company_id,document_id,xml_text) values(_company_id,doc_id,_xml);
  insert into public.fiscal_document_items (
    company_id,document_id,line,supplier_code,description,ncm,cest,cfop,unit,quantity,unit_price,product_total,
    icms_code,pis_code,cofins_code,ibs_cbs_code,tax_class,product_discount,icms_origin,sn_credit_rate,sn_credit_amount,rtc_base,rtc_ibs,rtc_cbs
  )
  select _company_id,doc_id,t.line,t.supplier_code,t.description,t.ncm,t.cest,t.cfop,t.unit,
    t.quantity,t.unit_price,t.product_total,t.icms_code,t.pis_code,t.cofins_code,t.ibs_cbs_code,t.tax_class,t.product_discount,t.icms_origin,t.sn_credit_rate,t.sn_credit_amount,t.rtc_base,t.rtc_ibs,t.rtc_cbs
  from jsonb_to_recordset(_data->'items') as t(
    line integer,supplier_code text,description text,ncm text,cest text,cfop text,unit text,
    quantity numeric,unit_price numeric,product_total numeric,icms_code text,pis_code text,
    cofins_code text,ibs_cbs_code text,tax_class text,product_discount numeric,icms_origin text,sn_credit_rate numeric,sn_credit_amount numeric,rtc_base numeric,rtc_ibs numeric,rtc_cbs numeric
  );
  insert into public.audit_logs(company_id,user_id,action,entity,entity_id,details)
    values(_company_id,_actor_id,'import','fiscal_documents',doc_id,
    jsonb_build_object('access_key',_data->>'access_key','source_sha256',source_hash,'item_count',lines,'direction',doc_direction));
  return jsonb_build_object('id',doc_id,'outcome','imported');
end;
$$;
revoke all on function public.import_fiscal_nfe(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_fiscal_nfe(uuid,uuid,text,jsonb) to service_role;

-- Monthly documentary coverage, not supplier eligibility or a cost ranking.
-- Group by CNPJ + CRT actually stated in XML, never infer the RTC regime from CRT.
create function public.fiscal_supplier_rtc_summary(_company_id uuid,_period date,_issuer_cnpj text,_page integer)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
begin
 if not fiscal_private.has_company_wide_role(_company_id,array['admin','diretoria','fiscal','auditor']::public.app_role[])
 then raise exception 'Acesso negado.' using errcode='42501'; end if;
 if _period is null or not isfinite(_period) or extract(day from _period)<>1
 or _period<'1900-01-01'::date or _period>'9998-12-01'::date
 or _page is null or _page not between 0 and 10000
 or (_issuer_cnpj is not null and _issuer_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$')
 then raise exception 'Filtro inválido.' using errcode='22023'; end if;
 return (with grouped as materialized (
 select issuer_cnpj,issuer_crt,max(issuer_name) as issuer_name,count(*) as documents,
 sum(invoice_total)::text as invoice_total,
 sum(invoice_total_rtc)::text as invoice_total_rtc,count(invoice_total_rtc) as rtc_total_documents,
 sum(ibs)::text as ibs,count(ibs) as ibs_documents,
 sum(cbs)::text as cbs,count(cbs) as cbs_documents,
 min(issue_date) as first_date,max(issue_date) as last_date
 from public.fiscal_documents
 where company_id=_company_id and direction='received' and operation_type='1'
 and issue_date>=_period and issue_date<(_period+interval '1 month')::date
 and (_issuer_cnpj is null or issuer_cnpj=_issuer_cnpj)
 group by issuer_cnpj,issuer_crt
 ), paged as (
 select * from grouped order by invoice_total::numeric desc,issuer_cnpj,issuer_crt nulls last limit 30 offset _page*30
 )
 select jsonb_build_object('count',(select count(*) from grouped),'rows',coalesce((select jsonb_agg(to_jsonb(p) order by invoice_total::numeric desc,issuer_cnpj,issuer_crt nulls last) from paged p),'[]'::jsonb)));
end;
$$;
revoke all on function public.fiscal_supplier_rtc_summary(uuid,date,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.fiscal_supplier_rtc_summary(uuid,date,text,integer) to authenticated;

-- Extend exact SKU evidence by phase, avoiding summing test and post-transition
-- highlights as if they had the same meaning. No special-group or presumptive credit.
create or replace function public.agne_position_invoice_evidence(_company_id uuid,_position_id uuid,_sku text,_issuer_cnpj text,_supplier_code text,_cfop text,_start date,_end date)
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
 select i.quantity,i.product_total,i.unit_price,d.issue_date,d.id as document_id,i.rtc_ibs,i.rtc_cbs
 from public.fiscal_document_items i join public.fiscal_documents d on d.company_id=i.company_id and d.id=i.document_id
 where i.company_id=_company_id and d.direction='received' and d.operation_type='1' and d.issuer_cnpj=_issuer_cnpj
 and d.issue_date between _start and _end and i.supplier_code=_supplier_code and i.cfop=_cfop
 and upper(btrim(i.unit))=upper(btrim(r.unit)) and i.quantity>0
 )
 select jsonb_build_object('lines',count(*),'documents',count(distinct document_id),'quantity',coalesce(sum(quantity),0)::text,
 'gross_value',coalesce(sum(product_total),0)::text,'gross_weighted_price',round(sum(product_total)/nullif(sum(quantity),0),4)::text,
  'unit_price_min',min(unit_price)::text,'unit_price_max',max(unit_price)::text,'first_date',min(issue_date),'last_date',max(issue_date),
 'rtc_test',jsonb_build_object('items',count(*) filter(where issue_date between '2026-01-01'::date and '2027-02-28'::date),
 'ibs',(sum(rtc_ibs) filter(where issue_date between '2026-01-01'::date and '2027-02-28'::date))::text,
 'cbs',(sum(rtc_cbs) filter(where issue_date between '2026-01-01'::date and '2027-02-28'::date))::text,
 'ibs_items',count(rtc_ibs) filter(where issue_date between '2026-01-01'::date and '2027-02-28'::date),
 'cbs_items',count(rtc_cbs) filter(where issue_date between '2026-01-01'::date and '2027-02-28'::date)),
 'rtc_2027',jsonb_build_object('items',count(*) filter(where issue_date between '2027-03-01'::date and '2027-12-31'::date),
 'ibs',(sum(rtc_ibs) filter(where issue_date between '2027-03-01'::date and '2027-12-31'::date))::text,
 'cbs',(sum(rtc_cbs) filter(where issue_date between '2027-03-01'::date and '2027-12-31'::date))::text,
 'ibs_items',count(rtc_ibs) filter(where issue_date between '2027-03-01'::date and '2027-12-31'::date),
 'cbs_items',count(rtc_cbs) filter(where issue_date between '2027-03-01'::date and '2027-12-31'::date)))
 from evidence);
end;
$$;
revoke all on function public.agne_position_invoice_evidence(uuid,uuid,text,text,text,text,date,date) from public,anon,authenticated,service_role;
grant execute on function public.agne_position_invoice_evidence(uuid,uuid,text,text,text,text,date,date) to authenticated;
