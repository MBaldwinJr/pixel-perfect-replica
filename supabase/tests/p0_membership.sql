-- Runs after all migrations in a disposable database. Rolls back fixtures.
begin;
create temp table results(test text, ok boolean not null);
grant all on results to authenticated, anon;

-- Expect exact SQLSTATE; any unrelated exception fails the test.
create function pg_temp.expect_state(label text, statement text, expected text)
returns void language plpgsql as $$
begin
  begin
    execute statement;
    insert into results values (label, false);
  exception when others then
    insert into results values (label, sqlstate = expected);
    if sqlstate <> expected then raise notice 'Unexpected SQLSTATE % for %: %', sqlstate, label, sqlerrm; end if;
  end;
end;
$$;

insert into auth.users(id,email,raw_user_meta_data) values
 ('10000000-0000-4000-8000-000000000001','p0-admin@test.local','{}'),
 ('10000000-0000-4000-8000-000000000002','p0-member@test.local','{}'),
 ('10000000-0000-4000-8000-000000000003','p0-other@test.local','{}'),
 ('10000000-0000-4000-8000-000000000004','p0-second-admin@test.local','{}'),
 ('10000000-0000-4000-8000-000000000005','p0-forged@test.local',
  '{"peixoto_provisioning":{"company_id":"a0000000-0000-4000-8000-000000000001","actor_id":"10000000-0000-4000-8000-000000000001","roles":["admin"]}}');
insert into public.companies(id,legal_name,cnpj,tax_regime,state) values
 ('b0000000-0000-4000-8000-000000000001','P0 other tenant','22222222222222','lucro_real','RS');
insert into public.user_roles(company_id,user_id,role,active) values
 ('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','admin',true),
 ('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','compras',false),
 ('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','admin',true),
 ('b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','admin',true),
 ('b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','comercial',true);
insert into results select 'signup metadata cannot grant role', not exists(select 1 from public.user_roles where user_id='10000000-0000-4000-8000-000000000005');

-- Reproduce GoTrue Admin API order: insert first, metadata update later.
insert into auth.users(id,email) values
 ('10000000-0000-4000-8000-000000000006','p0-created@test.local');
update auth.users set raw_app_meta_data =
 '{"peixoto_provisioning":{"company_id":"a0000000-0000-4000-8000-000000000001","actor_id":"10000000-0000-4000-8000-000000000001","roles":["fiscal","compras"]}}'
 where id='10000000-0000-4000-8000-000000000006';
insert into results select 'no roles before deferred constraint fires', not exists(select 1 from public.user_roles where user_id='10000000-0000-4000-8000-000000000006');
set constraints auth.trg_auth_user_provision_at_commit immediate;
insert into results select 'trusted provisioning creates profile and all roles', exists(select 1 from public.profiles where id='10000000-0000-4000-8000-000000000006')
  and (select count(*) from public.user_roles where user_id='10000000-0000-4000-8000-000000000006' and active)=2;
insert into results select 'provisioning audit records initiating admin', exists(select 1 from public.audit_logs where action='provision_user' and user_id='10000000-0000-4000-8000-000000000001' and entity_id='10000000-0000-4000-8000-000000000006');

select pg_temp.expect_state('provisioning rejects wrong-tenant actor', $q$
 do $test$
 begin
   set constraints auth.trg_auth_user_provision_at_commit deferred;
   insert into auth.users(id,email) values
     ('10000000-0000-4000-8000-000000000007','p0-denied@test.local');
   update auth.users set raw_app_meta_data =
     '{"peixoto_provisioning":{"company_id":"a0000000-0000-4000-8000-000000000001","actor_id":"10000000-0000-4000-8000-000000000003","roles":["admin"]}}'
     where id='10000000-0000-4000-8000-000000000007';
   set constraints auth.trg_auth_user_provision_at_commit immediate;
 end $test$
$q$, '42501');
insert into results select 'failed provisioning leaves no auth user/profile/role',
 not exists(select 1 from auth.users where id='10000000-0000-4000-8000-000000000007')
 and not exists(select 1 from public.profiles where id='10000000-0000-4000-8000-000000000007')
 and not exists(select 1 from public.user_roles where user_id='10000000-0000-4000-8000-000000000007');

-- Auth metadata updates after account creation must not provision roles.
update auth.users set raw_app_meta_data =
 '{"peixoto_provisioning":{"company_id":"a0000000-0000-4000-8000-000000000001","actor_id":"10000000-0000-4000-8000-000000000001","roles":["admin"]}}'
 where id='10000000-0000-4000-8000-000000000005';
