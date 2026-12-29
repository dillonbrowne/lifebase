import { sql } from 'drizzle-orm'

export const retrieval = sql`
alter table chunks add column digest text,add column model text;
update chunks c set digest=encode(sha256(convert_to(c.excerpt,'UTF8')),'hex'),model=coalesce(r.model,'') from records r where r.id=c.id;
insert into vector_cache(tenant,model,digest,embedding)
  select tenant,model,digest,embedding from chunks on conflict do nothing;
alter table chunks alter column digest set not null,alter column model set not null,
  add foreign key(tenant,model,digest) references vector_cache,drop column embedding;
create index chunk_vector on chunks(tenant,model,digest);
create index semantic on vector_cache using hnsw (((case when vector_dims(embedding)=384 then embedding end)::vector(384)) vector_cosine_ops)
  where vector_dims(embedding)=384;
update records set indexed=0 where exists(select 1 from jsonb_each(value->'data') d where jsonb_typeof(d.value)='array');
-- Non-leakproof trigram operators cannot use GIN underneath an RLS barrier.
-- Use the indexes here, limit results to readable IDs, then recheck via RLS
-- in the outer query before ranking or returning any content.
create function lb_candidates(term text,pattern text) returns setof uuid rows 50
 language sql stable security definer set search_path=pg_catalog,public as $$
 select id from records where tenant=lb_tenant() and value->>'trashed'='false' and (
   (value->>'title') % term or (value->>'title') ilike pattern or
   ((value->>'body')||' '||(value->>'tags')||' '||(value->>'data')) ilike pattern or
   to_tsvector('simple',value->>'body') @@ websearch_to_tsquery('simple',term))
 and lb_visible(id,owner_id,kind,space)
$$;
`

export const accessIndexes = sql`
create index grants_expiry on grants(tenant,expires) where expires is not null;
create index record_space on records(tenant,space) where space is not null;
create index principals_active on members(principal,tenant);
create function lb_shared_ids() returns setof uuid language sql stable security definer set search_path=pg_catalog,public as $$
 with recursive active as materialized (
   select resource,children from grants where tenant=lb_tenant() and target in(select lb_targets()) and (expires is null or expires>now())
 ), roots as (
   select resource id,children from active
   union all select r.id,true from records r join active a on a.resource=r.space where r.tenant=lb_tenant() and r.inherit
 ), tree as (
   select id,children from roots
   union select r.id,true from tree t join records r on r.value->>'parent'=t.id::text where t.children and r.inherit and r.tenant=lb_tenant()
 ) select id from tree
$$;
drop policy visible_records on records;
create policy visible_records on records for select using(
  (current_setting('lb.job',true)='yes' or owner_id=lb_user() or id in(select lb_shared_ids()))
  and (nullif(current_setting('lb.space',true),'') is null or space::text=current_setting('lb.space',true))
  and (nullif(current_setting('lb.kinds',true),'') is null or kind=any(string_to_array(current_setting('lb.kinds',true),',')))
);
create policy job_updates on records for update using(current_setting('lb.job',true)='yes');
create table oidc_members(provider text not null,principal text primary key references principals);
alter table app_access add column binding uuid not null default gen_random_uuid();
create table revoked_tokens(digest text primary key,expires timestamptz not null);
insert into blob_registry(checksum,storage,data) select distinct checksum,storage,data from attachments where checksum is not null on conflict do nothing;
update attachments set data='' where storage='postgres';
create function lb_store_blob(key text,backend text,content text) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
 begin
  insert into blob_registry(checksum,storage,data) values(key,backend,content) on conflict do nothing;
  return found;
 end
$$;
create function lb_read_blob(fid uuid) returns text language sql stable security definer set search_path=pg_catalog,public as $$
 select b.data from attachments a join blob_registry b using(checksum,storage)
 where a.id=fid and a.tenant=lb_tenant() and (a.owner_id=lb_user() or lb_file(a.id))
$$;
`

