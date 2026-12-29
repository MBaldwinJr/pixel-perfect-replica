-- Additive P1 extension: issued and received NF-e, no personal recipient identifier in public rows.
-- Existing records from 0008 were received CNPJ; tpNF was not stored, so it stays NULL.
alter table public.fiscal_documents
  alter column recipient_cnpj drop not null,
  add column direction text not null default 'received' check(direction in ('received','issued')),
  add column recipient_kind text not null default 'CNPJ' check(recipient_kind in ('CNPJ','CPF')),
  add column operation_type text check(operation_type in ('0','1')),
  add constraint fiscal_document_recipient_identity_check check (
    (recipient_kind='CNPJ' and recipient_cnpj is not null) or
    (recipient_kind='CPF' and recipient_cnpj is null and direction='issued')
  ),
  add constraint fiscal_issued_operation_type_check check(direction='received' or operation_type is not null);
create index fiscal_documents_company_direction_date_idx
  on public.fiscal_documents(company_id,direction,issue_date desc,id);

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
    company_id,access_key,issued_at,issue_date,series,number,issuer_cnpj,issuer_name,recipient_cnpj,direction,recipient_kind,operation_type,
    protocol,status_code,invoice_total,product_total,invoice_total_rtc,freight,discount,
    icms,icms_st,ipi,pis,cofins,ibs,cbs,item_count,source_sha256,imported_by
  ) values (
    _company_id,_data->>'access_key',(_data->>'issued_at')::timestamptz,(_data->>'issue_date')::date,
    _data->>'series',_data->>'number',_data->>'issuer_cnpj',_data->>'issuer_name',_data->>'recipient_cnpj',doc_direction,doc_recipient_kind,_data->>'operation_type',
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
    jsonb_build_object('access_key',_data->>'access_key','source_sha256',source_hash,'item_count',lines,'direction',doc_direction));
  return jsonb_build_object('id',doc_id,'outcome','imported');
end;
$$;
revoke all on function public.import_fiscal_nfe(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.import_fiscal_nfe(uuid,uuid,text,jsonb) to service_role;

create function public.fiscal_document_summary_direction(_company_id uuid,_period date,_direction text)
returns jsonb language plpgsql stable security invoker set search_path = pg_catalog as $$
declare result jsonb;
begin
  if _direction is null or _direction not in ('received','issued') then
    raise exception 'Tipo de documento inválido.' using errcode='22023';
  end if;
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
    where company_id=_company_id and direction=_direction and issue_date>=_period and issue_date<(_period+interval '1 month')::date;
  return result;
end;
$$;
revoke all on function public.fiscal_document_summary_direction(uuid,date,text) from public,anon,authenticated;
grant execute on function public.fiscal_document_summary_direction(uuid,date,text) to authenticated;

-- Preserve the old received-only RPC contract for P1 consumers.
create or replace function public.fiscal_document_summary(_company_id uuid,_period date)
returns jsonb language sql stable security invoker set search_path = pg_catalog as $$
  select public.fiscal_document_summary_direction(_company_id,_period,'received');
$$;
revoke all on function public.fiscal_document_summary(uuid,date) from public,anon,authenticated;
grant execute on function public.fiscal_document_summary(uuid,date) to authenticated;
