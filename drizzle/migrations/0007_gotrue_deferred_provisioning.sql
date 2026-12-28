-- P0 follow-up: support actual GoTrue Admin API creation order.
-- The existing INSERT trigger only creates the profile. A deferred INSERT
-- constraint trigger consumes trusted app metadata at commit (including when
-- written after INSERT). Updating an existing Auth user never grants roles.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  insert into public.profiles(id, full_name, email)
    values (new.id, nullif(left(coalesce(new.raw_user_meta_data->>'full_name',''),150),''), coalesce(new.email,''))
    on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.provision_auth_user_at_commit()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
  request_data jsonb;
  target_company uuid;
  actor uuid;
  requested_roles public.app_role[];
begin
  -- GoTrue writes caller-provided app_metadata after INSERT, in the same
  -- transaction. Read the final persisted version, not the original NEW tuple.
  select u.raw_app_meta_data -> 'peixoto_provisioning'
    into request_data
    from auth.users u where u.id = new.id;
  if not found then return new; end if;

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

create constraint trigger trg_auth_user_provision_at_commit
after insert on auth.users
deferrable initially deferred
for each row execute function public.provision_auth_user_at_commit();

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.provision_auth_user_at_commit() from public, anon, authenticated;

-- The application requires this versioned RPC before calling the Admin API.
-- A database with only 0006 must not receive creation requests.
create or replace function public.can_provision_company_member_v2(_company_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select public.has_company_role(_company_id, array['admin']::public.app_role[]);
$$;

revoke all on function public.can_provision_company_member_v2(uuid) from public, anon, authenticated;
grant execute on function public.can_provision_company_member_v2(uuid) to authenticated;
