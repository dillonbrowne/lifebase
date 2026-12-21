import { sql } from 'drizzle-orm'

export const boundaries = sql`
alter table group_users add column provider text;
create table oidc_teams(tenant uuid not null default lb_tenant(),provider text not null references identity_sources on delete cascade,
  claim text not null,team uuid not null references directory on delete cascade,primary key(tenant,provider,claim));
alter table oidc_teams enable row level security;
create policy tenant on oidc_teams using(tenant=lb_tenant());
create function lb_unmap_group() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  delete from group_users where tenant=old.tenant and team=old.team and provider=old.provider;
  return old;
end $$;
create trigger remove_oidc_team after delete on oidc_teams for each row execute function lb_unmap_group();
create policy object_boundary on object_types as restrictive for select using(
  current_setting('lb.policy',true)='*' or (nullif(current_setting('lb.policy',true),'')::jsonb ? slug)
);
create policy no_object_removal on object_types as restrictive for delete using(current_setting('lb.policy',true)='*');
alter table attachments add column uploader uuid default nullif(current_setting('lb.credential',true),'')::uuid;
create function lb_reference_file(rid uuid,fid uuid) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  insert into file_refs(record,file)
  select r.id,a.id from records r join attachments a on a.tenant=r.tenant
  where r.tenant=lb_tenant() and r.id=rid and a.id=fid
    and (r.owner_id=lb_user() or lb_level(r.id)>=3)
    and lb_destination(r.space) and lb_permit(r.kind,'files.upload')
    and a.owner_id=lb_user() and a.uploader is not distinct from nullif(current_setting('lb.credential',true),'')::uuid
    and position(fid::text in r.value::text)>0
  on conflict do nothing;
end $$;
create policy scoped_record_file on file_refs as restrictive for insert with check(
  current_setting('lb.policy',true)='*' or exists(select from records r where r.id=file_refs.record and lb_permit(r.kind,'files.upload'))
);
create or replace function lb_object_version() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  if tg_op='UPDATE' and old.value is distinct from new.value then new.version=old.version+1; end if;
  new.field_ids=coalesce((select jsonb_object_agg(f->>'key',coalesce(old.field_ids->>(f->>'key'),gen_random_uuid()::text))
    from jsonb_array_elements(new.value->'fields') f),'{}');
  return new;
end $$;
create function lb_log_definition() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  insert into schema_versions(tenant,object_id,version,value) values(new.tenant,new.uid,new.version,new.value)
    on conflict do nothing;
  return new;
end $$;
create trigger definition_history after insert or update of value on object_types for each row execute function lb_log_definition();
`

export const workflows = sql`
create table change_sets(tenant uuid not null default lb_tenant() references tenants on delete cascade,
 id uuid primary key default gen_random_uuid(),actor text not null default lb_user(),credential uuid,client text,
 blueprint jsonb not null,baseline jsonb not null,state text not null default 'pending',reviewer text,
 created timestamptz not null default now(),reviewed timestamptz);
create table agents(tenant uuid not null default lb_tenant(),id uuid primary key default gen_random_uuid(),owner_id text not null default lb_user(),
 config jsonb not null,restrictions jsonb not null,due timestamptz,
 foreign key(tenant,owner_id) references members on delete cascade);
create table agent_runs(tenant uuid not null default lb_tenant(),id uuid primary key default gen_random_uuid(),agent uuid references agents on delete cascade,
 actor text not null default lb_user(),created timestamptz not null default now(),outcome text not null,result jsonb);
alter table change_sets enable row level security;
alter table agents enable row level security;
alter table agent_runs enable row level security;
create policy tenant on change_sets using(tenant=lb_tenant());
create policy own on agents using(tenant=lb_tenant() and owner_id=lb_user());
create policy own on agent_runs using(tenant=lb_tenant() and actor=lb_user());
create policy scoped_files on attachments as restrictive for select using (
  current_setting('lb.policy',true)='*' or exists(
    select from file_refs f join records r on r.id=f.record where f.file=attachments.id and lb_permit(r.kind,'files.read')
    and not (r.kind=any(string_to_array(current_setting('lb.partial',true),',')))
  )
);
create policy scoped_history on revisions as restrictive for select using (
  current_setting('lb.policy',true)='*' or
  (lb_permit(snapshot->>'kind','records.history.read') and lb_permit(snapshot->>'kind','records.read') and
    exists(select from records r where r.id=revisions.id and lb_permit(r.kind,'records.history.read')))
);
create index on discussions(tenant,assigned,record);
create index on agents(due) where due is not null;
create index on change_sets(tenant,created desc);
`

