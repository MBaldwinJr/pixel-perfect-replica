-- P0: apply only after 0003 and 0005, first in a disposable database.
-- No existing memberships are rewritten. Mixed/branch-scoped memberships need explicit review.

-- Do not rely on Supabase default grants or UI restrictions.
revoke all on public.user_roles, public.profiles, public.audit_logs, public.companies,
  public.branches, public.integration_configs
  from public, anon, authenticated;
grant select on public.user_roles, public.profiles, public.audit_logs, public.companies to authenticated;
grant select, insert, update, delete on public.branches, public.integration_configs to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant update (legal_name, trade_name, cnpj, tax_regime, state_registration,
  municipal_registration, state, city, data_confirmed_at) on public.companies to authenticated;

-- Tenant profile visibility: inactive colleagues are visible only to an active
-- administrator of the same active company. Other members see active colleagues.
create or replace function public.shares_company_with(_other uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select exists (
    select 1 from public.user_roles mine
    join public.user_roles theirs on theirs.company_id = mine.company_id
    join public.profiles me on me.id = mine.user_id
    join public.profiles colleague on colleague.id = theirs.user_id
    join public.companies c on c.id = mine.company_id
    where mine.user_id = auth.uid() and theirs.user_id = _other
      and me.active and mine.active and c.active
      and (mine.role = 'admin' or (theirs.active and colleague.active))
  );
$$;

drop policy if exists "read own or colleague profile by active member" on public.profiles;
create policy "read own or authorized colleague profile" on public.profiles
  for select to authenticated using (id = auth.uid() or public.shares_company_with(id));

-- Check after taking the company-wide lock, not before. All app-level role
-- mutations use this lock, including provisioning, replacement and suspension.
create or replace function public.lock_company_admin(_company_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog as $$
begin
  if _company_id is null then
    raise exception 'Empresa inválida.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(_company_id::text, 0));
  if not public.has_company_role(_company_id, array['admin']::public.app_role[]) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
end;
$$;

-- Versioned readiness check: a branch preview pointed at an older database
-- must fail before creating an Auth account.
create or replace function public.can_provision_company_member(_company_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select public.has_company_role(_company_id, array['admin']::public.app_role[]);
$$;

create or replace function public.replace_company_member_roles(
  _company_id uuid, _user_id uuid, _expected_roles public.app_role[], _roles public.app_role[]
) returns integer language plpgsql security definer set search_path = pg_catalog as $$
declare
  existing_roles public.app_role[];
  membership_active boolean;
  uniform_active boolean;
  branch_scoped boolean;
begin
  perform public.lock_company_admin(_company_id);
  if _user_id is null or _roles is null or cardinality(_roles) not between 1 and 7
     or array_position(_roles, null) is not null
     or cardinality(_roles) <> (select count(distinct r) from unnest(_roles) r)
     or _expected_roles is null or cardinality(_expected_roles) not between 1 and 7
     or array_position(_expected_roles, null) is not null
     or cardinality(_expected_roles) <> (select count(distinct r) from unnest(_expected_roles) r) then
    raise exception 'Perfis inválidos.' using errcode = '22023';
  end if;

  select array_agg(distinct role order by role), bool_and(active),
         bool_and(active) = bool_or(active), bool_or(branch_id is not null)
    into existing_roles, membership_active, uniform_active, branch_scoped
    from public.user_roles where company_id = _company_id and user_id = _user_id;

  if existing_roles is null then
    raise exception 'Usuário não pertence a esta empresa.' using errcode = '42501';
  end if;
  if branch_scoped or not uniform_active then
    raise exception 'Vínculos por filial ou estados mistos exigem revisão administrativa.' using errcode = '23514';
  end if;
  if existing_roles is distinct from (select array_agg(distinct r order by r) from unnest(_expected_roles) r) then
    raise exception 'Perfis alterados por outra operação. Atualize a lista.' using errcode = '40001';
  end if;

  -- New roles inherit the persisted membership state, never the default true.
  insert into public.user_roles(company_id, user_id, role, active)
    select _company_id, _user_id, r, membership_active from unnest(_roles) r
    where not (r = any(existing_roles));
  delete from public.user_roles
    where company_id = _company_id and user_id = _user_id and not (role = any(_roles));
  return cardinality(_roles);
end;
$$;

create or replace function public.set_company_member_active(
  _company_id uuid, _user_id uuid, _active boolean
) returns integer language plpgsql security definer set search_path = pg_catalog as $$
declare affected integer;
begin
  perform public.lock_company_admin(_company_id);
  if _user_id is null or _active is null then
    raise exception 'Vínculo inválido.' using errcode = '22023';
  end if;
  if _user_id = auth.uid() then
    raise exception 'Não é possível alterar o próprio estado.' using errcode = '42501';
  end if;
  if _active and not exists (select 1 from public.profiles where id = _user_id and active) then
    raise exception 'Conta suspensa ou sem perfil global. Solicite revisão do administrador do sistema.' using errcode = '23514';
  end if;
  update public.user_roles set active = _active
    where company_id = _company_id and user_id = _user_id;
  get diagnostics affected = row_count;
  if affected = 0 then
    raise exception 'Usuário não pertence a esta empresa.' using errcode = '42501';
  end if;
  return affected;
end;
$$;

-- Prevent moving an admin role to another user (trusted scripts/imports too).
create or replace function public.protect_last_admin()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare must_check boolean := false;
begin
  if tg_op = 'DELETE' then
    must_check := old.role = 'admin' and old.active;
  else
    must_check := old.role = 'admin' and old.active and
      (new.role is distinct from 'admin'::public.app_role or new.company_id is distinct from old.company_id
       or new.user_id is distinct from old.user_id or new.active is distinct from true);
  end if;
  if must_check then
    perform pg_advisory_xact_lock(hashtextextended(old.company_id::text, 0));
    if not exists (
      select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
      where ur.company_id = old.company_id and ur.role = 'admin' and ur.active and p.active and ur.id <> old.id
    ) then
      raise exception 'A empresa precisa manter ao menos um administrador ativo.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- Supabase Auth creates auth.users and executes this trigger in one database
-- transaction. Only trusted Admin API app_metadata can request provisioning;
-- raw_user_meta_data (public signup/editable by users) never confers roles.
-- Recheck the actual administrator after the lock, using database state.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
  request_data jsonb := new.raw_app_meta_data -> 'peixoto_provisioning';
  target_company uuid;
  actor uuid;
  requested_roles public.app_role[];
begin
  insert into public.profiles(id, full_name, email)
    values (new.id, nullif(left(coalesce(new.raw_user_meta_data->>'full_name',''),150),''), coalesce(new.email,''))
    on conflict (id) do nothing;

  if request_data is null then return new; end if;
  if jsonb_typeof(request_data) is distinct from 'object'
     or jsonb_typeof(request_data->'roles') is distinct from 'array' then
    raise exception 'Provisionamento inválido.' using errcode = '22023';
  end if;
  target_company := (request_data->>'company_id')::uuid;
  actor := (request_data->>'actor_id')::uuid;
  select array_agg(value::public.app_role) into requested_roles
    from jsonb_array_elements_text(request_data->'roles');
  if target_company is null or actor is null or requested_roles is null
     or cardinality(requested_roles) not between 1 and 7
     or array_position(requested_roles, null) is not null
     or cardinality(requested_roles) <> (select count(distinct r) from unnest(requested_roles) r) then
    raise exception 'Provisionamento inválido.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target_company::text, 0));
  if not exists (
    select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
    join public.companies c on c.id = ur.company_id
    where ur.company_id = target_company and ur.user_id = actor and ur.role = 'admin'
      and ur.active and p.active and c.active
  ) then
    raise exception 'Administrador não autorizado a provisionar usuário.' using errcode = '42501';
  end if;
  insert into public.user_roles(company_id, user_id, role)
    select target_company, new.id, r from unnest(requested_roles) r;
  -- Auth's service identity may have no auth.uid(); record the initiating admin
  -- explicitly, without recording passwords or arbitrary metadata.
  insert into public.audit_logs(company_id, user_id, action, entity, entity_id, details)
    values (target_company, actor, 'provision_user', 'profiles', new.id,
      jsonb_build_object('roles', requested_roles));
  return new;
end;
$$;

-- Confirm only an unchanged registration. A combined edit + confirmation
-- must invalidate the old confirmation; the actor/time are server-derived.
create or replace function public.guard_company_confirmation()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if (new.legal_name, new.trade_name, new.cnpj, new.tax_regime,
      new.state_registration, new.municipal_registration, new.state, new.city)
     is distinct from
     (old.legal_name, old.trade_name, old.cnpj, old.tax_regime,
      old.state_registration, old.municipal_registration, old.state, old.city) then
    new.data_confirmed_at := null;
    new.data_confirmed_by := null;
  elsif new.data_confirmed_at is distinct from old.data_confirmed_at then
    if new.data_confirmed_at is null then
      new.data_confirmed_by := null;
    else
      if auth.uid() is null then
        raise exception 'Confirmação exige usuário autenticado.' using errcode = '42501';
      end if;
      new.data_confirmed_at := now();
      new.data_confirmed_by := auth.uid();
    end if;
  else
    new.data_confirmed_by := old.data_confirmed_by;
  end if;
  return new;
end;
$$;

revoke all on function public.lock_company_admin(uuid) from public, anon, authenticated;
revoke all on function public.replace_company_member_roles(uuid, uuid, public.app_role[], public.app_role[]) from public, anon, authenticated;
revoke all on function public.set_company_member_active(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.replace_company_member_roles(uuid, uuid, public.app_role[], public.app_role[]) to authenticated;
grant execute on function public.set_company_member_active(uuid, uuid, boolean) to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.protect_last_admin() from public, anon, authenticated;
revoke all on function public.guard_company_confirmation() from public, anon, authenticated;

revoke all on function public.can_provision_company_member(uuid) from public, anon, authenticated;
grant execute on function public.can_provision_company_member(uuid) to authenticated;