// Existing installations occupy the first tenant. The local principal can be
// claimed exactly once by a verified administrator during account setup.
export const tenancy = sql`
create function lb_tenant() returns uuid language sql stable as $$
 select coalesce(nullif(current_setting('lb.tenant',true), '')::uuid,'00000000-0000-4000-8000-000000000001'::uuid)
$$;
create function lb_user() returns text language sql stable as $$
 select coalesce(nullif(current_setting('lb.principal',true),''),'local')
$$;
create table principals(id text primary key, name text not null, email text not null, active uuid, disabled boolean not null default false);
insert into principals(id,name,email) values ('local','Workspace owner','');
create table tenants(id uuid primary key default gen_random_uuid(),name text not null,created timestamptz default now());
insert into tenants(id,name) values(lb_tenant(),'Personal');
create table members(tenant uuid references tenants on delete cascade,principal text references principals, role text not null check(role in ('owner','admin','editor','viewer','guest')),primary key(tenant,principal));
insert into members values(lb_tenant(),'local','owner');
create table invitations(hash text primary key, tenant uuid references tenants on delete cascade,email text not null,role text not null,expires timestamptz not null, creator text not null);
create table identity_sources(id text primary key,name text not null,issuer text not null,client text not null,secret text not null,domains text[] not null default '{}',mapping jsonb not null default '{}');
create table directory(id uuid primary key default gen_random_uuid(),tenant uuid not null default lb_tenant() references tenants, kind text not null check(kind in ('group','space')),name text not null, unique(tenant,kind,name));
create table group_users(tenant uuid not null default lb_tenant(),team uuid references directory on delete cascade,principal text not null,primary key(team,principal),foreign key(tenant,principal) references members on delete cascade);
alter table records drop constraint records_kind_fkey;
alter table workspace drop constraint workspace_pkey;
alter table object_types drop constraint object_types_pkey;
alter table ai_settings drop constraint ai_settings_pkey;
alter table source_records drop constraint source_records_pkey;
alter table request_keys drop constraint request_keys_pkey;
do $$ declare t text; begin
 foreach t in array array['workspace','object_types','records','chunks','revisions','ai_settings','source_records','attachments','request_keys','workspace_changes','api_keys','outbox','recurrence'] loop
  execute format('alter table %I add column tenant uuid not null default lb_tenant() references tenants',t);
  execute format('create index on %I(tenant)',t);
 end loop;
end $$;
alter table workspace add primary key(tenant,id);
alter table object_types add primary key(tenant,slug);
alter table ai_settings add primary key(tenant,purpose);
alter table source_records add primary key(tenant,source);
alter table request_keys add primary key(tenant,key);
alter table records add foreign key(tenant,kind) references object_types(tenant,slug);
alter table records add column owner_id text not null default lb_user(),add column space uuid references directory on delete set null,add column inherit boolean not null default true;
create index record_owner on records(tenant,owner_id);
create index record_parent on records((value->>'parent'));
drop index journal_day;
create unique index journal_day on records(tenant,owner_id,(value->'data'->>'date')) where kind='journal' and value->>'trashed'='false';
alter table attachments add column owner_id text not null default lb_user();
alter table api_keys add column owner_id text not null default lb_user();
create table grants(id uuid primary key default gen_random_uuid(),tenant uuid not null default lb_tenant() references tenants,resource uuid not null,
 target text not null, level int not null check(level between 1 and 4), children boolean not null default false,
 expires timestamptz,creator text not null default lb_user(),unique(tenant,resource,target));
create index grants_target on grants(tenant,target);
create table placements(tenant uuid not null default lb_tenant(), record uuid references records on delete cascade,space uuid references directory on delete cascade,primary key(record,space));
create table personal(tenant uuid not null default lb_tenant(),principal text not null default lb_user(),prefs jsonb,views jsonb,primary key(tenant,principal),foreign key(tenant,principal) references members on delete cascade);
create table stars(tenant uuid not null default lb_tenant(),principal text not null default lb_user(),record uuid references records on delete cascade,primary key(tenant,principal,record),foreign key(tenant,principal) references members on delete cascade);
insert into stars(record) select id from records where value->>'favorite'='true';
update records set value=jsonb_set(value,'{favorite}','false') where value->>'favorite'='true';
create table file_refs(tenant uuid not null default lb_tenant(),record uuid references records on delete cascade, file uuid references attachments on delete cascade,primary key(record,file));
create index refs_file on file_refs(file);
insert into file_refs(record,file) select r.id,a.id from records r join attachments a on position(a.id::text in r.value::text)>0;
create table discussions(id uuid primary key default gen_random_uuid(),tenant uuid not null default lb_tenant(),record uuid not null references records on delete cascade,
author text not null default lb_user(),body text not null,assigned text,created timestamptz not null default now());
create table notices(id uuid primary key default gen_random_uuid(),tenant uuid not null default lb_tenant(),record uuid not null references records on delete cascade,
recipient text not null, message text not null, seen boolean default false, created timestamptz not null default now());
create table access_log(id bigserial primary key, tenant uuid not null default lb_tenant(), actor text not null default lb_user(),event text not null,resource uuid,created timestamptz default now());
create table share_links(id uuid primary key default gen_random_uuid(),tenant uuid not null default lb_tenant(),record uuid not null references records on delete cascade,hash text unique not null,expires timestamptz not null,creator text not null default lb_user());
create table app_access(principal text not null,client text not null,tenant uuid not null references tenants,space uuid, kinds text[] not null default '{}',scopes text[] not null,used timestamptz,created timestamptz default now(),primary key(principal,client));
create table blob_registry(checksum text not null,storage text not null,data text not null,created timestamptz default now(),primary key(checksum,storage));
insert into blob_registry(checksum,storage,data) select distinct checksum,storage,data from attachments where checksum is not null;
create table vector_cache(tenant uuid not null default lb_tenant(),model text not null,digest text not null,embedding vector not null,primary key(tenant,model,digest));
create function lb_cleanup() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
 begin delete from public.grants where resource=old.id and tenant=old.tenant;return old; end $$;
create trigger remove_grants after delete on records for each row execute function lb_cleanup();
create trigger remove_directory_grants after delete on directory for each row execute function lb_cleanup();
create function lb_targets() returns setof text language sql stable security definer set search_path=pg_catalog,public as $$
 select 'user:'||lb_user() union all select 'group:'||team::text from group_users where tenant=lb_tenant() and principal=lb_user()
 union all select 'everyone' where exists(select 1 from members where tenant=lb_tenant() and principal=lb_user() and role<>'guest')
$$;
create function lb_paths(rid uuid) returns table(source uuid,via text,level int) language sql stable security definer set search_path=pg_catalog,public as $$
 with recursive tree as (
 select id,space,inherit,(value->>'parent')::uuid parent from records where id=rid and tenant=lb_tenant()
 union select r.id,r.space,r.inherit,(r.value->>'parent')::uuid from records r join tree t on t.parent=r.id where t.inherit and r.tenant=lb_tenant()
 )
 select g.resource,g.target,g.level from grants g join tree t on ((g.resource=t.id and (t.id=rid or g.children)) or (t.inherit and g.resource=t.space))
 where g.tenant=lb_tenant() and (g.expires is null or g.expires>now()) and g.target in(select lb_targets())
$$;
create function lb_level(rid uuid) returns int language sql stable security definer set search_path=pg_catalog,public as $$
 select case when current_setting('lb.job',true)='yes' or exists(select 1 from records where id=rid and tenant=lb_tenant() and owner_id=lb_user()) then 5
 else coalesce((select max(level) from lb_paths(rid)),0) end
$$;
create function lb_visible(rid uuid,owner_id text,kind text,space uuid) returns boolean language sql stable as $$
 select (current_setting('lb.job',true)='yes' or owner_id=lb_user() or lb_level(rid)>0)
 and (nullif(current_setting('lb.space',true),'') is null or space::text=current_setting('lb.space',true))
 and (nullif(current_setting('lb.kinds',true),'') is null or kind=any(string_to_array(current_setting('lb.kinds',true),',')))
$$;
create function lb_file(fid uuid) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from file_refs f join records r on r.id=f.record where f.file=fid and r.tenant=lb_tenant() and lb_visible(r.id,r.owner_id,r.kind,r.space))
$$;
do $$ declare t text; begin
foreach t in array array['workspace','object_types','records','chunks','revisions','attachments','ai_settings','source_records','request_keys','workspace_changes','api_keys','outbox','recurrence','directory','group_users','grants','placements','personal','stars','file_refs','discussions','notices','access_log','share_links','vector_cache'] loop
 execute format('alter table %I enable row level security',t);
 execute format('create policy tenant_boundary on %I as restrictive using (tenant=lb_tenant()) with check (tenant=lb_tenant())',t);
 if t not in ('records','chunks','revisions','attachments','personal','stars','api_keys','discussions','notices','file_refs','placements') then
  execute format('create policy tenant_data on %I using(true)',t);
 end if;
end loop;
end $$;
create policy own_state on personal using(principal=lb_user());
create policy own_stars on stars using(principal=lb_user());
create policy own_keys on api_keys using(owner_id=lb_user());
create policy visible_records on records for select using(lb_visible(id,owner_id,kind,space));
create policy add_records on records for insert with check(owner_id=lb_user() and (nullif(current_setting('lb.kinds',true),'') is null or kind=any(string_to_array(current_setting('lb.kinds',true),','))));
create policy edit_records on records for update using(lb_visible(id,owner_id,kind,space) and (owner_id=lb_user() or lb_level(id)>=3)) with check(lb_visible(id,owner_id,kind,space));
create policy remove_records on records for delete using(owner_id=lb_user());
create policy visible_chunks on chunks using(current_setting('lb.job',true)='yes' or exists(select 1 from records where records.id=chunks.id));
create policy visible_history on revisions using(exists(select 1 from records where records.id=revisions.id));
create policy visible_files on attachments using(owner_id=lb_user() or lb_file(id));
create policy visible_refs on file_refs using(exists(select 1 from records where records.id=file_refs.record));
create policy visible_placements on placements using(exists(select 1 from records where records.id=placements.record));
create policy visible_comments on discussions using(exists(select 1 from records where records.id=discussions.record));
create policy visible_notices on notices using(recipient=lb_user() and exists(select 1 from records where records.id=notices.record)) with check(exists(select 1 from records where records.id=notices.record));
`

