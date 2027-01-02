-- Synthetic P1 data only. All rows and temporary helpers are rolled back.
begin;
create temp table results(test text, ok boolean not null);
grant all on results to authenticated,anon,service_role;
create function pg_temp.expect_state(label text,statement text,expected text)
returns void language plpgsql as $$
begin
  begin
    execute statement;
    insert into results values(label,false);
  exception when others then
    insert into results values(label,sqlstate=expected);
    if sqlstate<>expected then raise notice 'Unexpected SQLSTATE % for %: %',sqlstate,label,sqlerrm; end if;
  end;
end;
$$;
insert into auth.users(id,email) values
 ('31000000-0000-4000-8000-000000000001','p1-admin@test.invalid'),
 ('31000000-0000-4000-8000-000000000002','p1-auditor@test.invalid'),
 ('31000000-0000-4000-8000-000000000003','p1-other@test.invalid'),
 ('31000000-0000-4000-8000-000000000004','p1-branch@test.invalid');
insert into public.companies(id,legal_name,cnpj,tax_regime,state) values
 ('32000000-0000-4000-8000-000000000001','P1 tenant A','12345678000195','lucro_real','RS'),
 ('32000000-0000-4000-8000-000000000002','P1 tenant B','11222333000181','lucro_real','RS');
insert into public.branches(id,company_id,name,cnpj,state) values
 ('33000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001','P1 branch','12345678000276','RS');