export const programmable = sql`
alter table object_types add column uid uuid not null default gen_random_uuid() unique,
  add column field_ids jsonb not null default '{}', add column version int not null default 1;
create table schema_versions(tenant uuid not null default lb_tenant(),object_id uuid not null,version int not null,
  value jsonb not null,actor text not null default lb_user(),created timestamptz not null default now(),primary key(tenant,object_id,version));
create function lb_object_version() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  if tg_op='UPDATE' and old.value is distinct from new.value then new.version=old.version+1; end if;
  new.field_ids=coalesce((select jsonb_object_agg(f->>'key',coalesce(old.field_ids->>(f->>'key'),gen_random_uuid()::text))
    from jsonb_array_elements(new.value->'fields') f),'{}');
  insert into schema_versions(tenant,object_id,version,value) values(new.tenant,new.uid,new.version,new.value)
    on conflict do nothing;
  return new;
end $$;
create trigger object_versions before insert or update of value on object_types for each row execute function lb_object_version();
update object_types set value=value;
alter table api_keys add column id uuid not null default gen_random_uuid() unique,add column restrictions jsonb,
  add column suspended boolean not null default false,add column used timestamptz;
alter table app_access add column restrictions jsonb,add column suspended boolean not null default false;
alter table records add column credential uuid;
create table permission_profiles(tenant uuid not null default lb_tenant() references tenants on delete cascade,
  id uuid not null default gen_random_uuid(),name text not null,version int not null,updated timestamptz not null default now(),
  primary key(tenant,id),unique(tenant,name));
create table profile_versions(tenant uuid not null default lb_tenant(),profile uuid not null,version int not null,
  name text not null,policy jsonb not null,created timestamptz not null default now(),actor text not null default lb_user(),
  primary key(tenant,profile,version), foreign key(tenant,profile) references permission_profiles on delete cascade);
create table principal_profiles(tenant uuid not null default lb_tenant(),target text not null check(target in ('user','group')),
  subject text not null,profile uuid not null,expires timestamptz,primary key(tenant,target,subject),
  foreign key(tenant,profile) references permission_profiles);
create table profile_members(tenant uuid not null default lb_tenant(),principal text not null,primary key(tenant,principal),
  foreign key(tenant,principal) references members on delete cascade);
create function lb_managed_member() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_table_name='group_users' then
    if exists(select from principal_profiles where tenant=new.tenant and target='group' and subject=new.team::text) then
      insert into profile_members values(new.tenant,new.principal) on conflict do nothing;
    end if;
  elsif new.target='user' then
    insert into profile_members values(new.tenant,new.subject) on conflict do nothing;
  else
    insert into profile_members select tenant,principal from group_users where tenant=new.tenant and team::text=new.subject on conflict do nothing;
  end if;
  return new;
end $$;
create trigger group_policy after insert on group_users for each row execute function lb_managed_member();
create trigger enforce_profile after insert or update on principal_profiles for each row execute function lb_managed_member();
create table oauth_client_policies(tenant uuid not null default lb_tenant(),client text not null,policy jsonb,blocked boolean not null default false,
  primary key(tenant,client));
create table audit_events(tenant uuid not null default lb_tenant(),id uuid primary key default gen_random_uuid(),
  actor text not null default lb_user(),credential uuid,operation text not null,resource text,decision text not null,request text,
  created timestamptz not null default clock_timestamp());
create index audit_recent on audit_events(tenant,created desc);
create table service_accounts(tenant uuid not null default lb_tenant(),principal text not null,
  primary key(tenant,principal),foreign key(tenant,principal) references members on delete cascade);
create table credential_usage(credential uuid primary key,minute bigint not null,requests int not null);
create function lb_remove_assignment() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_table_name='members' then
    delete from principal_profiles where tenant=old.tenant and target='user' and subject=old.principal;
  else
    delete from principal_profiles where tenant=old.tenant and target='group' and subject=old.id::text;
  end if;
  return old;
end $$;
create trigger assignment_cleanup after delete on members for each row execute function lb_remove_assignment();
create trigger assignment_cleanup after delete on directory for each row execute function lb_remove_assignment();
do $$ declare t text; begin
foreach t in array array['permission_profiles','profile_versions','principal_profiles','profile_members','schema_versions','audit_events','oauth_client_policies','service_accounts'] loop
  execute format('alter table %I enable row level security',t);
  execute format('create policy tenant_access on %I using(tenant=lb_tenant()) with check(tenant=lb_tenant())',t);
end loop;
end $$;
create function lb_assigned(rid uuid) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select exists(select from discussions where tenant=lb_tenant() and record=rid and assigned=lb_user())
$$;
create function lb_permit(k text,op text) returns boolean language sql stable as $$
  select case when current_setting('lb.policy',true)='*' then true
    when current_setting('lb.policy',true) is null then current_user<>'lifebase_runtime'
    else coalesce(nullif(current_setting('lb.policy',true),'')::jsonb->k ? op,false) end
$$;
create function lb_destination(s uuid) returns boolean language sql stable as $$
  select case when current_setting('lb.spaces',true)='*' then true
    when current_setting('lb.spaces',true) is null then current_user<>'lifebase_runtime'
    else coalesce(s::text=any(string_to_array(current_setting('lb.spaces',true),',')),false) end
$$;
create policy allowed_reads on records as restrictive for select using(
  lb_permit(kind,'records.read') and lb_destination(space)
  and (current_setting('lb.owned',true)<>'yes' or owner_id=lb_user())
  and (current_setting('lb.shared',true)<>'yes' or owner_id<>lb_user())
  and (current_setting('lb.created',true)<>'yes' or credential::text=current_setting('lb.credential',true))
  and (current_setting('lb.assigned',true)<>'yes' or lb_assigned(id))
);
create policy allowed_inserts on records as restrictive for insert with check(
  lb_permit(kind,'records.create') and lb_destination(space)
  and (nullif(current_setting('lb.space',true),'') is null or space::text=current_setting('lb.space',true)));
create policy allowed_updates on records as restrictive for update using(
  lb_destination(space) and (lb_permit(kind,'records.update') or lb_permit(kind,'records.archive') or lb_permit(kind,'records.restore'))
) with check(lb_destination(space) and lb_permit(kind,'records.read'));
create policy allowed_removes on records as restrictive for delete using(current_setting('lb.policy',true)='*');
create function lb_own_insert(rid uuid) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select exists(select 1 from records where tenant=lb_tenant() and id=rid and owner_id=lb_user() and lb_permit(kind,'records.create') and lb_destination(space))
$$;
create policy record_initial_history on revisions for insert with check(lb_own_insert(id));
`
