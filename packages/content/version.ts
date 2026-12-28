// Calendar versions, YYYY.M.N. npm and Helm need three numbers without leading zeros.
const number = '(0|[1-9][0-9]*)'
export const versionPattern = new RegExp(
  `^(20[0-9]{2})\\.([1-9]|1[0-2])\\.${number}(?:-(alpha|beta|rc)\\.${number})?$`,
)

const stage = (parts: RegExpExecArray) => ['alpha', 'beta', 'rc', 'stable'].indexOf(parts[4] ?? 'stable')
const rank = (parts: RegExpExecArray) => [
  ...parts.slice(1, 4).map((n) => BigInt(n)),
  BigInt(stage(parts)),
  BigInt(parts[5] ?? 0),
]

// Update notices and release promotion must agree, including rc.10 vs rc.9.
export function newer(candidate: RegExpExecArray, installed: RegExpExecArray) {
  const next = rank(candidate)
  const prior = rank(installed)
  const index = next.findIndex((value, i) => value !== prior[i])
  const a = next[index],
    b = prior[index]
  return a !== undefined && b !== undefined && a > b
}

export function sameOrLaterStage(candidate: RegExpExecArray, installed: RegExpExecArray) {
  return stage(candidate) >= stage(installed)
}
