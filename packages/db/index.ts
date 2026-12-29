import postgres from 'postgres'
import { observe, rememberWrite } from '../observability'
import { AsyncLocalStorage } from 'node:async_hooks'
import { tenancy, runtimeRole, accessIndexes, retrieval } from '../permissions/schema'
import { programmable, workflows, boundaries } from '../permissions/migration'
import type { Policy } from '../contracts/permissions'
import { drizzle } from 'drizzle-orm/postgres-js'
import {
  pgTable,
  uuid,
  text,
  jsonb,
  integer,
  customType,
  serial,
  timestamp,
  boolean,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { initial } from '../core/seed'
import type { Definition, Entry, Settings } from '../contracts'
import type { Provider, Purpose } from '../contracts/ai'

import { selectedConnection } from './selection'
import { runtime } from './runtime'
export const connection = selectedConnection()
export const rootDB = drizzle(
  postgres(connection, { onnotice: () => {}, max: runtime.database, connect_timeout: 5 }),
)
export const primaryTenant = '00000000-0000-4000-8000-000000000001'
export type Principal = {
  id: string
  tenant: string
  role: string
  job?: boolean
  space?: string
  kinds?: string[]
  scopes?: string[]
  policy?: Policy
  restrictions?: unknown
  credential?: string
  tokenDigest?: string
  tokenExpiry?: number
  client?: string
  bulk?: number
  interfaces?: string[]
  recordScopes?: string[]
  recordIds?: string[]
}
export type Tx = Parameters<Parameters<typeof rootDB.transaction>[0]>[0]
const context = new AsyncLocalStorage<{ tx: Tx; identity: Principal }>()
export const principal = () =>
  context.getStore()?.identity ?? ({ id: 'local', tenant: primaryTenant, role: 'owner' } as Principal)
export const db = new Proxy(rootDB, {
  get(target, key) {
    const source = key === '$client' ? target : (context.getStore()?.tx ?? target)
    const member: unknown = Reflect.get(source, key)
    return key !== '$client' && typeof member === 'function' ? member.bind(source) : member
  },
})
export function scoped<T>(identity: Principal, work: () => Promise<T>, snapshot = false) {
  return observe('db.transaction', () =>
    rootDB.transaction(
      async (tx) => {
        await tx.execute(sql`set local role lifebase_runtime`)
        await tx.execute(sql`select set_config('lb.tenant',${identity.tenant},true),set_config('lb.principal',${identity.id},true),
    set_config('lb.job',${identity.job ? 'yes' : 'no'},true),set_config('lb.space',${identity.space ?? ''},true),
    set_config('lb.kinds',${identity.kinds?.join(',') ?? ''},true)`)
        const policy = identity.policy
        const limits = identity.recordScopes ?? []
        const permissions = policy
          ? JSON.stringify(Object.fromEntries(policy.objects.map((x) => [x.kind, x.allow])))
          : '*'
        await tx.execute(sql`select set_config('lb.policy',${permissions},true),
        set_config('lb.partial',${
          policy?.objects
            .filter((x) => x.readFields)
            .map((x) => x.kind)
            .join(',') ?? ''
        },true),
        set_config('lb.credential',${identity.credential ?? ''},true),
        set_config('lb.records',${identity.recordIds?.join(',') ?? '*'},true),
        set_config('lb.spaces',${policy?.spaces?.join(',') ?? '*'},true),
        set_config('lb.owned',${limits.includes('owned') ? 'yes' : 'no'},true),
        set_config('lb.shared',${limits.includes('shared') ? 'yes' : 'no'},true),
        set_config('lb.created',${limits.includes('created') ? 'yes' : 'no'},true),
        set_config('lb.assigned',${limits.includes('assigned') ? 'yes' : 'no'},true)`)
        return context.run({ tx, identity }, work)
      },
      snapshot ? { isolationLevel: 'repeatable read' } : undefined,
    ),
  )
}
const tenant = () =>
  uuid()
    .default(sql`lb_tenant()`)
    .notNull()
export const config = pgTable('workspace', {
  id: integer().primaryKey(),
  value: jsonb().$type<Settings>().notNull(),
  lastRun: text(),
  generation: uuid().defaultRandom().notNull(),
})
export const types = pgTable('object_types', {
  tenant: tenant(),
  slug: text().primaryKey(),
  value: jsonb().$type<Definition>().notNull(),
})
export const records = pgTable('records', {
  credential: uuid(),
  owner: text('owner_id')
    .default(sql`lb_user()`)
    .notNull(),
  space: uuid(),
  id: uuid().primaryKey(),
  kind: text().notNull(),
  value: jsonb().$type<Entry>().notNull(),
  indexed: integer().default(0).notNull(),
  model: text(),
  attempts: integer().default(0).notNull(),
  retryAt: timestamp('retry_at', { withTimezone: true, mode: 'string' }),
})
export const revisions = pgTable('revisions', {
  seq: serial().primaryKey(),
  id: uuid().notNull(),
  snapshot: jsonb().$type<Entry>().notNull(),
  actor: text().notNull(),
  event: text().notNull(),
})
const embedding = customType<{ data: number[]; driverData: string }>({
  dataType: () => 'vector',
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => value.slice(1, -1).split(',').map(Number),
})
export const aiSettings = pgTable('ai_settings', {
  tenant: tenant(),
  purpose: text().$type<Purpose>().primaryKey(),
  provider: text().$type<Provider>().notNull(),
  model: text().notNull(),
  url: text().notNull(),
  dimensions: integer(),
  size: integer(),
  secret: text(),
  generation: uuid().defaultRandom().notNull(),
})
export const chunks = pgTable('chunks', {
  tenant: tenant(),
  id: uuid().notNull(),
  excerpt: text().notNull(),
  digest: text().notNull(),
  model: text().notNull(),
})
export const vectors = pgTable('vector_cache', {
  tenant: tenant(),
  digest: text().notNull(),
  model: text().notNull(),
  embedding: embedding().notNull(),
})
export const keys = pgTable('api_keys', {
  id: uuid().defaultRandom().notNull(),
  restrictions: jsonb(),
  suspended: boolean().default(false).notNull(),
  used: timestamp({ withTimezone: true, mode: 'string' }),
  tenant: tenant(),
  owner: text('owner_id')
    .default(sql`lb_user()`)
    .notNull(),
  hash: text().primaryKey(),
  label: text().notNull(),
  scope: text().notNull(),
  expires: timestamp({ withTimezone: true, mode: 'string' }),
})
export const sessions = pgTable('sessions', {
  hash: text().primaryKey(),
  id: uuid().notNull().defaultRandom(),
  expires: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
  agent: text().notNull(),
  credential: text().notNull(),
})
export const files = pgTable('attachments', {
  id: uuid().primaryKey(),
  name: text().notNull(),
  mime: text().notNull(),
  data: text().notNull(),
  storage: text().notNull().default('postgres'),
  checksum: text(),
  bytes: integer(),
})
export const outbox = pgTable('outbox', {
  id: serial().primaryKey(),
  body: jsonb().$type<{ record: Entry; event: string; actor: string }>().notNull(),
})
const migrations = [
  sql`
    create extension if not exists vector;
    create extension if not exists pg_trgm;
    create table if not exists workspace(id int primary key, value jsonb not null, "lastRun" text);
    alter table workspace add column if not exists generation uuid not null default gen_random_uuid();
    create table if not exists object_types(slug text primary key,value jsonb not null);
    create table if not exists records(id uuid primary key,kind text not null references object_types(slug),value jsonb not null,indexed int not null default 0);
    alter table records add column if not exists model text;
    create index if not exists by_type on records(kind);
    create index if not exists title_matches on records using gin ((value->>'title') gin_trgm_ops);
    create index if not exists body_matches on records using gin (to_tsvector('simple', value->>'body'));
    create unique index if not exists journal_day on records ((value->'data'->>'date')) where kind='journal' and value->>'trashed'='false';
    create table if not exists revisions(seq serial primary key,id uuid not null, snapshot jsonb not null, actor text not null,event text not null);
    create index if not exists by_record on revisions(id,seq desc);
    create table if not exists api_keys(hash text primary key,label text not null,scope text not null);
    create table if not exists attachments(id uuid primary key,name text not null,mime text not null,data text not null);
    create table if not exists outbox(id serial primary key,body jsonb not null);
    create table if not exists chunks(id uuid not null references records(id) on delete cascade,excerpt text not null, embedding vector(384) not null);
    create index if not exists chunk_parent on chunks(id);
    create index if not exists semantic on chunks using hnsw (embedding vector_cosine_ops);
  `,
  sql`
    alter table api_keys add column if not exists expires timestamptz;
    create table sessions(hash text primary key,id uuid not null unique default gen_random_uuid(),expires timestamptz not null, agent text not null, credential text not null);
    create table login_attempts(bucket bigint primary key, attempts integer not null);
    create index records_page on records(kind,id) where value->>'trashed'='false';
    create index by_updated on records((value->>'updated') desc,id);
    create index by_properties on records using gin ((value->'data') jsonb_path_ops);
    create table recurrence(source uuid primary key references records(id) on delete cascade, successor uuid not null);
    create table source_records(source text primary key, id uuid not null references records(id) on delete cascade);
    insert into source_records select distinct on (tag) tag,id from records, jsonb_array_elements_text(value->'tags') tag where tag ~ '^(ics|vcf|mail|notion):[a-f0-9]{24}$' order by tag,id;
  `,
  sql`
    alter table records add column attempts int not null default 0, add column retry_at timestamptz;
    create table request_keys(key text primary key, payload text not null, record uuid not null references records(id) on delete cascade, created timestamptz not null default now());
    create index request_age on request_keys(created);
    create index records_tags on records using gin ((value->'tags'));
    create index title_lower on records(lower(value->>'title'));
  `,
  sql`
    alter table attachments add column storage text not null default 'postgres',add column checksum text,add column bytes integer;
    update attachments set checksum=encode(sha256(decode(data,'base64')),'hex'),bytes=octet_length(decode(data,'base64'));
    create index attachment_checksum on attachments(checksum);
  `,
  sql`
    create index text_matches on records using gin (((value->>'body')||' '||(value->>'tags')||' '||(value->>'data')) gin_trgm_ops);
  `,
  sql`
    create table workspace_changes(previous uuid primary key, next uuid not null, ids uuid[] not null, created timestamptz not null default now());
    create index changes_age on workspace_changes(created);
    alter table records set (autovacuum_vacuum_insert_scale_factor=0.02,autovacuum_analyze_scale_factor=0.02);
  `,
  sql`
    create table ai_settings(purpose text primary key, provider text not null, model text not null,
      url text not null, dimensions int, size int, secret text, generation uuid not null default gen_random_uuid());
    drop index if exists semantic;
    alter table chunks alter column embedding type vector;
    create index semantic on chunks using hnsw (((case when vector_dims(embedding)=384 then embedding end)::vector(384)) vector_cosine_ops)
      where vector_dims(embedding)=384;
  `,
  tenancy,
  sql`alter table principals add column account_id text unique;`,
  accessIndexes,
  retrieval,
  sql`alter table grants add column mapping jsonb;
  create unique index private_reminder on notices(tenant,record,recipient) where message='Reminder';
  create index due_notices on notices(tenant,recipient,created desc);`,
  sql`create function lb_membership_cleanup() returns trigger language plpgsql set search_path=pg_catalog,public as $$
    begin
      delete from grants where tenant=old.tenant and target='user:'||old.principal;
      delete from api_keys where tenant=old.tenant and owner_id=old.principal;
      delete from app_access where tenant=old.tenant and principal=old.principal;
      delete from notices where tenant=old.tenant and recipient=old.principal;
      delete from invitations where tenant=old.tenant and email=(select email from principals where id=old.principal);
      update principals set active=(select tenant from members where principal=old.principal order by (role='owner') desc,tenant limit 1)
        where id=old.principal and active=old.tenant;
      update workspace set generation=gen_random_uuid() where tenant=old.tenant;
      return old;
    end $$;
    create trigger cleanup_membership after delete on members for each row execute function lb_membership_cleanup();
    create index attachment_blob_reference on attachments(checksum,storage);`,
  sql`
    -- Provider IDs are Better Auth account namespaces. Keep their issuer
    -- binding even after removing a provider and its encrypted credentials.
    create table identity_issuers(id text primary key, issuer text not null);
    insert into identity_issuers select id,issuer from identity_sources;
    delete from oidc_members o where not exists(
      select from members where tenant='00000000-0000-4000-8000-000000000001' and principal=o.principal
    );
    alter table oidc_members add column tenant uuid not null default '00000000-0000-4000-8000-000000000001',
      add foreign key(tenant,principal) references members on delete cascade;
    delete from app_access a where space is not null and not exists(
      select from directory d where d.id=a.space and d.tenant=a.tenant and d.kind='space'
    );
    alter table app_access add foreign key(space) references directory on delete cascade;
    delete from grants g where target like 'group:%' and not exists(
      select from directory d where d.tenant=g.tenant and 'group:'||d.id::text=g.target
    );
    create or replace function lb_cleanup() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
    begin
      delete from public.grants where resource=old.id and tenant=old.tenant;
      if tg_table_name='directory' then
        delete from public.grants where tenant=old.tenant and target='group:'||old.id::text;
      end if;
      return old;
    end $$;`,
  programmable,
  workflows,
  sql`alter table app_access add column legacy_binding boolean not null default true;
    alter table app_access alter column legacy_binding set default false;
    create index on app_access(tenant,binding);
    create index on api_keys(tenant,owner_id);
    create or replace function lb_update_guard() returns trigger language plpgsql as $$
    begin
      if current_user<>'lifebase_runtime' or current_setting('lb.policy',true)='*' then return new; end if;
      if old.value->'trashed' is distinct from new.value->'trashed' and
        not lb_permit(old.kind,case when (new.value->>'trashed')::boolean then 'records.archive' else 'records.restore' end)
        then raise insufficient_privilege; end if;
      if (new.value-array['trashed','version','updated']) is distinct from (old.value-array['trashed','version','updated'])
        and not lb_permit(old.kind,'records.update') then raise insufficient_privilege; end if;
      if old.kind<>new.kind and not (lb_permit(old.kind,'records.convert') and lb_permit(new.kind,'records.create'))
        then raise insufficient_privilege; end if;
      if (old.space is distinct from new.space or old.value->'parent' is distinct from new.value->'parent')
        and not lb_permit(old.kind,'records.move') then raise insufficient_privilege; end if;
      return new;
    end $$;
    create trigger policy_update before update on records for each row execute function lb_update_guard();`,
  boundaries,
  sql`alter policy object_boundary on object_types using(
    case current_setting('lb.policy',true) when '*' then true
      else nullif(current_setting('lb.policy',true),'')::jsonb ? slug end
  )`,
  sql`create table rule_bindings(tenant uuid not null default lb_tenant(),id uuid not null,
    profile uuid not null,restrictions jsonb not null,primary key(tenant,id),
    foreign key(tenant,profile) references permission_profiles);
    alter table rule_bindings enable row level security;
    create policy tenant on rule_bindings using(tenant=lb_tenant());
    alter policy allowed_updates on records using(
      lb_destination(space) and (lb_permit(kind,'records.update') or lb_permit(kind,'records.archive')
      or lb_permit(kind,'records.restore') or lb_permit(kind,'records.move'))
    )`,
  sql`alter table agent_runs add column access_snapshot jsonb,add column applied text[] not null default '{}';`,
  sql`create table personal_rules(
    tenant uuid not null default lb_tenant(),principal text not null default lb_user(),
    origin text not null default current_setting('lb.credential',true),
    id uuid not null,rule jsonb not null,restrictions jsonb not null,
    primary key(tenant,principal,origin,id),
    foreign key(tenant,principal) references members on delete cascade);
    alter table personal_rules enable row level security;
    create policy own_rules on personal_rules using(
      tenant=lb_tenant() and principal=lb_user() and origin=current_setting('lb.credential',true)
    )`,
  sql`create table account_recovery (
    digest text primary key, account text not null, expires timestamptz not null
  );create index account_recovery_user on account_recovery(account);`,
  sql`create table sync_connections(
    id uuid primary key default gen_random_uuid(),tenant uuid not null default lb_tenant(),principal text not null default lb_user(),
    label text not null,protocol text not null,kind text not null,write boolean not null,
    digest text unique not null,restrictions jsonb not null,used timestamptz,expires timestamptz,
    foreign key(tenant,principal) references members on delete cascade);
    alter table sync_connections enable row level security;
    create policy own_sync on sync_connections using(tenant=lb_tenant() and principal=lb_user() and current_setting('lb.credential',true)='');
    create table sync_resources(
      tenant uuid not null default lb_tenant(),kind text not null,record uuid primary key references records on delete cascade,
      href text not null,uid text not null,original text not null,unique(tenant,kind,href),unique(tenant,kind,uid));
    alter table sync_resources enable row level security;
    create policy visible_resource on sync_resources using(tenant=lb_tenant() and exists(select from records r where r.id=record and r.kind=sync_resources.kind))
      with check(tenant=lb_tenant() and exists(select from records r where r.id=record and r.kind=sync_resources.kind and lb_level(r.id)>=3));
    create table sync_cursors(connection uuid not null references sync_connections on delete cascade,token text not null,
      entries jsonb not null,created timestamptz not null default now(),primary key(connection,token));`,
  sql`create table posted_reversals(
    original uuid primary key references records on delete cascade,
    reversal uuid unique not null references records on delete cascade);
    create function lb_guard_postings() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
    declare binding jsonb; target uuid;
    begin
      if tg_op='UPDATE' then
        if old.value is not distinct from new.value and old.kind=new.kind then return new; end if;
        select value->'module' into binding from object_types where tenant=old.tenant and slug=old.kind;
        if binding->>'id'='finance' and binding->>'source'='transactions' and old.value->'data'->>(binding->'fields'->>'status')='Posted' then
          raise exception 'Immutable posting' using errcode='42501';
        end if;
      end if;
      select value->'module' into binding from object_types where tenant=new.tenant and slug=new.kind;
      if binding->>'id'='finance' and binding->>'source'='transactions' and new.value->'data'->>(binding->'fields'->>'status')='Posted' then
        target=(new.value->'data'->(binding->'fields'->>'reverses')->>0)::uuid;
        if target is not null then insert into posted_reversals values(target,new.id); end if;
      end if;
      return new;
    end $$;
    create trigger guard_postings after insert or update of value,kind on records for each row execute function lb_guard_postings();`,
  sql`alter table notices add column frequency text, add column zone text, add column anchor timestamptz;
    create index next_notice on notices(recipient,created desc);`,
  sql`create table sync_devices(
    id uuid primary key default gen_random_uuid(),tenant uuid not null default lb_tenant(),principal text not null default lb_user(),
    label text not null,suspended boolean not null default false,unique(tenant,principal,id),
    foreign key(tenant,principal) references members on delete cascade);
    alter table sync_devices enable row level security;
    create policy own_devices on sync_devices using(tenant=lb_tenant() and principal=lb_user() and current_setting('lb.credential',true)='');
    alter table sync_connections add column device uuid,add column suspended boolean not null default false,
      add column created timestamptz default now(),add column last_success timestamptz,add column failure int,
      add foreign key(tenant,principal,device) references sync_devices(tenant,principal,id) on delete cascade;
    insert into sync_devices(id,tenant,principal,label) select id,tenant,principal,label from sync_connections where protocol!='subscription';
    update sync_connections set device=id where protocol!='subscription';
    create table sync_policy(tenant uuid primary key references tenants on delete cascade default lb_tenant(), enabled boolean not null);
    alter table sync_policy enable row level security;
    create policy read_sync_policy on sync_policy for select using(tenant=lb_tenant());
    create policy admin_sync_policy on sync_policy using(tenant=lb_tenant() and current_setting('lb.credential',true)='' and exists(
      select from members m where m.tenant=lb_tenant() and m.principal=lb_user() and m.role in ('owner','admin')));
    create index device_connections on sync_connections(tenant,principal,device);`,
  sql`alter table sync_connections add column mapping jsonb,add column folder text,add column trash boolean not null default true;`,
  sql`create table sync_messages(
    connection uuid not null references sync_connections on delete cascade,
    uid int generated always as identity primary key,record uuid not null references records on delete cascade,
    version int not null,external uuid not null,source text,unique(connection,record,version),unique(connection,source));
    alter table sync_messages enable row level security;
    create policy own_mailbox on sync_messages using(connection::text=current_setting('lb.credential',true)
      and exists(select from records where id=record and tenant=lb_tenant()));`,
  sql`alter table sync_connections add column pairing text unique,add column pair_until timestamptz;
    create table push_targets(id uuid primary key default gen_random_uuid(),tenant uuid not null default lb_tenant(),
      principal text not null default lb_user(),endpoint text unique not null,keys jsonb not null,include_native boolean not null,
      created timestamptz not null default now(),foreign key(tenant,principal) references members on delete cascade);
    alter table push_targets enable row level security;
    create policy own_targets on push_targets using(tenant=lb_tenant() and principal=lb_user() and current_setting('lb.credential',true)='');
    create table push_sent(target uuid references push_targets on delete cascade,notice uuid references notices on update cascade on delete cascade,
      due timestamptz not null,primary key(target,notice,due));
    alter table push_sent enable row level security;
    create policy own_deliveries on push_sent using(exists(select from push_targets t where t.id=target));`,
  sql`create table sync_mailboxes(
    connection uuid primary key references sync_connections on delete cascade,
    next_uid int not null default 1 check(next_uid>0));
    insert into sync_mailboxes(connection,next_uid)
      select id,coalesce((select last_value+1 from sync_messages_uid_seq),1) from sync_connections where protocol in ('notes','capture');
    alter table sync_messages alter column uid drop identity,drop constraint sync_messages_pkey,add primary key(connection,uid);
    alter table sync_mailboxes enable row level security;
    create policy own_counter on sync_mailboxes using(connection::text=current_setting('lb.credential',true));`,
  sql`alter table sync_connections add column services jsonb;
    create table exchange_state(
      connection uuid not null references sync_connections on delete cascade,
      folder text not null, state jsonb not null, primary key(connection,folder));
    alter table exchange_state enable row level security;
    create policy own_exchange on exchange_state using(connection::text=current_setting('lb.credential',true));`,
  sql`alter table sync_connections add column mapping_revision integer not null default 0;
    alter table exchange_state add column synced_at timestamptz;
    create policy inspect_own_sync on exchange_state for select using(exists(select from sync_connections c where c.id=connection));
    create policy reset_own_sync on exchange_state for delete using(exists(select from sync_connections c where c.id=connection));
    create table sync_mappings(
      connection uuid not null references sync_connections on delete cascade,
      position integer not null check(position between 0 and 31),
      value jsonb not null check(value ? 'folderId'),
      primary key(connection,position));
    create unique index sync_folder on sync_mappings(connection,(value->>'folderId'));
    alter table sync_mappings enable row level security;
    create policy own_mapping on sync_mappings using(exists(select from sync_connections c where c.id=connection));
    -- Existing accounts retain their service array for older replicas. Convert
    -- lazily on the first edit, keeping numeric IDs and outstanding sync keys.
    create table exchange_clients(
      connection uuid not null references sync_connections on delete cascade,
      client text not null, slot integer not null check(slot between 0 and 15),
      primary key(connection,client), unique(connection,slot));
    alter table exchange_clients enable row level security;
    create policy own_client on exchange_clients using(connection::text=current_setting('lb.credential',true));`,
  sql`create function lb_governance(d jsonb) returns jsonb language sql immutable as $$
    select case when d ? 'recipe' then
      (select f from jsonb_array_elements(d#>'{recipe,features}') f where f->>'type' in ('transactions','accounts','credit_cards','budgets','standards') limit 1)
    when d#>>'{module,id}'='finance' or (d#>>'{module,id}'='codex' and d#>>'{module,source}'='standards')
      then jsonb_build_object('type',d#>>'{module,source}','fields',d#>'{module,fields}') end
  $$;
  create or replace function lb_guard_postings() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
    declare binding jsonb; target uuid;
    begin
      if tg_op='UPDATE' then
        if old.value is not distinct from new.value and old.kind=new.kind then return new; end if;
        select lb_governance(value) into binding from object_types where tenant=old.tenant and slug=old.kind;
        if binding->>'type'='transactions' and old.value->'data'->>(binding#>>'{fields,status}')='Posted' then
          raise exception 'Immutable posting' using errcode='42501';
        end if;
      end if;
      select lb_governance(value) into binding from object_types where tenant=new.tenant and slug=new.kind;
      if binding->>'type'='transactions' and new.value->'data'->>(binding#>>'{fields,status}')='Posted' then
        target=(new.value->'data'->(binding#>>'{fields,reverses}')->>0)::uuid;
        if target is not null then insert into posted_reversals values(target,new.id); end if;
      end if;
      return new;
    end $$;`,
  // A projected column lets PostgreSQL arbitrate concurrent writes from every
  // path (including ordinary edits, imports and restorations from trash).
  sql`create function lb_daily_key(d jsonb) returns text language sql immutable as $$
      select case when d ? 'recipe' then
        (select f#>>'{fields,date}' from jsonb_array_elements(d#>'{recipe,features}') f where f->>'type'='daily' limit 1)
        when d->>'slug'='journal' and not (d ? 'module') then 'date' end
    $$;
    alter table records add column daily_date text;
    update records r set daily_date=r.value->'data'->>lb_daily_key(t.value)
      from object_types t where r.tenant=t.tenant and r.kind=t.slug
        and r.value->>'trashed'='false' and lb_daily_key(t.value) is not null;
    -- Check after the whole statement, so swapping mapped dates is atomic.
    alter table records add constraint daily_record unique(tenant,owner_id,kind,daily_date)
      deferrable initially immediate;
    drop index journal_day;
    create function lb_project_date() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
    begin
      if new.value->>'trashed'='true' then new.daily_date=null; return new; end if;
      select new.value->'data'->>lb_daily_key(t.value) into new.daily_date
        from object_types t where t.tenant=new.tenant and t.slug=new.kind;
      return new;
    end $$;
    create trigger project_date before insert or update of kind,value,daily_date on records
      for each row execute function lb_project_date();
    create function lb_refresh_dates() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
    begin
      if lb_daily_key(old.value) is distinct from lb_daily_key(new.value) then
        update records set daily_date=null where tenant=new.tenant and kind=new.slug;
      end if;
      return new;
    end $$;
    create trigger refresh_dates after update of value on object_types for each row execute function lb_refresh_dates();`,
  // A snapshot lists the saved version that was current for every record and
  // definition, so it stays small and every replica can use it. Only signed-in
  // administrators can read one. The agent it protects against never can.
  sql`alter table revisions add column credential uuid default nullif(current_setting('lb.credential',true),'')::uuid;
    alter table schema_versions add column credential uuid default nullif(current_setting('lb.credential',true),'')::uuid;
    create table snapshots(
      id uuid primary key default gen_random_uuid(),tenant uuid not null references tenants on delete cascade,
      reason text not null check(reason in ('agent','daily','manual','rollback')),label text not null,credential uuid,
      created timestamptz not null default clock_timestamp(),generation uuid not null,records int not null,
      ids uuid[] not null,seqs int[] not null,file_records uuid[] not null,file_ids uuid[] not null,
      definitions jsonb not null,settings jsonb not null,personal jsonb not null);
    create index snapshots_newest on snapshots(tenant,created desc);
    create index snapshots_agent on snapshots(tenant,credential,created desc) where credential is not null;
    alter table snapshots enable row level security;
    create policy administrators on snapshots using(tenant=lb_tenant() and current_setting('lb.credential',true)='' and exists(
      select from members m where m.tenant=lb_tenant() and m.principal=lb_user() and m.role in ('owner','admin')));
    create function lb_take_snapshot(why text,who text) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
    declare made uuid;
    begin
      insert into snapshots(tenant,reason,label,credential,generation,records,ids,seqs,file_records,file_ids,definitions,settings,personal)
      select lb_tenant(),why,left(who,200),nullif(current_setting('lb.credential',true),'')::uuid,w.generation,
        coalesce(cardinality(r.ids),0),coalesce(r.ids,'{}'),coalesce(r.seqs,'{}'),coalesce(f.records,'{}'),coalesce(f.files,'{}'),
        coalesce(o.versions,'{}'),w.value,coalesce(p.choices,'{}')
      from workspace w
      -- Zero marks a record without history, which a rollback leaves alone.
      cross join (select array_agg(x.id) ids,array_agg(coalesce(v.seq,0)) seqs from records x
        left join lateral (select seq from revisions where id=x.id order by seq desc limit 1) v on true where x.tenant=lb_tenant()) r
      cross join (select array_agg(record) records,array_agg(file) files from file_refs where tenant=lb_tenant()) f
      cross join (select jsonb_object_agg(uid,version) versions from object_types where tenant=lb_tenant()) o
      cross join (select jsonb_object_agg(principal,jsonb_build_object('prefs',prefs,'views',views)) choices from personal where tenant=lb_tenant()) p
      where w.tenant=lb_tenant() returning id into made;
      return made;
    end $$;
    create function lb_agent_snapshot(who text) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
    declare agent uuid := nullif(current_setting('lb.credential',true),'')::uuid;
    begin
      for attempt in 1..2 loop
        if agent is null or exists(select from snapshots where tenant=lb_tenant() and credential=agent
          and created>clock_timestamp()-interval '1 hour') then return; end if;
        -- Another replica may be handling this agent's first change too. Wait, then look again.
        if attempt=1 then perform pg_advisory_xact_lock(27414870,hashtext(agent::text)); end if;
      end loop;
      perform lb_take_snapshot('agent',who);
    end $$;`,
  sql`create table authentication_settings (
    id boolean primary key default true check(id), legacy boolean not null,
    policy jsonb not null default '{}', revision uuid not null default gen_random_uuid(),
    deployment text, "authorization" jsonb not null default '{}'
  );
  insert into authentication_settings(legacy) select exists(select from workspace);
  alter table identity_sources
    alter name drop not null, alter issuer drop not null, alter client drop not null,
    alter secret drop not null, alter domains drop not null, alter mapping drop not null,
    add column options jsonb not null default '{}';
  alter table oidc_teams drop constraint oidc_teams_provider_fkey,
    add foreign key(provider) references identity_issuers(id);
  alter table oidc_members add suspended boolean not null default false;
  create view active_members as select m.* from members m where not exists(
    select from oidc_members o where o.tenant=m.tenant and o.principal=m.principal and o.suspended);`,
  sql`alter table principals add column personal_enabled boolean not null default true;
  alter table invitations add column shared_only boolean not null default false;
  -- The original installation workspace holds instance administration. Other
  -- workspaces become shared when a second human joins, regardless of name.
  create view shared_workspaces as select t.id from tenants t where t.id='00000000-0000-4000-8000-000000000001'
    or exists(select from members m join principals p on p.id=m.principal
      where m.tenant=t.id and m.role<>'owner' and p.account_id is not null);
  create view available_workspaces as select t.id from tenants t where
    exists(select from shared_workspaces s where s.id=t.id)
    or exists(select from members own join principals p on p.id=own.principal
        where own.tenant=t.id and own.role='owner' and p.personal_enabled);
  create or replace view active_members as
    select m.* from members m join available_workspaces w on w.id=m.tenant where not exists(
      select from oidc_members o where o.tenant=m.tenant and o.principal=m.principal and o.suspended);
  -- Membership removal and SSO suspension already reset the active workspace.
  -- Never let their fallback land on a disabled private workspace.
  create function lb_shared_fallback() returns trigger language plpgsql set search_path=pg_catalog,public as $$
    begin
      if not new.personal_enabled and not exists(select from active_members a join shared_workspaces t on t.id=a.tenant
        where a.principal=new.id and a.tenant=new.active) then
        new.active := (select a.tenant from active_members a join shared_workspaces t on t.id=a.tenant
          where a.principal=new.id order by a.tenant limit 1);
      end if;
      return new;
    end $$;
  create trigger shared_fallback before update of active,personal_enabled on principals
    for each row execute function lb_shared_fallback();
  -- Removing the last other person makes an additional workspace private again.
  create function lb_recheck_shared() returns trigger language plpgsql set search_path=pg_catalog,public as $$
    begin
      update principals set active=active where active=old.tenant and not personal_enabled;
      return old;
    end $$;
  create trigger recheck_shared after delete on members for each row execute function lb_recheck_shared();`,
  sql`create policy selected_records on records as restrictive for all
    using (current_user <> 'lifebase_runtime' or current_setting('lb.records',true)='*'
      or id=any(string_to_array(nullif(current_setting('lb.records',true),'*'),',')::uuid[]));
    create table collection_requests(
      tenant uuid not null default lb_tenant() references tenants on delete cascade,
      id uuid primary key default gen_random_uuid(), author text not null default lb_user(),
      description text not null, collection text, seen boolean not null default false,
      created timestamptz not null default now(),
      foreign key (tenant,author) references members(tenant,principal) on delete cascade);
    create table sharing_selections(
      tenant uuid not null default lb_tenant(), principal text not null default lb_user(),
      name text not null, ids uuid[] not null, primary key(tenant,principal,name),
      foreign key (tenant,principal) references members(tenant,principal) on delete cascade);
    alter table sharing_selections enable row level security;
    create policy selections on sharing_selections using(tenant=lb_tenant() and principal=lb_user());
    alter table collection_requests enable row level security;
    create policy requests on collection_requests using(tenant=lb_tenant() and (author=lb_user()
      or exists(select from active_members where principal=lb_user() and tenant=lb_tenant() and role in ('admin','owner'))));
    create index app_activity on audit_events(tenant,credential,created desc) where credential is not null;`,
]
export async function checkCompatibleSchema(client: ReturnType<typeof postgres>) {
  const [row] = await client`select max(version) as version from schema_migrations`
  if (Number(row?.['version']) > migrations.length)
    throw Object.assign(Error('This database requires a newer Lifebase release'), {
      code: 'DATABASE_TOO_NEW',
    })
}
export async function checkSchema() {
  const [row] = await rootDB.$client`select max(version) as version from schema_migrations`
  if (row?.['version'] !== migrations.length) throw Error('Run the matching migration job')
}
export async function migrate() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(27414810)`)
    await tx.execute(
      sql`create table if not exists schema_migrations(version int primary key, applied timestamptz default now())`,
    )
    const versions = await tx.execute<{ version: number }>(sql`select version from schema_migrations`)
    if (versions.some((row) => row.version > migrations.length))
      throw Object.assign(Error('This database requires a newer Lifebase release'), {
        code: 'DATABASE_TOO_NEW',
      })
    for (const [index, migration] of migrations.entries()) {
      const version = index + 1
      if (versions.some((row) => row.version === version)) continue
      await tx.execute(migration)
      await tx.execute(sql`insert into schema_migrations(version) values(${version})`)
    }
    await tx.execute(runtimeRole)
    if ((await tx.select().from(config)).length) return
    const { objects, records: examples, ...value } = initial(process.env['LIFEBASE_SAMPLE'] !== 'false')
    await tx.insert(config).values({ id: 1, value })
    await tx.insert(types).values(objects.map((value) => ({ slug: value.slug, value })))
    for (const r of examples) await persist(tx, r, 'Lifebase', 'created')
  })
}
/** The attachments a record links to. */
export const fileIds = (r: Entry) => [
  ...new Set(
    Array.from(
      JSON.stringify(r).matchAll(/\/api\/v1\/files\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})/gi),
      (m) => m[1] ?? '',
    ),
  ),
]
export async function persist(tx: Tx, r: Entry, actor: string, event: string) {
  const row = {
    credential: principal().credential ?? null,
    id: r.id,
    kind: r.kind,
    value: { ...r, favorite: false },
    space: principal().space ?? principal().policy?.spaces?.[0] ?? null,
  }
  const insert = tx.insert(records).values(row)
  if (principal().policy && event !== 'created') {
    const updated = await tx
      .update(records)
      .set({ kind: r.kind, value: row.value, attempts: 0, retryAt: null })
      .where(sql`id=${r.id}`)
      .returning({ id: records.id })
    if (!updated.length) throw Error('Record update refused')
  } else if (event === 'created' && principal().policy) await insert
  else
    await insert.onConflictDoUpdate({
      target: records.id,
      set: { kind: r.kind, value: row.value, attempts: 0, retryAt: null },
    })
  if (r.favorite) await tx.execute(sql`insert into stars(record) values(${r.id}) on conflict do nothing`)
  const refs = fileIds(r)
  if (refs.length && principal().policy) {
    await tx.execute(
      sql`select lb_reference_file(${r.id},f) from unnest(${'{' + refs.join(',') + '}'}::uuid[]) f`,
    )
  } else if (refs.length) {
    await tx.execute(
      sql`insert into file_refs(record,file) select ${r.id},id from attachments where id=any(${'{' + refs.join(',') + '}'}::uuid[]) and (owner_id=lb_user() or exists(select 1 from file_refs f where f.file=attachments.id and f.record=${r.id})) on conflict do nothing`,
    )
  }
  await tx.execute(
    sql`delete from file_refs where record=${r.id} and not(file=any(${'{' + refs.join(',') + '}'}::uuid[]))`,
  )
  await tx.insert(revisions).values({ id: r.id, snapshot: row.value, actor, event })
  rememberWrite(principal().tenant, r)
  if (notifies(actor)) await tx.insert(outbox).values({ body: { record: r, actor, event } })
}
const notifies = (actor: string) =>
  !!process.env['LIFEBASE_WEBHOOK_URL'] &&
  actor !== 'Lifebase' &&
  principal().tenant === primaryTenant &&
  principal().id === 'local' &&
  !principal().policy
/** Save new versions of existing records together. Returns how many were still at the version before. */
export async function replaceRecords(tx: Tx, entries: Entry[], actor: string, event: string) {
  let count = 0
  for (let i = 0; i < entries.length; i += 500) {
    const batch = entries.slice(i, i + 500)
    const saved = await tx.execute(sql`
      with incoming as materialized (select value,(value->>'id')::uuid id,(value->>'version')::int version
        from jsonb_array_elements(${JSON.stringify(batch)}::jsonb)),
      saved as (update records r set kind=n.value->>'kind',value=n.value,attempts=0,retry_at=null from incoming n
        where r.id=any(${`{${batch.map((r) => r.id).join(',')}}`}::uuid[]) and r.id=n.id
          and (r.value->>'version')::int=n.version-1 returning r.id,r.value)
      insert into revisions(id,snapshot,actor,event) select id,value,${actor},${event} from saved returning seq`)
    count += saved.length
    for (const r of batch) rememberWrite(principal().tenant, r)
    if (notifies(actor))
      await tx.insert(outbox).values(batch.map((record) => ({ body: { record, actor, event } })))
  }
  return count
}
