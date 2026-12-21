import { sendNotification, WebPushError, type PushSubscription } from 'web-push'
import { sql } from 'drizzle-orm'
import { rootDB, scoped, db } from '../db'
import { member } from '../permissions'
import { authorize } from '../permissions/policy'
import { meter } from '../observability'
import { Problem } from '../core/service'

const {
  LIFEBASE_PUSH_PUBLIC: publicKey,
  LIFEBASE_PUSH_PRIVATE: privateKey,
  LIFEBASE_PUSH_SUBJECT: subject,
} = process.env
export const vapid = publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null
const delivered = meter.createCounter('lifebase.push.deliveries')
type Target = {
  endpoint: string
  keys: PushSubscription['keys']
  id: string
  tenant: string
  principal: string
  include_native: boolean
}

// The push service receives no message text, identifiers or destinations.
// Claim due notices in the recipient's current RLS scope before sending.
export async function deliverReminders(
  send: (target: PushSubscription) => Promise<unknown> = (target) =>
    sendNotification(target, null, { vapidDetails: vapid ?? undefined, TTL: 300, timeout: 8000 }),
) {
  const targets = await rootDB.execute<Target>(sql`select t.* from push_targets t
    where not exists(select from sync_policy p where t.tenant=p.tenant and not p.enabled)
    and exists(select from notices where recipient=t.principal and tenant=t.tenant and not seen
    and created between greatest(t.created,now()-interval '1 hour') and now() and message='Reminder')`)
  for (const target of targets) {
    const { principal, tenant, id } = target
    try {
      const p = await authorize(await member(principal, tenant))
      const claimed = await scoped(p, () =>
        db.execute(sql`insert into push_sent(target,notice,due)
        select t.id,n.id,n.created from notices n join records r on r.id=n.record join push_targets t on t.id=${id}
        where n.message='Reminder' and not n.seen and n.created between greatest(t.created,now()-interval '1 hour') and now()
        and r.value->>'trashed'='false' and (t.include_native or not exists(
          select from sync_connections c join sync_devices d on c.device=d.id where c.protocol='personal' and c.kind=r.kind
          and not c.suspended and not d.suspended and c.last_success>now()-interval '7 days' and (c.expires is null or c.expires>now())
          and (c.folder is null or c.folder=coalesce(r.value->>'folderPath',''))))
        on conflict do nothing returning notice,due`),
      )
      if (!claimed.length) continue
      try {
        await send({ endpoint: target.endpoint, keys: target.keys })
        delivered.add(1, { outcome: 'success' })
      } catch (e) {
        delivered.add(1, { outcome: 'failure' })
        if (e instanceof WebPushError && [404, 410].includes(e.statusCode))
          await rootDB.execute(sql`delete from push_targets where id=${id}`)
        else
          for (const row of claimed)
            await rootDB.execute(
              sql`delete from push_sent where target=${id} and notice=${row['notice']} and due=${row['due']}`,
            )
      }
    } catch (e) {
      if (!(e instanceof Problem && e.status === 403)) throw e
    }
  }
}