// PostgreSQL 16+ can give the creator ADMIN but neither SET nor INHERIT.
// Keep migration and request privileges separate even when repairing that grant.
export const runtimeMembership = sql`
do $$
declare
 modern boolean := current_setting('server_version_num')::int >= 160000;
 capability text := case when modern then 'SET' else 'MEMBER' end;
begin
 if not exists(select 1 from pg_roles where rolname='lifebase_runtime') then
  begin create role lifebase_runtime nologin noinherit; exception when duplicate_object or unique_violation then null; end;
 end if;
 if exists(select 1 from pg_roles where rolname='lifebase_runtime' and (rolsuper or rolbypassrls or rolcanlogin)) then
  raise exception 'lifebase_runtime must be NOLOGIN, NOSUPERUSER and NOBYPASSRLS';
 end if;
 if not pg_has_role(current_user,'lifebase_runtime',capability) then
  execute format('grant lifebase_runtime to %I%s',current_user,
   case when modern then ' with set true, inherit false' else '' end);
 end if;
 if not pg_has_role(current_user,'lifebase_runtime',capability) then
  raise insufficient_privilege;
 end if;
exception when insufficient_privilege then
 raise exception 'Ask the database administrator to create lifebase_runtime NOLOGIN NOINHERIT and grant it to % with SET permission before migration',current_user using errcode='insufficient_privilege';
end $$;`