insert into public.user_roles(company_id,user_id,role,branch_id) values
 ('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','admin',null),
 ('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000002','auditor',null),
 ('32000000-0000-4000-8000-000000000002','31000000-0000-4000-8000-000000000003','admin',null),
 ('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000004','fiscal','33000000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into public.fiscal_suppliers(company_id,cnpj,legal_name,state,active)
 values('32000000-0000-4000-8000-000000000001','11222333000181','P1 supplier','RS',true);
insert into public.fiscal_products(company_id,sku,description,unit,ncm,cest,active)
 values('32000000-0000-4000-8000-000000000001','SKU-1','P1 product','UN','25232910',null,true);
insert into results select 'admin creates supplier and product', (select count(*) from public.fiscal_suppliers)=1 and (select count(*) from public.fiscal_products)=1;
update public.fiscal_products set ncm='25232990' where sku='SKU-1';
insert into results select 'catalog edit persisted', (select ncm from public.fiscal_products where sku='SKU-1')='25232990';
select pg_temp.expect_state('invalid supplier check digit rejected',$q$insert into public.fiscal_suppliers(company_id,cnpj,legal_name,state) values('32000000-0000-4000-8000-000000000001','11222333000182','Invalid','RS')$q$,'23514');
select pg_temp.expect_state('duplicate supplier rejected',$q$insert into public.fiscal_suppliers(company_id,cnpj,legal_name,state) values('32000000-0000-4000-8000-000000000001','11222333000181','Duplicate','RS')$q$,'23505');
select pg_temp.expect_state('duplicate SKU case insensitive',$q$insert into public.fiscal_products(company_id,sku,description,unit) values('32000000-0000-4000-8000-000000000001','sku-1','Duplicate','UN')$q$,'23505');
select pg_temp.expect_state('foreign tenant insert forbidden',$q$insert into public.fiscal_products(company_id,sku,description,unit) values('32000000-0000-4000-8000-000000000002','X','Forbidden','UN')$q$,'42501');
select pg_temp.expect_state('tenant reassignment forbidden',$q$update public.fiscal_products set company_id='32000000-0000-4000-8000-000000000002'$q$,'42501');
select pg_temp.expect_state('supplier identity immutable',$q$update public.fiscal_suppliers set cnpj='12345678000195'$q$,'42501');
select pg_temp.expect_state('direct document insert forbidden',$q$insert into public.fiscal_documents(company_id) values('32000000-0000-4000-8000-000000000001')$q$,'42501');
select pg_temp.expect_state('direct raw source select forbidden',$q$select * from public.fiscal_document_sources$q$,'42501');
select pg_temp.expect_state('client cannot invoke trusted import',$q$select public.import_fiscal_nfe(null,null,'x','{}')$q$,'42501');
insert into results select 'admin authorized preflight',public.can_import_fiscal_nfe('32000000-0000-4000-8000-000000000001');

-- Service RPC receives a parsed payload only from a trusted server. Parser
-- and real browser path are separately tested; this suite tests transactions.
reset role;
create temp table payload(data jsonb);
grant select on payload to service_role;
insert into payload values ('{
 "access_key":"43261211222333000181550010000000011123456780",
 "issued_at":"2026-12-01T10:00:00-03:00","issue_date":"2026-12-01","series":"1","number":"1",
 "issuer_cnpj":"11222333000181","issuer_name":"P1 synthetic supplier","issuer_crt":"1","recipient_cnpj":"12345678000195",
 "protocol":"123456789012345","status_code":"100","invoice_total":"20.30","product_total":"20.30","icms":"0.10","pis":"0.00",
 "items":[{"line":1,"supplier_code":"SKU-F","description":"P1 sample","ncm":"25232910","cfop":"5102","unit":"UN","quantity":"2.0000","unit_price":"10.1500000000","product_total":"20.30","icms_code":"101","icms_origin":"0","product_discount":"0.60","sn_credit_rate":"2.5000","sn_credit_amount":"1.25"}]
}');
set local role service_role;
select pg_temp.expect_state('wrong actor rejected',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003','<synthetic/>',(select data from payload))$q$,'42501');
select pg_temp.expect_state('branch scoped actor rejected',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000004','<synthetic/>',(select data from payload))$q$,'42501');
select pg_temp.expect_state('wrong recipient rejected',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<synthetic/>',(select jsonb_set(data,'{recipient_cnpj}','"11222333000181"') from payload))$q$,'22023');
select pg_temp.expect_state('invalid item rolls back document',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<synthetic/>',(select jsonb_set(data,'{items,0,ncm}','"BAD"') from payload))$q$,'23514');
select pg_temp.expect_state('invalid SN percentage rolls back document',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<synthetic/>',(select jsonb_set(data,'{items,0,sn_credit_rate}','"101.00"') from payload))$q$,'23514');
insert into results select 'failed import leaves no document or source', (select count(*) from public.fiscal_documents)=0 and (select count(*) from public.fiscal_document_sources)=0;
insert into results select 'first import recorded',(public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<synthetic/>',(select data from payload))->>'outcome')='imported';
insert into results select 'identical retry idempotent',(public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<synthetic/>',(select data from payload))->>'outcome')='duplicate';
select pg_temp.expect_state('same key different source rejected',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<different/>',(select data from payload))$q$,'23505');
insert into results select 'exactly one document item and source', (select count(*) from public.fiscal_documents)=1 and (select count(*) from public.fiscal_document_items)=1 and (select count(*) from public.fiscal_document_sources)=1;
insert into results select 'SN evidence and issuer CRT stored exactly', exists(select 1 from public.fiscal_documents d join public.fiscal_document_items i on d.id=i.document_id and d.company_id=i.company_id where d.issuer_crt='1' and i.icms_origin='0' and i.product_discount=0.60 and i.sn_credit_rate=2.5000 and i.sn_credit_amount=1.25);
insert into results select 'raw source hash retained', exists(select 1 from public.fiscal_documents d join public.fiscal_document_sources s on d.id=s.document_id where d.source_sha256=encode(sha256(convert_to(s.xml_text,'UTF8')),'hex'));
reset role;
insert into results select 'one audit event with actor', (select count(*) from public.audit_logs where company_id='32000000-0000-4000-8000-000000000001' and action='import' and user_id='31000000-0000-4000-8000-000000000001')=1;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into results select 'auditor reads document and item', (select count(*) from public.fiscal_documents)=1 and (select count(*) from public.fiscal_document_items)=1;
insert into results select 'auditor cannot import',not public.can_import_fiscal_nfe('32000000-0000-4000-8000-000000000001');
select pg_temp.expect_state('auditor write denied',$q$insert into public.fiscal_products(company_id,sku,description,unit) values('32000000-0000-4000-8000-000000000001','NO','No','UN')$q$,'42501');
insert into results select 'exact summary missing differs from zero', (s->>'documents')::integer=1 and s->'taxes'->'pis'->>'amount'='0.00' and s->'taxes'->'icms'->>'amount'='0.10' and s->'taxes'->'ibs'->>'amount' is null and (s->'taxes'->'ibs'->>'documents')::integer=0
from (select public.fiscal_document_summary('32000000-0000-4000-8000-000000000001','2026-12-01') s) x;
insert into results select 'empty month has no monetary totals', (s->>'documents')::integer=0 and s->>'invoice_total' is null and s->'sn_credit'->>'amount' is null and (s->'sn_credit'->>'items')::int=0
from (select public.fiscal_document_summary('32000000-0000-4000-8000-000000000001','2027-01-01') s) x;
select pg_temp.expect_state('summary rejects non month boundary',$q$select public.fiscal_document_summary('32000000-0000-4000-8000-000000000001','2026-12-02')$q$,'22023');
select pg_temp.expect_state('auditor cannot access another tenant summary',$q$select public.fiscal_document_summary('32000000-0000-4000-8000-000000000002','2026-12-01')$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'other admin sees no prior tenant data',(select count(*) from public.fiscal_documents)=0 and (select count(*) from public.fiscal_document_items)=0 and (select count(*) from public.fiscal_suppliers)=0 and (select count(*) from public.fiscal_products)=0;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
insert into results select 'branch fiscal sees no company wide data',(select count(*) from public.fiscal_documents)=0 and (select count(*) from public.fiscal_products)=0 and not public.can_import_fiscal_nfe('32000000-0000-4000-8000-000000000001');
reset role;
-- Issued NF-e: tenant must be issuer, CPF is not present in normalized rows.
create temp table issued_payload as select jsonb_set(data || jsonb_build_object(
  'direction','issued','recipient_kind','CPF','recipient_cnpj',null,'operation_type','1',
  'issuer_cnpj','12345678000195','access_key','43261212345678000195550010000000021123456780',
   'invoice_total','31.25','icms','2.20','pis','0.99'
),'{items,0,sn_credit_amount}','"0.00"') as data from payload;
grant select on issued_payload to service_role;
set local role service_role;
select pg_temp.expect_state('issued foreign issuer rejected',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<issued/>',(select jsonb_set(data,'{issuer_cnpj}','"11222333000181"') from issued_payload))$q$,'22023');
select pg_temp.expect_state('received CPF forbidden',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<issued/>',(select jsonb_set(data,'{direction}','"received"') from issued_payload))$q$,'22023');
select pg_temp.expect_state('issued invalid tpNF rejected',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<issued/>',(select jsonb_set(data,'{operation_type}','"2"') from issued_payload))$q$,'22023');
insert into results select 'issued CPF imported', (public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<issued/>',(select data from issued_payload))->>'outcome')='imported';
insert into results select 'issued retry idempotent', (public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<issued/>',(select data from issued_payload))->>'outcome')='duplicate';
select pg_temp.expect_state('same key cannot change direction',$q$select public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<issued/>',(select data || '{"direction":"received","recipient_kind":"CNPJ","recipient_cnpj":"12345678000195"}'::jsonb from issued_payload))$q$,'23505');
insert into results select 'CPF represented without identifier in row', exists(select 1 from public.fiscal_documents where direction='issued' and recipient_kind='CPF' and recipient_cnpj is null and operation_type='1');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'issued and received summaries remain separate', (i->>'documents')::int=1 and i->>'invoice_total'='31.25' and (r->>'documents')::int=1 and r->>'invoice_total'='20.30'
from (select public.fiscal_document_summary_direction('32000000-0000-4000-8000-000000000001','2026-12-01','issued') i,public.fiscal_document_summary('32000000-0000-4000-8000-000000000001','2026-12-01') r) x;
insert into results select 'SN credit remains separate from ICMS across directions', i->'sn_credit'->>'amount'='0.00' and (i->'sn_credit'->>'items')::int=1 and r->'sn_credit'->>'amount'='1.25' and (r->'sn_credit'->>'documents')::int=1 and r->'taxes'->'icms'->>'amount'='0.10'
from (select public.fiscal_document_summary_direction('32000000-0000-4000-8000-000000000001','2026-12-01','issued') i, public.fiscal_document_summary('32000000-0000-4000-8000-000000000001','2026-12-01') r) x;
select pg_temp.expect_state('invalid summary direction rejected',$q$select public.fiscal_document_summary_direction('32000000-0000-4000-8000-000000000001','2026-12-01','all')$q$,'22023');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'issued document invisible to another tenant', (select count(*) from public.fiscal_documents where direction='issued')=0;
select pg_temp.expect_state('issued summary inaccessible across tenant',$q$select public.fiscal_document_summary_direction('32000000-0000-4000-8000-000000000001','2026-12-01','issued')$q$,'42501');
reset role;
set local role anon;
select pg_temp.expect_state('anonymous cannot read catalog',$q$select * from public.fiscal_suppliers$q$,'42501');
select pg_temp.expect_state('anonymous cannot read issued summary',$q$select public.fiscal_document_summary_direction('32000000-0000-4000-8000-000000000001','2026-12-01','issued')$q$,'42501');
select pg_temp.expect_state('anonymous cannot read summary',$q$select public.fiscal_document_summary('32000000-0000-4000-8000-000000000001','2026-12-01')$q$,'42501');
reset role;


-- AGNE immutable snapshot and tenant isolation; synthetic product records only.
insert into auth.users(id,email) values ('31000000-0000-4000-8000-000000000005','p1-commercial@test.invalid');
insert into public.user_roles(company_id,user_id,role) values ('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000005','comercial');
create temp table agne_fixture(data jsonb);
grant select on agne_fixture to service_role;
insert into agne_fixture values ('[{"sku":"001","barcode":null,"description":"Synthetic product","ncm":"00000000","cest":null,"st_flag":"N","icms_rate":"17.00","mva_rate":"0.00","base_reduction":"0.00","last_purchase":"1.20","real_cost":"-0.01","sale_price":"2.30","source_page":1}]');
set local role service_role;
insert into results select 'AGNE import first snapshot',(public.import_agne_product_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'Synthetic report',1,(select data from agne_fixture))->>'outcome')='imported';
insert into results select 'AGNE identical retry idempotent',(public.import_agne_product_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'Synthetic report',1,(select data from agne_fixture))->>'outcome')='duplicate';
select pg_temp.expect_state('AGNE different content same source hash rejected',$q$select public.import_agne_product_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'Changed report',1,(select data from agne_fixture))$q$,'23505');
select pg_temp.expect_state('AGNE duplicate SKU rolls back entire batch',$q$select public.import_agne_product_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'Synthetic report',1,(select data||data from agne_fixture))$q$,'23505');
select pg_temp.expect_state('AGNE excessive decimal scale rejected',$q$select public.import_agne_product_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'Synthetic report',1,(select jsonb_set(data,'{0,real_cost}','"0.001"') from agne_fixture))$q$,'22023');
select pg_temp.expect_state('AGNE other tenant actor denied',$q$select public.import_agne_product_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003',repeat('b',64),'Synthetic report',1,(select data from agne_fixture))$q$,'42501');
select pg_temp.expect_state('AGNE auditor import denied',$q$select public.import_agne_product_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000002',repeat('b',64),'Synthetic report',1,(select data from agne_fixture))$q$,'42501');
insert into results select 'AGNE snapshots atomic and signed costs retained',(select count(*) from public.fiscal_erp_product_imports)=1 and (select count(*) from public.fiscal_erp_product_rows where sku='001' and real_cost=-0.01 and cest is null)=1;
reset role;
insert into results select 'AGNE auditable import and manual catalog intact',(select count(*) from public.audit_logs where entity='fiscal_erp_product_imports')=1 and (select count(*) from public.fiscal_products)=1;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'AGNE admin reads snapshot',(select count(*) from public.fiscal_erp_product_rows)=1;
select pg_temp.expect_state('AGNE browser cannot call privileged RPC',$q$select public.import_agne_product_report(null,null,null,null,null,null)$q$,'42501');
select pg_temp.expect_state('AGNE browser cannot mutate rows',$q$update public.fiscal_erp_product_rows set real_cost=0$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into results select 'AGNE auditor can read rows',(select count(*) from public.fiscal_erp_product_rows)=1;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'AGNE other tenant sees no rows or snapshots',(select count(*) from public.fiscal_erp_product_rows)=0 and (select count(*) from public.fiscal_erp_product_imports)=0;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
insert into results select 'AGNE commercial profile cannot read costs',(select count(*) from public.fiscal_erp_product_rows)=0;
reset role;
set local role anon;
select pg_temp.expect_state('AGNE anonymous cannot read rows',$q$select * from public.fiscal_erp_product_rows$q$,'42501');
reset role;


-- Supplier snapshot: duplicates by business ID must not merge internal codes.
create temp table agne_supplier_fixture(data jsonb);
grant select on agne_supplier_fixture to service_role;
insert into agne_supplier_fixture values ('[
 {"code":"001","name":"Synthetic supplier A","person_type":"legal","document_kind":"cnpj","cnpj":"11222333000181","status":"active","source_page":1,"printed_page":1},
 {"code":"002","name":"Synthetic supplier B","person_type":null,"document_kind":"cnpj","cnpj":"11222333000181","status":"inactive","source_page":1,"printed_page":1},
 {"code":"003","name":"Synthetic person","person_type":"natural","document_kind":"cpf","cnpj":null,"status":"active","source_page":1,"printed_page":1},
 {"code":"004","name":"Synthetic invalid business","person_type":"legal","document_kind":"cnpj","cnpj":"00000000000000","status":"active","source_page":1,"printed_page":1}
]');
set local role service_role;
insert into results select 'supplier AGNE first import',(public.import_agne_supplier_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'Synthetic report','2026-12-01T12:00:00',1,(select data from agne_supplier_fixture))->>'outcome')='imported';
insert into results select 'supplier AGNE retry idempotent',(public.import_agne_supplier_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'Synthetic report','2026-12-01T12:00:00',1,(select data from agne_supplier_fixture))->>'outcome')='duplicate';
select pg_temp.expect_state('supplier AGNE conflict on same source',$q$select public.import_agne_supplier_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'Changed report','2026-12-01T12:00:00',1,(select data from agne_supplier_fixture))$q$,'23505');
select pg_temp.expect_state('supplier AGNE duplicate internal codes roll back',$q$select public.import_agne_supplier_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'Synthetic report','2026-12-01T12:00:00',1,(select data||data from agne_supplier_fixture))$q$,'23505');
select pg_temp.expect_state('supplier AGNE unknown CPF field denied',$q$select public.import_agne_supplier_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'Synthetic report','2026-12-01T12:00:00',1,(select jsonb_set(data,'{2,cpf}','"12345678900"') from agne_supplier_fixture))$q$,'22023');
select pg_temp.expect_state('supplier AGNE CPF cannot be stored in CNPJ field',$q$select public.import_agne_supplier_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'Synthetic report','2026-12-01T12:00:00',1,(select jsonb_set(data,'{2,cnpj}','"12345678900"') from agne_supplier_fixture))$q$,'22023');
select pg_temp.expect_state('supplier AGNE incomplete pages denied',$q$select public.import_agne_supplier_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'Synthetic report','2026-12-01T12:00:00',2,(select data from agne_supplier_fixture))$q$,'22023');
select pg_temp.expect_state('supplier AGNE wrong tenant actor denied',$q$select public.import_agne_supplier_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003',repeat('b',64),'Synthetic report','2026-12-01T12:00:00',1,(select data from agne_supplier_fixture))$q$,'42501');
insert into results select 'supplier AGNE distinct codes preserved and calculated validity',(select count(*) from public.fiscal_erp_supplier_imports)=1 and (select count(*) from public.fiscal_erp_supplier_rows)=4 and (select count(*) from public.fiscal_erp_supplier_rows where cnpj_valid)=2 and (select count(*) from public.fiscal_erp_supplier_rows where cnpj_valid=false)=1 and (select count(*) from public.fiscal_erp_supplier_rows where document_kind='cpf' and cnpj is null)=1;
reset role;
insert into results select 'supplier AGNE auditable import and manual supplier intact',(select count(*) from public.audit_logs where entity='fiscal_erp_supplier_imports')=1 and (select count(*) from public.fiscal_suppliers)=1;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'supplier AGNE admin reads snapshot',(select count(*) from public.fiscal_erp_supplier_rows)=4;
select pg_temp.expect_state('supplier AGNE browser cannot call privileged RPC',$q$select public.import_agne_supplier_report(null,null,null,null,null,null,null)$q$,'42501');
select pg_temp.expect_state('supplier AGNE browser cannot mutate rows',$q$update public.fiscal_erp_supplier_rows set name='Changed'$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into results select 'supplier AGNE auditor can read rows',(select count(*) from public.fiscal_erp_supplier_rows)=4;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'supplier AGNE tenant isolation',(select count(*) from public.fiscal_erp_supplier_rows)=0 and (select count(*) from public.fiscal_erp_supplier_imports)=0;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
insert into results select 'supplier AGNE commercial cannot read rows',(select count(*) from public.fiscal_erp_supplier_rows)=0;
reset role;
set local role anon;
select pg_temp.expect_state('supplier AGNE anonymous denied',$q$select * from public.fiscal_erp_supplier_rows$q$,'42501');
reset role;


-- AGNE 5055: signed balances and declared totals remain immutable.
create temp table agne_stock_fixture(data jsonb);
grant select on agne_stock_fixture to service_role;
insert into agne_stock_fixture values ('[
 {"sku":"001","description":"Synthetic negative","reference":null,"reference_joined":true,"barcode":null,"unit":"UN","quantity":"-2.00","unit_cost":"3.00","total_cost":"-6.00","wholesale_price":"0.00","total_wholesale":"0.00","retail_price":"4.50","total_retail":"-9.00","flag":"L","source_page":1},
 {"sku":"002","description":"Synthetic zero cost","reference":null,"reference_joined":false,"barcode":null,"unit":"MT","quantity":"3.00","unit_cost":"0.00","total_cost":"0.00","wholesale_price":"0.00","total_wholesale":"0.00","retail_price":"5.00","total_retail":"15.00","flag":"L","source_page":1}
]');
set local role service_role;
insert into results select 'stock first import',(public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'1 - Test company',1,'["2026-12-01T12:00:00"]'::jsonb,'{"store_code":"1","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select data from agne_stock_fixture)))->>'outcome'='imported';
insert into results select 'stock retry idempotent',(public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'1 - Test company',1,'["2026-12-01T12:00:00"]'::jsonb,'{"store_code":"1","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select data from agne_stock_fixture)))->>'outcome'='duplicate';
select pg_temp.expect_state('stock conflict',$q$select public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'1 - Test company',1,'["2026-12-01T12:00:00"]'::jsonb,'{"store_code":"1","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select jsonb_set(data,'{0,total_cost}','"-6.01"') from agne_stock_fixture))$q$,'23505');
select pg_temp.expect_state('stock duplicate SKU rolls back',$q$select public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'1 - Test company',1,'["2026-12-01T12:00:00"]'::jsonb,'{"store_code":"1","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select data||data from agne_stock_fixture))$q$,'23505');
select pg_temp.expect_state('stock invalid scale',$q$select public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'1 - Test company',1,'["2026-12-01T12:00:00"]'::jsonb,'{"store_code":"1","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select jsonb_set(data,'{0,total_cost}','"-6.001"') from agne_stock_fixture))$q$,'22023');
select pg_temp.expect_state('stock unknown key',$q$select public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'1 - Test company',1,'["2026-12-01T12:00:00"]'::jsonb,'{"store_code":"1","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select jsonb_set(data,'{0,extra}','"x"') from agne_stock_fixture))$q$,'22023');
select pg_temp.expect_state('stock invalid page date',$q$select public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'1 - Test company',1,'[]'::jsonb,'{"store_code":"1","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select data from agne_stock_fixture))$q$,'22023');
select pg_temp.expect_state('stock invalid store',$q$select public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'1 - Test company',1,'["2026-12-01T12:00:00"]'::jsonb,'{"store_code":"2","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select data from agne_stock_fixture))$q$,'22023');
select pg_temp.expect_state('stock wrong company actor',$q$select public.import_agne_stock_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003',repeat('b',64),'1 - Test company',1,'["2026-12-01T12:00:00"]'::jsonb,'{"store_code":"1","store_name":"Test store","reported_quantity":"1.00","reported_cost":"-5.99","reported_wholesale":"0.00","reported_retail":"6.00"}'::jsonb,(select data from agne_stock_fixture))$q$,'42501');

insert into results select 'stock aggregate exact and original preserved', (select count(*) from public.fiscal_erp_stock_imports)=1
 and exists(select 1 from public.fiscal_erp_stock_imports where rows_cost=-6.00 and reported_cost=-5.99 and rows_retail=6 and negative_count=1 and positive_count=1 and positive_zero_cost_count=1 and joined_reference_count=1)
 and (select count(*) from public.fiscal_erp_stock_rows)=2;
reset role;
insert into results select 'stock audit and catalog intact',(select count(*) from public.audit_logs where entity='fiscal_erp_stock_imports')=1 and (select count(*) from public.fiscal_erp_product_rows)=1;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'stock admin reads rows',(select count(*) from public.fiscal_erp_stock_rows)=2;
insert into results select 'stock catalog coverage', (s->>'matched')::int=1 and (s->>'unmatched')::int=1
from (select public.agne_stock_catalog_coverage('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_stock_imports),(select id from public.fiscal_erp_product_imports)) s) q;
select pg_temp.expect_state('stock browser cannot import',$q$select public.import_agne_stock_report(null,null,null,null,null,null,null,null)$q$,'42501');
select pg_temp.expect_state('stock browser cannot overwrite',$q$update public.fiscal_erp_stock_rows set quantity=0$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into results select 'stock auditor reads rows',(select count(*) from public.fiscal_erp_stock_rows)=2;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'stock tenant isolation',(select count(*) from public.fiscal_erp_stock_rows)=0 and (select count(*) from public.fiscal_erp_stock_imports)=0;
select pg_temp.expect_state('stock foreign coverage denied',$q$select public.agne_stock_catalog_coverage('32000000-0000-4000-8000-000000000001',null,null)$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
insert into results select 'stock commercial cannot see costs',(select count(*) from public.fiscal_erp_stock_rows)=0;
reset role;
set local role anon;
select pg_temp.expect_state('stock anonymous denied',$q$select * from public.fiscal_erp_stock_rows$q$,'42501');
reset role;



-- AGNE sales report: original totals, exact decimal quantity, ABC and snapshot joins.
create temp table agne_sales_fixture(data jsonb);
grant select on agne_sales_fixture to service_role;
insert into agne_sales_fixture values ('[{"sku": "001", "description": "Synthetic sales product", "gross_sales": "100.00", "discount": "10.00", "discount_rate": "10.00", "returns": "5.00", "freight": "2.00", "cost": "50.00", "result": "36.00", "result_rate": "41.86", "customer_count": "2", "avg_ticket": "43.00", "avg_price": "10.00", "quantity": "8.125", "net_sales": "86.00", "source_row": 3}, {"sku": "003", "description": "Synthetic sales unmatched", "gross_sales": "12.00", "discount": "0.00", "discount_rate": "0.00", "returns": "0.00", "freight": "0.00", "cost": "14.00", "result": "-2.00", "result_rate": "-16.67", "customer_count": "1", "avg_ticket": "12.00", "avg_price": "12.00", "quantity": "1.000", "net_sales": "12.00", "source_row": 4}]');
set local role service_role;
insert into results select 'sales first import',(public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'2026-01-01','2026-12-30','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select data from agne_sales_fixture)))->>'outcome'='imported';
insert into results select 'sales retry idempotent',(public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'2026-01-01','2026-12-30','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select data from agne_sales_fixture)))->>'outcome'='duplicate';
select pg_temp.expect_state('sales conflict',$q$select public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'2026-01-01','2026-12-30','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select jsonb_set(data,'{0,result}','"36.01"') from agne_sales_fixture))$q$,'23505');
select pg_temp.expect_state('sales duplicate SKU rolls back',$q$select public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'2026-01-01','2026-12-30','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select jsonb_set(data,'{1,sku}','"001"') from agne_sales_fixture))$q$,'23505');
select pg_temp.expect_state('sales invalid quantity precision',$q$select public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'2026-01-01','2026-12-30','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select jsonb_set(data,'{0,quantity}','"8.1259"') from agne_sales_fixture))$q$,'22023');
select pg_temp.expect_state('sales unknown key',$q$select public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'2026-01-01','2026-12-30','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select jsonb_set(data,'{0,extra}','"x"') from agne_sales_fixture))$q$,'22023');
select pg_temp.expect_state('sales wrong period',$q$select public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'2026-01-01','2025-12-31','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select data from agne_sales_fixture))$q$,'22023');
select pg_temp.expect_state('sales wrong actor',$q$select public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003',repeat('b',64),'2026-01-01','2026-12-30','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select data from agne_sales_fixture))$q$,'42501');
select pg_temp.expect_state('sales missing source row',$q$select public.import_agne_sales_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'2026-01-01','2026-12-30','{"gross_sales": "112.00", "discount": "10.00", "returns": "5.00", "freight": "2.00", "cost": "64.00", "result": "34.00", "customer_count": "3", "avg_ticket": "55.00", "avg_price": "22.00", "quantity": "9.130", "net_sales": "98.00"}'::jsonb,(select jsonb_set(data,'{1,source_row}','5') from agne_sales_fixture))$q$,'22023');

insert into results select 'sales exact totals, ABC and sign',
 (select count(*) from public.fiscal_erp_sales_imports)=1
 and exists(select 1 from public.fiscal_erp_sales_imports where (summary->>'quantity')::numeric=9.130 and (row_sums->>'quantity')::numeric=9.125 and (row_sums->>'net_sales')::numeric=98 and (stats->>'net_mismatch')::int=1)
 and exists(select 1 from public.fiscal_erp_sales_rows where sku='001' and abc_class='A' and quantity=8.125)
 and exists(select 1 from public.fiscal_erp_sales_rows where sku='003' and abc_class='B' and result=-2);
reset role;
insert into results select 'sales one audit and stock intact',(select count(*) from public.audit_logs where entity='fiscal_erp_sales_imports')=1 and (select count(*) from public.fiscal_erp_stock_rows)=2;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'sales admin reads',(select count(*) from public.fiscal_erp_sales_rows)=2;
insert into results select 'sales catalog match', (s->>'matched')::int=1 and (s->>'unmatched')::int=1
 from (select public.agne_sales_catalog_coverage('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_sales_imports),(select id from public.fiscal_erp_product_imports)) s) q;
insert into results select 'sales stock review distinguishes absent and matched', (s->>'matched')::int=1 and (s->>'sales_unmatched')::int=1 and (s->>'stock_absent')::int=1 and (s->>'sold_nonpositive_stock')::int=1 and jsonb_array_length(s->'top_rows')=1
 from (select public.agne_sales_stock_review('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_sales_imports),(select id from public.fiscal_erp_stock_imports)) s) q;
insert into results select 'sales ABC aggregate',(select jsonb_array_length(public.agne_sales_abc('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_sales_imports))))=2;
select pg_temp.expect_state('sales browser cannot import',$q$select public.import_agne_sales_report(null,null,null,null,null,null,null)$q$,'42501');
select pg_temp.expect_state('sales browser cannot overwrite',$q$update public.fiscal_erp_sales_rows set net_sales=0$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into results select 'sales auditor reads',(select count(*) from public.fiscal_erp_sales_rows)=2;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'sales tenant isolation',(select count(*) from public.fiscal_erp_sales_rows)=0 and (select count(*) from public.fiscal_erp_sales_imports)=0;
select pg_temp.expect_state('sales foreign review denied',$q$select public.agne_sales_stock_review('32000000-0000-4000-8000-000000000001',null,null)$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
insert into results select 'sales commercial cannot read costs',(select count(*) from public.fiscal_erp_sales_rows)=0;
reset role;
set local role anon;
select pg_temp.expect_state('sales anonymous denied',$q$select * from public.fiscal_erp_sales_rows$q$,'42501');
reset role;

-- AGNE 5068: local-derived aggregates, atomic and scoped.
create temp table agne_movement_fixture(data jsonb);
grant select on agne_movement_fixture to service_role;
insert into agne_movement_fixture values ('[{"sku":"001","description":"Synthetic movement","first_page":1,"last_page":1,"movement_count":3,"first_date":"2026-01-02","last_date":"2026-12-29","opening_quantity":"10.00","closing_quantity":"2.00","last_balance":"2.00","balance_day_sum":"500.00","negative_days":0,"zero_days":0,"continuity_errors":0,"order_errors":0,"unknown_operations":0,"sale_quantity":"9.13","return_quantity":"1.00","reversal_quantity":"0.00","entry_quantity":"0.00"}]');
set local role service_role;
insert into results select 'movement first import',(public.import_agne_movement_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'2026-01-01','2026-12-30',1,2,(select data from agne_movement_fixture)))->>'outcome'='imported';
insert into results select 'movement idempotency',(public.import_agne_movement_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'2026-01-01','2026-12-30',1,2,(select data from agne_movement_fixture)))->>'outcome'='duplicate';
select pg_temp.expect_state('movement wrong total',$q$select public.import_agne_movement_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'2026-01-01','2026-12-30',1,3,(select data from agne_movement_fixture))$q$,'22023');
select pg_temp.expect_state('movement extra private field',$q$select public.import_agne_movement_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'2026-01-01','2026-12-30',1,2,(select jsonb_set(data,'{0,customer}','"x"') from agne_movement_fixture))$q$,'22023');
select pg_temp.expect_state('movement conflict',$q$select public.import_agne_movement_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'2026-01-01','2026-12-30',1,2,(select jsonb_set(data,'{0,description}','"changed"') from agne_movement_fixture))$q$,'23505');
select pg_temp.expect_state('movement wrong actor',$q$select public.import_agne_movement_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003',repeat('b',64),'2026-01-01','2026-12-30',1,2,(select data from agne_movement_fixture))$q$,'42501');
select pg_temp.expect_state('movement duplicate SKU rollback',$q$select public.import_agne_movement_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'2026-01-01','2026-12-30',1,4,(select data||data from agne_movement_fixture))$q$,'23505');
insert into results select 'movement one snapshot and rows',(select count(*) from public.fiscal_erp_movement_imports)=1 and (select count(*) from public.fiscal_erp_movement_rows)=1;
reset role;
insert into results select 'movement audit',(select count(*) from public.audit_logs where entity='fiscal_erp_movement_imports')=1;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'movement admin reads',(select count(*) from public.fiscal_erp_movement_rows)=1;
insert into results select 'movement sales period comparison',(s->>'matched')::int=1 and (s->>'quantity_match')::int=1 and (s->>'eligible')::int=1
 from (select public.agne_movement_sales_review('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_movement_imports),(select id from public.fiscal_erp_sales_imports)) s) q;
select pg_temp.expect_state('movement browser cannot import',$q$select public.import_agne_movement_report(null,null,null,null,null,null,null,null)$q$,'42501');
select pg_temp.expect_state('movement browser cannot overwrite',$q$update public.fiscal_erp_movement_rows set closing_quantity=0$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'movement tenant isolation',(select count(*) from public.fiscal_erp_movement_rows)=0 and (select count(*) from public.fiscal_erp_movement_imports)=0;
select pg_temp.expect_state('movement foreign review denied',$q$select public.agne_movement_sales_review('32000000-0000-4000-8000-000000000001',null,null)$q$,'42501');
reset role;
set local role anon;
select pg_temp.expect_state('movement anonymous denied',$q$select * from public.fiscal_erp_movement_rows$q$,'42501');
reset role;

-- Historical AGNE positions: immutable printed values, tenant identity and boundary checks.
create temp table agne_position_fixture(data jsonb,summary jsonb);
grant select on agne_position_fixture to service_role;
insert into agne_position_fixture values ('[
 {"sku":"001","description":"Synthetic opening","unit":"UN","quantity":"10.00","unit_value":"2.00","reported_total":"20.00","joined_fields":false,"source_page":1},
 {"sku":"002","description":"Synthetic large","unit":"UN","quantity":"50000.00","unit_value":"1.00","reported_total":"50000.00","joined_fields":true,"source_page":1},
 {"sku":"003","description":"Synthetic without cost","unit":"UN","quantity":"3.00","unit_value":"0.00","reported_total":"0.00","joined_fields":false,"source_page":1},
 {"sku":"004","description":"Synthetic negative","unit":"UN","quantity":"-1.00","unit_value":"2.00","reported_total":"-2.00","joined_fields":false,"source_page":1}
]','{"position_date":"2025-12-31","valuation":"Última Compra","scope":"Sem Filtro de Empresa","item_count":4,"declared_quantity":"50012.00","declared_value":"50017.99"}');
set local role service_role;
insert into results select 'position first import',(public.import_agne_position_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'P1 tenant A','12345678000195','2026-12-31T10:00:00',1,summary,data))->>'outcome'='imported' from agne_position_fixture;
insert into results select 'position idempotency',(public.import_agne_position_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'P1 tenant A','12345678000195','2026-12-31T10:00:00',1,summary,data))->>'outcome'='duplicate' from agne_position_fixture;
select pg_temp.expect_state('position wrong tenant CNPJ',$q$select public.import_agne_position_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'P1 tenant B','11222333000181','2026-12-31T10:00:00',1,summary,data) from agne_position_fixture$q$,'22023');
select pg_temp.expect_state('position wrong actor',$q$select public.import_agne_position_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003',repeat('b',64),'P1 tenant A','12345678000195','2026-12-31T10:00:00',1,summary,data) from agne_position_fixture$q$,'42501');
select pg_temp.expect_state('position wrong total',$q$select public.import_agne_position_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'P1 tenant A','12345678000195','2026-12-31T10:00:00',1,jsonb_set(summary,'{declared_quantity}','"50013.00"'),data) from agne_position_fixture$q$,'22023');
select pg_temp.expect_state('position duplicate SKU rolls back',$q$select public.import_agne_position_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('b',64),'P1 tenant A','12345678000195','2026-12-31T10:00:00',1,summary,jsonb_set(data,'{1,sku}','"001"')) from agne_position_fixture$q$,'23505');
select pg_temp.expect_state('position conflicting digest',$q$select public.import_agne_position_report('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',repeat('a',64),'P1 tenant A','12345678000195','2026-12-31T10:00:00',1,summary,jsonb_set(data,'{1,description}','"changed"')) from agne_position_fixture$q$,'23505');
insert into results select 'position original totals and review flags preserved',(select count(*) from public.fiscal_erp_position_imports)=1 and (select count(*) from public.fiscal_erp_position_rows)=4 and exists(select 1 from public.fiscal_erp_position_imports where declared_value=50017.99 and (stats->>'row_value')::numeric=50018 and (stats->>'large')::int=1 and (stats->>'review')::int=3 and (stats->>'without_large')::numeric=18);
-- A separate synthetic received invoice includes tpNF, while previous legacy
-- imports without operation_type are intentionally not eligible.
insert into results select 'position evidence XML fixture',(public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<position-xml/>',jsonb_set(jsonb_set(jsonb_set(data || '{"access_key":"43261211222333000181550010000000031123456780","number":"3","direction":"received","recipient_kind":"CNPJ","operation_type":"1","ibs":"0.02","cbs":"0.18"}'::jsonb,'{items,0,rtc_base}','"20.30"'),'{items,0,rtc_ibs}','"0.02"'),'{items,0,rtc_cbs}','"0.18"')))->>'outcome'='imported' from payload;
reset role;
insert into results select 'one position audit',(select count(*) from public.audit_logs where entity='fiscal_erp_position_imports')=1;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'position boundary opening match',(s->>'boundary')='opening' and (s->>'match')::int=1 and (s->>'position_only')::int=3 and (s->>'eligible')::int=1 and (s->>'reference_value')::numeric=20
 from (select public.agne_position_movement_review('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),(select id from public.fiscal_erp_movement_imports)) s) q;
insert into results select 'position invoice evidence excludes legacy and issued',(s->>'lines')::int=1 and (s->>'gross_value')::numeric=20.30 and (s->>'gross_weighted_price')::numeric=10.15 and (s->'rtc_test'->>'ibs')::numeric=0.02 and (s->'rtc_test'->>'cbs')::numeric=0.18 and (s->'rtc_test'->>'items')::int=1 and s->'rtc_2027'->>'ibs' is null
 from (select public.agne_position_invoice_evidence('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001','11222333000181','SKU-F','5102','2026-01-01','2026-12-31') s) q;
insert into results select 'position invoice evidence wrong external SKU empty',(s->>'lines')::int=0 and s->>'gross_weighted_price' is null
 from (select public.agne_position_invoice_evidence('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001','11222333000181','OTHER','5102','2026-01-01','2026-12-31') s) q;
insert into results select 'RTC summary excludes issued and legacy; separate declared totals',(s->>'count')::int=1 and (s->'rows'->0->>'documents')::int=1 and (s->'rows'->0->>'ibs')::numeric=0.02 and (s->'rows'->0->>'cbs')::numeric=0.18 and s->'rows'->0->>'issuer_crt'='1' and (s->'rows'->0->>'ibs_documents')::int=1
 from (select public.fiscal_supplier_rtc_summary('32000000-0000-4000-8000-000000000001','2026-12-01',null,0) s) q;
insert into results select 'RTC summary exact supplier filter returns empty',(s->>'count')::int=0 and s->'rows'='[]'::jsonb
 from (select public.fiscal_supplier_rtc_summary('32000000-0000-4000-8000-000000000001','2026-12-01','12345678000195',0) s) q;
select pg_temp.expect_state('RTC summary invalid first day',$q$select public.fiscal_supplier_rtc_summary('32000000-0000-4000-8000-000000000001','2026-12-02',null,0)$q$,'22023');
select pg_temp.expect_state('position browser cannot import',$q$select public.import_agne_position_report(null,null,null,null,null,null,null,null,null)$q$,'42501');
select pg_temp.expect_state('position browser cannot overwrite',$q$update public.fiscal_erp_position_rows set quantity=0$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'position tenant isolation',(select count(*) from public.fiscal_erp_position_rows)=0 and (select count(*) from public.fiscal_erp_position_imports)=0;
select pg_temp.expect_state('RTC foreign supplier summary denied',$q$select public.fiscal_supplier_rtc_summary('32000000-0000-4000-8000-000000000001','2026-12-01',null,0)$q$,'42501');
select pg_temp.expect_state('position foreign comparison denied',$q$select public.agne_position_movement_review('32000000-0000-4000-8000-000000000001',null,null)$q$,'42501');
select pg_temp.expect_state('position foreign XML evidence denied',$q$select public.agne_position_invoice_evidence('32000000-0000-4000-8000-000000000001',null,'001','11222333000181','SKU-F','5102','2026-01-01','2026-12-31')$q$,'42501');

-- Reviewed supplier mappings. The source line and identity are database-derived,
-- not injected by the client. Two suppliers use the same internal SKU.
reset role;
set local role service_role;
insert into results select 'second supplier fixture',(public.import_fiscal_nfe('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','<second-supplier/>',jsonb_set(jsonb_set(data || '{"access_key":"43261298765432000198550010000000041123456780","number":"4","direction":"received","recipient_kind":"CNPJ","operation_type":"1","issuer_cnpj":"98765432000198","issuer_name":"Another synthetic supplier","issuer_crt":"3","invoice_total":"18.00","product_total":"18.00"}'::jsonb,'{items,0,unit_price}','"9.00"'),'{items,0,product_total}','"18.00"')))->>'outcome'='imported' from payload;
insert into results select 'reviewed supplier link created',(public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001',(select id from public.fiscal_documents where number='3'),1,'2026-01-01','2026-12-31','Synthetic reviewed identity'))->>'outcome'='created';
insert into results select 'reviewed supplier link exact retry',(public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001',(select id from public.fiscal_documents where number='3'),1,'2026-01-01','2026-12-31','Synthetic reviewed identity'))->>'outcome'='duplicate';
select pg_temp.expect_state('supplier SKU conflict rejected',$q$select public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'002',(select id from public.fiscal_documents where number='3'),1,'2026-12-01','2026-12-31','Different item identity')$q$,'23505');
select pg_temp.expect_state('supplier duplicate overlapping variant rejected',$q$select public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001',(select id from public.fiscal_documents where number='3'),1,'2026-12-01','2026-12-31','Different validity')$q$,'23505');
select pg_temp.expect_state('supplier legacy evidence rejected',$q$select public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001',(select id from public.fiscal_documents where company_id='32000000-0000-4000-8000-000000000001' and access_key=(select data->>'access_key' from payload)),1,'2026-01-01','2026-12-31','Legacy evidence')$q$,'22023');
select pg_temp.expect_state('supplier issued evidence rejected',$q$select public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001',(select id from public.fiscal_documents where company_id='32000000-0000-4000-8000-000000000001' and access_key=(select data->>'access_key' from issued_payload)),1,'2026-01-01','2026-12-31','Wrong document direction')$q$,'22023');
select pg_temp.expect_state('supplier evidence outside dates rejected',$q$select public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001',(select id from public.fiscal_documents where number='3'),1,'2026-01-01','2026-11-30','Outside scope')$q$,'22023');
select pg_temp.expect_state('supplier reviewer other tenant rejected',$q$select public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000003',null,'001',null,1,'2026-01-01','2026-12-31','Other company')$q$,'42501');
select pg_temp.expect_state('supplier branch reviewer denied',$q$select public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000004',null,'001',null,1,'2026-01-01','2026-12-31','Branch review')$q$,'42501');
insert into results select 'second supplier link created',(public.review_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001',(select id from public.fiscal_documents where number='4'),1,'2026-12-01','2026-12-31','Second supplier review'))->>'outcome'='created';
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'supplier candidates exact NCM and source data',jsonb_array_length(s)=1 and s->0->>'ncm'='25232910' and s->0->>'supplier_code'='SKU-F'
 from (select public.supplier_product_link_candidates('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001','11222333000181','SKU-F','5102','2026-01-01','2026-12-31') s) q;
insert into results select 'supplier history gross order, missing credit, separate IBS/CBS, partial window',s->>'phase'='test' and jsonb_array_length(s->'rows')=2 and (s->'rows'->0->>'gross_unit')::numeric=9.00 and s->'rows'->0->>'ibs' is null and (s->'rows'->0->>'all_links_cover_period')::boolean=false and (s->'rows'->1->>'gross_unit')::numeric=10.15 and (s->'rows'->1->>'ibs')::numeric=0.02 and (s->'rows'->1->>'cbs')::numeric=0.18 and (s->'rows'->1->>'items')::int=1
 from (select public.supplier_product_history('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001','2026-01-01','2026-12-31') s) q;
select pg_temp.expect_state('supplier history must not cross phase',$q$select public.supplier_product_history('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001','2027-02-28','2027-03-01')$q$,'22023');
select pg_temp.expect_state('supplier browser cannot mutate',$q$update public.fiscal_supplier_product_links set review_note='changed'$q$,'42501');
select pg_temp.expect_state('supplier browser cannot use service RPC',$q$select public.review_supplier_product_link(null,null,null,null,null,null,null,null,null)$q$,'42501');
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into results select 'supplier link tenant isolation',(select count(*) from public.fiscal_supplier_product_links)=0;
select pg_temp.expect_state('supplier history foreign denied',$q$select public.supplier_product_history('32000000-0000-4000-8000-000000000001',null,'001','2026-01-01','2026-12-31')$q$,'42501');
reset role;
set local role service_role;
insert into results select 'supplier revocation',(public.revoke_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_supplier_product_links where issuer_cnpj='98765432000198'),'Synthetic correction'))->>'outcome'='revoked';
insert into results select 'supplier revocation retry',(public.revoke_supplier_product_link('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',(select id from public.fiscal_supplier_product_links where issuer_cnpj='98765432000198'),'Synthetic correction'))->>'outcome'='duplicate';
reset role;
insert into results select 'supplier audit immutable history',(select count(*) from public.fiscal_supplier_product_links)=2 and (select count(*) from public.audit_logs where entity='fiscal_supplier_product_links')=3;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"31000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'supplier revoked excluded without deleting evidence',jsonb_array_length(s->'rows')=1 and (s->'rows'->0->>'gross_unit')::numeric=10.15
 from (select public.supplier_product_history('32000000-0000-4000-8000-000000000001',(select id from public.fiscal_erp_position_imports),'001','2026-01-01','2026-12-31') s) q;
reset role;
set local role anon;
select pg_temp.expect_state('supplier anonymous table denied',$q$select * from public.fiscal_supplier_product_links$q$,'42501');
select pg_temp.expect_state('RTC anonymous summary denied',$q$select public.fiscal_supplier_rtc_summary(null,null,null,null)$q$,'42501');
select pg_temp.expect_state('position anonymous denied',$q$select * from public.fiscal_erp_position_rows$q$,'42501');
reset role;

do $$
declare r record;
begin
  for r in select * from results order by test loop
    if not r.ok then raise exception 'FAIL %',r.test; end if;
    raise notice 'PASS P1 fiscal: %',r.test;
  end loop;
end;
$$;
rollback;
