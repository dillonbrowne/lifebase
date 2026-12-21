export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="row wordmark">
      <img src="/mark.svg" alt={compact ? 'Lifebase' : ''} width={32} height={32} />
      {!compact && 'Lifebase'}
    </span>
  )
}