// Regrant after pg_restore --no-privileges. Request handlers never run as
// the migration/table owner, even when the Compose connection is a superuser.
export const runtimeRole = sql`
${runtimeMembership}
grant usage on schema public to lifebase_runtime;
grant select,insert,update,delete on sharing_selections,collection_requests to lifebase_runtime;
grant select,insert,update,delete on workspace,object_types,records,chunks,revisions,attachments,ai_settings,source_records,request_keys,workspace_changes,api_keys,outbox,recurrence,directory,group_users,grants,placements,personal,stars,file_refs,discussions,notices,access_log,share_links,vector_cache to lifebase_runtime;
grant select,insert,update,delete on personal_rules to lifebase_runtime;
grant select,insert,delete on sync_connections to lifebase_runtime;
grant update(digest,suspended,write,label,used,last_success,failure) on sync_connections to lifebase_runtime;
grant select,insert,update,delete on sync_devices,sync_policy to lifebase_runtime;
grant select,insert on sync_messages to lifebase_runtime;
grant select,insert,update(next_uid) on sync_mailboxes to lifebase_runtime;
grant select,insert,update,delete on exchange_state to lifebase_runtime;
grant select,insert,delete on sync_mappings to lifebase_runtime;
grant select,insert on exchange_clients to lifebase_runtime;
grant update(mapping_revision,restrictions,kind,services) on sync_connections to lifebase_runtime;
grant update(pairing,pair_until) on sync_connections to lifebase_runtime;
grant select,insert,update,delete on push_targets,push_sent to lifebase_runtime;
grant select,insert,update,delete on sync_resources to lifebase_runtime;
grant select on principals,tenants,members,active_members to lifebase_runtime;
grant select,insert,update,delete on permission_profiles,principal_profiles,profile_members,oauth_client_policies,service_accounts to lifebase_runtime;
grant select,insert on profile_versions,schema_versions,audit_events to lifebase_runtime;
grant select,insert,delete on oidc_teams to lifebase_runtime;
grant select,insert,update on change_sets,agents,agent_runs to lifebase_runtime;
grant delete on agents to lifebase_runtime;
grant select,insert,update,delete on rule_bindings to lifebase_runtime;
grant select,delete on snapshots to lifebase_runtime;
grant usage on sequence revisions_seq_seq,outbox_id_seq,access_log_id_seq to lifebase_runtime;
`
