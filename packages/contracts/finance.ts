import { money } from './structured'
import { mapped, readField } from './productivity'
import type { Entry, Definition } from './index'

export function precision(currency: string) {
  return (
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  )
}
export function amount(text: string) {
  const parsed = money.parse(text)
  const currency = parsed.slice(0, 3)
  const [whole, decimal = ''] = parsed.slice(4).replace('-', '').split('.')
  const units = BigInt(whole + decimal.padEnd(precision(currency), '0')) * (parsed[4] === '-' ? -1n : 1n)
  return { currency, units }
}
export function formatAmount(currency: string, units: bigint) {
  const digits = precision(currency)
  const raw = String(units < 0n ? -units : units).padStart(digits + 1, '0')
  return `${currency} ${units < 0n ? '-' : ''}${digits ? raw.slice(0, -digits) + '.' + raw.slice(-digits) : raw}`
}
export function refs(d: Definition, r: Entry, k: string) {
  const value = r.data[mapped(d, k)]
  return Array.isArray(value) ? value : []
}
export function postings(d: Definition, r: Entry) {
  if (r.trashed || readField(d, r, 'status') !== 'Posted') return []
  const type = readField(d, r, 'type')
  const [account] = refs(d, r, 'account'),
    [destination] = refs(d, r, 'destination')
  const { currency, units } = amount(readField(d, r, 'amount'))
  const legs = []
  if (account) legs.push({ account, currency, units: type === 'Income' ? units : -units })
  if (type === 'Transfer' && destination) legs.push({ account: destination, currency, units })
  return legs
}
export function reverseData(d: Definition, r: Entry): Entry['data'] {
  const type = readField(d, r, 'type')
  const data = { ...r.data, [mapped(d, 'reverses')]: [r.id] }
  if (type === 'Transfer') {
    data[mapped(d, 'account')] = refs(d, r, 'destination')
    data[mapped(d, 'destination')] = refs(d, r, 'account')
  } else data[mapped(d, 'type')] = type === 'Income' ? 'Expense' : 'Income'
  return data
}
