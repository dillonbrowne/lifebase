import { sql } from 'drizzle-orm'
import { governed, scope, useFeature, isFinancial } from '../contracts/features'
import type { Definition, Entry } from '../contracts'
import { mapped, readField } from '../contracts/productivity'
import { amount, refs, postings } from '../contracts/finance'
import { rootDB, principal, type Tx } from '../db'
import { canReadAllFields, requireAction } from '../permissions/policy'
import { requireLevel } from '../permissions'
import { Problem } from './service'

function special(action: 'finance.post' | 'codex.approve', kind: string) {
  requireAction(action, kind)
  if (principal().credential && !principal().policy)
    throw new Problem('Use an explicit permission profile', 403)
  if (!canReadAllFields(kind)) throw new Problem('Full record read access required', 403)
}
export async function validatePosting(
  tx: Tx,
  objects: Definition[],
  r: Entry,
  old?: Entry,
  imported?: Map<string, Entry>,
) {
  function role(kind?: string) {
    const object = objects.find((x) => x.slug === kind)
    const f = governed(object)
    return object && f ? scope(object, f) : undefined
  }
  const d = role(r.kind)
  const before = role(old?.kind)
  if (old && before?.instance?.type === 'standards' && readField(before, old, 'status') === 'Approved')
    special('codex.approve', before.slug)
  if (d?.instance?.type === 'standards' && readField(d, r, 'status') === 'Approved')
    special('codex.approve', d.slug)
  if (before && isFinancial(before) && old) {
    if (before.instance?.type === 'transactions' && readField(before, old, 'status') === 'Posted')
      throw new Problem('Posted transactions are immutable. Create a reversal instead.', 409)
    if (
      before.instance?.type === 'accounts' &&
      (r.trashed ||
        old.kind !== r.kind ||
        readField(before, old, 'opening_balance') !== readField(before, r, 'opening_balance'))
    ) {
      const [used] =
        await rootDB.execute(sql`select 1 from records r join object_types t on r.tenant=t.tenant and r.kind=t.slug
        where r.tenant=${principal().tenant} and lb_governance(t.value)->>'type'='transactions'
        and r.value->'data'->>(lb_governance(t.value)#>>'{fields,status}')='Posted'
        and (r.value->'data'->(lb_governance(t.value)#>>'{fields,account}') ? ${old.id} or r.value->'data'->(lb_governance(t.value)#>>'{fields,destination}') ? ${old.id}) limit 1`)
      if (used)
        throw new Problem(
          'Close this account instead. Its posted history requires the original opening balance.',
          409,
        )
    }
  }
  if (!d?.instance || !isFinancial(d)) return
  const field = (k: string) => readField(d, r, k)
  if (
    ['accounts', 'credit_cards'].includes(d.instance.type) &&
    field('last_four') &&
    !/^\d{4}$/.test(field('last_four'))
  )
    throw new Problem('Enter only the last four digits')
  if (d.instance.type === 'budgets' && field('start') && field('end') && field('end') < field('start'))
    throw new Problem('Budget ends before its start')
  if (d.instance.type !== 'transactions' || field('status') !== 'Posted') return
  special('finance.post', d.slug)
  if (
    r.trashed ||
    !field('date') ||
    !field('amount') ||
    !['Income', 'Expense', 'Transfer'].includes(field('type')) ||
    amount(field('amount')).units <= 0n
  )
    throw new Problem('Posting requires a date, type and positive amount')
  const accounts = useFeature(
    objects.find((x) => x.slug === d.fields.find((f) => f.key === mapped(d, 'account'))?.target),
    'accounts',
  )
  const source = refs(d, r, 'account'),
    dest = refs(d, r, 'destination')
  if (
    !accounts ||
    !canReadAllFields(accounts.slug) ||
    source.length !== 1 ||
    dest.length !== (field('type') === 'Transfer' ? 1 : 0) ||
    dest.includes(source[0] ?? '')
  )
    throw new Problem('Choose a valid account and a distinct destination for a transfer')
  const legs = postings(d, r).sort((a, b) => a.account.localeCompare(b.account))
  for (const leg of legs) {
    const restored = imported?.get(leg.account)
    const account =
      restored ??
      (
        await tx.execute<{ value: Entry }>(
          sql`select value from records where id=${leg.account} and kind=${accounts.slug} for share`,
        )
      )[0]?.value
    if (
      !account ||
      account.kind !== accounts.slug ||
      account.trashed ||
      (!restored && account.data[mapped(accounts, 'closed')])
    )
      throw new Problem('Account unavailable')
    if (!restored) await requireLevel(leg.account, 3, tx)
    const opening = readField(accounts, account, 'opening_balance')
    if (!opening || amount(opening).currency !== leg.currency)
      throw new Problem('The opening balance and posting must use the same currency')
  }
  const reverses = refs(d, r, 'reverses')
  if (!reverses.length) return
  if (reverses.length !== 1) throw new Problem('Reverse one transaction at a time')
  const restored = imported?.get(reverses[0] ?? '')
  const original =
    restored ??
    (
      await tx.execute<{ value: Entry }>(
        sql`select value from records where id=${reverses[0]} and kind=${d.slug} for update`,
      )
    )[0]?.value
  if (!original || original.kind !== d.slug || refs(d, original, 'reverses').length)
    throw new Problem('Select an original transaction')
  if (!restored) await requireLevel(original.id, 3, tx)
  const reversed = postings(d, original)
  if (
    legs.length !== reversed.length ||
    !legs.every((x) =>
      reversed.some((y) => x.currency === y.currency && x.account === y.account && x.units === -y.units),
    )
  )
    throw new Problem('A reversal must exactly offset the original posting')
  if (restored) return
  const [duplicate] =
    await tx.execute(sql`select 1 from records where tenant=${principal().tenant} and kind=${d.slug}
    and value->'data'->>${mapped(d, 'status')}::text='Posted' and value->'data'->${mapped(d, 'reverses')}::text ? ${original.id}`)
  if (duplicate) throw new Problem('This transaction has already been reversed', 409)
}
