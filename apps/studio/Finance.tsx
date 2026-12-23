import { Button, confirmAction } from '../../packages/ui'
import { type Entry } from '../../packages/contracts'
import { type Scoped, destination, useFeature } from '../../packages/contracts/features'
import { amount, formatAmount, postings, refs, reverseData } from '../../packages/contracts/finance'
import { mapped, readField } from '../../packages/contracts/productivity'
import { active, add, openRecord, run, update, useWorkspace } from './store'
import { useCapabilities } from './Capabilities'

export function Finance({ d, r, ready = true }: { d: Scoped; r: Entry; ready?: boolean }) {
  const w = useWorkspace()
  const can = useCapabilities()
  const source = d.instance?.type
  const direct =
    source === 'transactions'
      ? d
      : source === 'budgets'
        ? destination(w.objects, d, 'transactions')
        : undefined
  const accounts = source === 'accounts' ? d : destination(w.objects, direct ?? d, 'accounts')
  if (!accounts || !can.allow(accounts.slug, 'records.read') || !can.fullRead(accounts.slug)) return null
  const ledgers = direct
    ? [direct]
    : w.objects.flatMap((x) => {
        const ledger = useFeature(x, 'transactions')
        return ledger?.enabled && destination(w.objects, ledger, 'accounts')?.slug === accounts.slug
          ? [ledger]
          : []
      })
  const visible = ledgers.filter((x) => can.allow(x.slug, 'records.read') && can.fullRead(x.slug))
  const tx = visible[0]
  if (!tx) return null
  const rows = active(w, tx.slug)
  const field = (k: string) => readField(d, r, k)
  const data = (x: Entry, k: string) => readField(tx, x, k)
  if (source === 'transactions') {
    if (!can.allow(d.slug, 'finance.post')) return null
    if (field('status') !== 'Posted')
      return can.edit(r.id) && can.field(d.slug, mapped(d, 'status')) ? (
        <div className="row wrap my-3">
          <Button
            disabled={!ready}
            onClick={() =>
              run(
                confirmAction(
                  'Post this transaction?',
                  'Posted records cannot be edited or archived. To correct one, post a reversal.',
                  'Post',
                ).then(async (ok) => {
                  if (ok) await update(r, { data: { ...r.data, [mapped(d, 'status')]: 'Posted' } })
                }),
              )
            }
          >
            Post transaction
          </Button>
        </div>
      ) : null
    const reversal = rows.find(
      (x) => refs(tx, x, 'reverses').includes(r.id) && data(x, 'status') === 'Posted',
    )
    return (
      <div className="row wrap my-3">
        <small>Posted · Read only</small>
        {reversal ? (
          <Button variant="outline" onClick={() => openRecord(reversal.id)}>
            View reversal
          </Button>
        ) : (
          can.edit(r.id) &&
          can.createKind(d.slug) &&
          !refs(d, r, 'reverses').length && (
            <Button
              variant="outline"
              onClick={() =>
                run(
                  confirmAction(
                    'Reverse this transaction?',
                    'This creates an equal and opposite posting. The original stays in your history.',
                    'Reverse',
                  ).then(async (ok) => {
                    if (ok)
                      await add({
                        kind: r.kind,
                        title: ('Reversal · ' + r.title).slice(0, 300),
                        data: reverseData(d, r),
                      })
                  }),
                )
              }
            >
              Reverse transaction
            </Button>
          )
        )}
      </div>
    )
  }
  if (source === 'budgets' && field('limit')) {
    const { currency, units } = amount(field('limit'))
    let spent = 0n
    for (const row of rows) {
      if (
        data(row, 'status') !== 'Posted' ||
        data(row, 'type') === 'Transfer' ||
        (field('category') && field('category') !== data(row, 'category')) ||
        field('start') > data(row, 'date') ||
        (field('end') && field('end') < data(row, 'date'))
      )
        continue
      const value = amount(data(row, 'amount'))
      if (
        value.currency === currency &&
        (data(row, 'type') === 'Expense' || refs(tx, row, 'reverses').length)
      )
        spent += data(row, 'type') === 'Expense' ? value.units : -value.units
    }
    return (
      <div className="panel stack my-3">
        <small>Visible spending · {formatAmount(currency, spent)}</small>
        <strong>{formatAmount(currency, units - spent)} remaining</strong>
      </div>
    )
  }
  const account =
    source === 'accounts'
      ? r
      : active(w, accounts.slug).find((x) => refs(d, r, 'account').includes(x.id))
  const opening = account && readField(accounts, account, 'opening_balance')
  if (!opening || !account) return null
  const { currency, units } = amount(opening)
  const history = visible
    .flatMap((ledger) =>
      active(w, ledger.slug).flatMap((row) =>
        postings(ledger, row)
          .filter((x) => x.account === account.id && x.currency === currency)
          .map((x) => {
            return { row, units: x.units, date: readField(ledger, row, 'date') }
          }),
      ),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
  const balance = history.reduce((sum, x) => sum + x.units, units)
  const limit = field('credit_limit') ? amount(field('credit_limit')) : null
  return (
    <div className="panel stack my-3">
      <small>Balance from visible postings</small>
      <strong className="text-xl">{formatAmount(currency, balance)}</strong>
      {limit?.currency === currency && (
        <small>Available credit · {formatAmount(currency, limit.units + balance)}</small>
      )}
      {history.slice(0, 8).map((x) => (
        <div className="row wrap between" key={x.row.id}>
          <Button variant="ghost" onClick={() => openRecord(x.row.id)}>
            {x.row.title}
          </Button>
          <small>
            {x.date} · {formatAmount(currency, x.units)}
          </small>
        </div>
      ))}
    </div>
  )
}
