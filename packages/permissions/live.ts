import { sql } from 'drizzle-orm'
import { isDeepStrictEqual } from 'node:util'
import { member } from './index'
import { authorize } from './policy'
import { rootDB, principal, type Principal } from '../db'
import { Problem } from '../core/service'

export async function reload(p: Principal) {
  const user = await member(p.id, p.tenant)
  if (!p.credential) return authorize(user)
  const [row] = await rootDB.execute(
    p.client
      ? sql`select restrictions,kinds,space,client,scopes from app_access where principal=${p.id} and tenant=${p.tenant} and binding=${p.credential} and not suspended
      and not exists(select from revoked_tokens where digest=${p.tokenDigest ?? null})`
      : sql`select restrictions from api_keys where id=${p.credential} and tenant=${p.tenant} and owner_id=${p.id} and not suspended and (expires is null or expires>now())
      and hash=coalesce(${p.tokenDigest ?? null},hash)`,
  )
  if (!row) throw new Problem('Authorization revoked', 403)
  return authorize({ ...user, ...row, credential: p.credential })
}
export async function revalidate() {
  const p = principal()
  const live = await reload(p)
  if (
    (p.tokenExpiry !== undefined && Date.now() >= p.tokenExpiry * 1000) ||
    live.bulk !== p.bulk ||
    live.role !== p.role ||
    !isDeepStrictEqual(live.policy, p.policy) ||
    !isDeepStrictEqual(live.recordScopes, p.recordScopes) ||
    !isDeepStrictEqual(live.recordIds, p.recordIds) ||
    !isDeepStrictEqual(live.interfaces, p.interfaces)
  )
    throw new Problem('Authorization changed; retry', 403)
}
