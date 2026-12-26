import { Dialog as D, DropdownMenu as M, Slot, Tooltip as T } from 'radix-ui'
import { X } from 'lucide-react'
import { useRef, type ComponentProps, type ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { confirmAction } from './prompts'
import { slideAway, useDragAway } from './drag'
import { useLayer } from './layers'
import { useCompact } from './viewport'
export * from './controls'
export * from './prompts'
export * from './resize'
export * from './SearchPicker'
export * from './Media'
export * from './wake'
export * from './viewport'
export * from './layers'
export * from './drag'
export const cn = (...args: ClassValue[]) => twMerge(clsx(args))
// Adapted from shadcn/ui New York primitives, shared by modules and Studio.
const variants = cva(
  'btn inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0',
  {
    variants: {
      variant: { default: 'primary', outline: 'outlineBtn', ghost: 'ghost', destructive: 'danger' },
      size: { default: 'h-9 px-3.5', sm: 'h-8 px-2.5', icon: 'size-8' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)
export function Button({
  variant,
  size,
  asChild,
  className,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof variants> & { asChild?: boolean }) {
  const C = asChild ? Slot.Root : 'button'
  return <C className={cn(variants({ variant, size }), className)} {...props} />
}
export function IconButton({ title, children, ...props }: ComponentProps<'button'>) {
  return (
    <Button type="button" title={title} aria-label={title} variant="ghost" size="icon" {...props}>
      {children}
    </Button>
  )
}
export function Dialog({
  title,
  close,
  children,
  wide = false,
  guard = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  /** Ask before a stray tap, swipe or Back throws away what was typed. */
  guard?: boolean
}) {
  const sheet = useRef<HTMLDivElement>(null)
  const edited = useRef(false)
  const leaving = useRef(false)
  const compact = useCompact()
  async function leave() {
    if (leaving.current) return
    leaving.current = true
    const el = sheet.current
    const unsaved = guard && (edited.current || !!el?.querySelector('[data-unsaved]'))
    if (unsaved && el) el.style.translate = ''
    if (
      !unsaved ||
      (await confirmAction('Discard changes?', 'What you entered here will be lost.', 'Discard'))
    ) {
      if (compact) {
        el?.previousElementSibling?.animate({ opacity: 0 }, { duration: 190, fill: 'forwards' })
        await slideAway(el, '0 100%', close)
      } else close()
    }
    leaving.current = false
  }
  useLayer(true, () => void leave())
  useDragAway(sheet, compact, 'down', () => void leave())
  return (
    <D.Root
      open
      onOpenChange={(open) => {
        if (!open) void leave()
      }}
    >
      <D.Portal>
        <D.Overlay className="overlay" />
        <D.Content
          ref={sheet}
          className={cn('modal', wide && 'wide')}
          aria-describedby={undefined}
          onInteractOutside={(e) => {
            const { target } = e.detail.originalEvent
            // Messages sit above the dialog. Using one must not close it.
            if (target instanceof Element && target.closest('[data-sonner-toaster]')) e.preventDefault()
          }}
          onInput={() => {
            edited.current = true
          }}
          onSubmit={() => {
            edited.current = false
          }}
        >
          <div className="row between dialogHead">
            <D.Title>{title}</D.Title>
            <D.Close asChild>
              <IconButton title="Close">
                <X />
              </IconButton>
            </D.Close>
          </div>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
export function HintGroup({ children }: { children: ReactNode }) {
  return (
    <T.Provider delayDuration={280} skipDelayDuration={450}>
      {children}
    </T.Provider>
  )
}
export function Hint({ label, children }: { label?: string | undefined; children: ReactNode }) {
  if (!label) return children
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content className="hint" side="right" sideOffset={11} collisionPadding={8}>
          {label}
        </T.Content>
      </T.Portal>
    </T.Root>
  )
}
export function Menu({
  trigger,
  children,
  align = 'end',
  side = 'bottom',
  hint,
  label = hint,
}: {
  trigger: ReactNode
  children: ReactNode
  align?: 'start' | 'end'
  side?: 'right' | 'bottom'
  hint?: string | undefined
  label?: string
}) {
  const content = (
    <M.Content
      className="menu"
      side={side}
      align={align}
      sideOffset={side === 'right' ? 10 : 5}
      collisionPadding={10}
    >
      {children}
    </M.Content>
  )
  return (
    <M.Root modal={false}>
      <Hint label={hint}>
        <M.Trigger asChild>{trigger}</M.Trigger>
      </Hint>
      <M.Portal>{label ? <nav aria-label={label}>{content}</nav> : content}</M.Portal>
    </M.Root>
  )
}
export function Item({
  children,
  onClick,
  current,
}: {
  children: ReactNode
  onClick: () => void
  current?: boolean
}) {
  return (
    <M.Item aria-current={current ? 'page' : undefined} onSelect={onClick}>
      {children}
    </M.Item>
  )
}
