export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="row wordmark">
      <span className="brandMark">
        <img src="/mark.svg" alt={compact ? 'Lifebase' : ''} width={32} height={32} />
      </span>
      {!compact && 'Lifebase'}
    </span>
  )
}