insert into results select 'metadata update on existing user grants no roles', not exists(select 1 from public.user_roles where user_id='10000000-0000-4000-8000-000000000005');
insert into results select 'signup metadata still cannot grant role after deferred trigger', not exists(select 1 from public.audit_logs where action='provision_user' and entity_id='10000000-0000-4000-8000-000000000005');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select pg_temp.expect_state('direct role insert forbidden even to admin', $q$
 insert into public.user_roles(company_id,user_id,role) values ('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','admin')
$q$, '42501');
select pg_temp.expect_state('direct role update forbidden even to admin', $q$
 update public.user_roles set active=true where user_id='10000000-0000-4000-8000-000000000002'
$q$, '42501');
select pg_temp.expect_state('direct role delete forbidden even to admin', $q$
 delete from public.user_roles where user_id='10000000-0000-4000-8000-000000000002'
$q$, '42501');
select pg_temp.expect_state('audit insert forbidden', $q$
 insert into public.audit_logs(action,entity) values ('fake','fake')
$q$, '42501');
select pg_temp.expect_state('profile active update forbidden', $q$
 update public.profiles set active=false where id='10000000-0000-4000-8000-000000000001'
$q$, '42501');
select pg_temp.expect_state('admin cannot replace another tenant roles', $q$
 select public.replace_company_member_roles('b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003',array['admin']::public.app_role[],array['fiscal']::public.app_role[])
$q$, '42501');
select pg_temp.expect_state('admin cannot assign roles to nonmember via replacement', $q$
 select public.replace_company_member_roles('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003',array['admin']::public.app_role[],array['fiscal']::public.app_role[])
$q$, '42501');
select pg_temp.expect_state('stale role list rejected', $q$
 select public.replace_company_member_roles('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',array['fiscal']::public.app_role[],array['financeiro']::public.app_role[])
$q$, '40001');
select pg_temp.expect_state('duplicate roles rejected', $q$
 select public.replace_company_member_roles('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',array['compras']::public.app_role[],array['fiscal','fiscal']::public.app_role[])
$q$, '22023');

select public.replace_company_member_roles('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',array['compras']::public.app_role[],array['fiscal','financeiro']::public.app_role[]);
insert into results select 'replacement preserves suspension on all new roles', (select count(*) from public.user_roles where user_id='10000000-0000-4000-8000-000000000002' and company_id='a0000000-0000-4000-8000-000000000001' and not active)=2;
insert into results select 'admin can inspect suspended colleague', exists(select 1 from public.profiles where id='10000000-0000-4000-8000-000000000002');

-- A non-admin active member may inspect only active colleagues.
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000006","role":"authenticated"}',true);
insert into results select 'ordinary member cannot inspect suspended colleague', not exists(select 1 from public.profiles where id='10000000-0000-4000-8000-000000000002');
insert into results select 'ordinary member can inspect active colleague', exists(select 1 from public.profiles where id='10000000-0000-4000-8000-000000000001');
select pg_temp.expect_state('nonadmin cannot call privileged replacement', $q$
 select public.replace_company_member_roles('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000006',array['fiscal','compras']::public.app_role[],array['admin']::public.app_role[])
$q$, '42501');

select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into results select 'suspended tenant hidden, other membership remains active',
 not exists(select 1 from public.companies where id='a0000000-0000-4000-8000-000000000001')
 and exists(select 1 from public.companies where id='b0000000-0000-4000-8000-000000000001');

select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select public.set_company_member_active('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',true);
insert into results select 'explicit reactivation restores intended roles', (select count(*) from public.user_roles where company_id='a0000000-0000-4000-8000-000000000001' and user_id='10000000-0000-4000-8000-000000000002' and active)=2;
select public.set_company_member_active('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004',false);
select pg_temp.expect_state('cannot remove last admin even after adding replacement role', $q$
 select public.replace_company_member_roles('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',array['admin']::public.app_role[],array['fiscal']::public.app_role[])
$q$, '23514');
insert into results select 'last admin rollback retained only original role', (select array_agg(role) from public.user_roles where company_id='a0000000-0000-4000-8000-000000000001' and user_id='10000000-0000-4000-8000-000000000001')=array['admin']::public.app_role[];
select pg_temp.expect_state('cannot self deactivate through RPC', $q$
 select public.set_company_member_active('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',false)
$q$, '42501');
update public.companies set data_confirmed_at='2000-01-01' where id='a0000000-0000-4000-8000-000000000001';
insert into results select 'confirmation uses authenticated actor and database time', exists(select 1 from public.companies where id='a0000000-0000-4000-8000-000000000001' and data_confirmed_at=now() and data_confirmed_by='10000000-0000-4000-8000-000000000001');
update public.companies set city='P0 city', data_confirmed_at='2001-01-01' where id='a0000000-0000-4000-8000-000000000001';
insert into results select 'combined edit and confirmation invalidates confirmation', exists(select 1 from public.companies where id='a0000000-0000-4000-8000-000000000001' and city='P0 city' and data_confirmed_at is null and data_confirmed_by is null);

reset role;
select pg_temp.expect_state('trusted script cannot move last admin to someone else', $q$
 update public.user_roles set user_id='10000000-0000-4000-8000-000000000005' where company_id='a0000000-0000-4000-8000-000000000001' and user_id='10000000-0000-4000-8000-000000000001'
$q$, '23514');
select pg_temp.expect_state('global suspension of last administrator rejected', $q$
 update public.profiles set active=false where id='10000000-0000-4000-8000-000000000001'
$q$, '23514');
update public.companies set active=false where id='a0000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into results select 'inactive company does not enable colleague visibility', not exists(select 1 from public.profiles where id='10000000-0000-4000-8000-000000000006');
reset role;

set local role anon;
select pg_temp.expect_state('anonymous cannot invoke role replacement', $q$
 select public.replace_company_member_roles('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',array['admin']::public.app_role[],array['fiscal']::public.app_role[])
$q$, '42501');
reset role;

do $report$
declare failures integer; report text;
begin
  select count(*) filter (where not ok), string_agg(case when ok then 'PASS ' else 'FAIL ' end || test, E'\n' order by test)
    into failures, report from results;
  raise notice E'P0 TEST REPORT\n%', report;
  if failures > 0 then raise exception 'P0 membership tests failed: %', failures; end if;
end $report$;
rollback;
