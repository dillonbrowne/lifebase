import { Children, isValidElement, useState, type ComponentProps, type ReactNode } from 'react'
import { Select as S, Popover as P } from 'radix-ui'
import { Check, ChevronDown, CalendarDays, Upload } from 'lucide-react'
import { DayPicker } from 'react-day-picker'
import { Button, cn } from './index'

export function Action({ className, ...props }: ComponentProps<'button'>) {
  return <button type="button" className={cn('action', className)} {...props} />
}
export function TextLink(props: ComponentProps<'a'>) {
  return <a {...props} />
}
export function Disclosure(props: ComponentProps<'details'>) {
  return <details className="disclosure" {...props} />
}
export function DisclosureTitle({ children, ...props }: ComponentProps<'summary'>) {
  return (
    <summary {...props}>
      <ChevronDown size={15} />
      {children}
    </summary>
  )
}
export function DataTable(props: ComponentProps<'table'>) {
  return <table className="dataTable" {...props} />
}
export function Textarea(props: ComponentProps<'textarea'>) {
  return <textarea {...props} />
}
export function Input({ type = 'text', ...props }: ComponentProps<'input'>) {
  return <input type={type} {...props} />
}
export function Checkbox(props: Omit<ComponentProps<'input'>, 'type'>) {
  return <input className="checkbox" type="checkbox" {...props} />
}
export function FilePicker({
  hidden,
  multiple,
  disabled,
  children,
  ...props
}: Omit<ComponentProps<'input'>, 'type'>) {
  const input = <input type="file" multiple={multiple} disabled={disabled} hidden={hidden} {...props} />
  return hidden ? (
    input
  ) : (
    <span className="filePicker">
      {children ?? (
        <>
          <Upload size={16} />
          {multiple ? 'Choose files' : 'Choose file'}
        </>
      )}
      {input}
    </span>
  )
}
export function Form({ children, onSubmit, ...props }: ComponentProps<'form'>) {
  const [error, set] = useState('')
  return (
    <form
      {...props}
      noValidate
      onChangeCapture={() => set('')}
      onSubmit={(e) => {
        const invalid = e.currentTarget.querySelector<
          HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
        >(':invalid')
        if (invalid) {
          e.preventDefault()
          set(invalid.validationMessage || 'Check the required fields.')
          const trigger = invalid.parentElement?.querySelector<HTMLButtonElement>('[role=combobox]')
          ;(invalid.tagName === 'SELECT' && trigger ? trigger : invalid).focus()
          return
        }
        onSubmit?.(e)
      }}
    >
      {children}
      {error && (
        <span className="formError" role="alert">
          {error}
        </span>
      )}
    </form>
  )
}
type OptionProps = { value?: string; children: string }
export function Option({ children }: OptionProps) {
  return <>{children}</>
}
type SelectProps = {
  children: ReactNode
  name?: string
  disabled?: boolean | undefined
  required?: boolean
  className?: string
  'aria-label'?: string
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
}
export function Select({
  value,
  defaultValue,
  children,
  onValueChange,
  name,
  required,
  disabled,
  className,
  'aria-label': label,
}: SelectProps) {
  const options = Children.toArray(children).flatMap((child) =>
    isValidElement<OptionProps>(child)
      ? [{ value: child.props.value ?? child.props.children, label: child.props.children }]
      : [],
  )
  const [local, set] = useState(defaultValue ?? options[0]?.value ?? '')
  const selected = value ?? local
  const placeholder = options.find((o) => !o.value)?.label ?? 'Choose…'
  return (
    <S.Root
      name={name}
      required={required}
      disabled={disabled}
      value={selected}
      onValueChange={(next) => {
        const v = next === '\u0001' ? '' : next
        set(v)
        onValueChange?.(v)
      }}
    >
      <S.Trigger aria-label={label} className={cn('selectTrigger', className)}>
        <S.Value placeholder={placeholder} />
        <S.Icon>
          <ChevronDown size={15} />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content className="selectMenu" position="popper" sideOffset={5} collisionPadding={10}>
          <S.Viewport>
            {options.map((o) => (
              <S.Item key={o.value} value={o.value || '\u0001'} className="selectOption">
                <S.ItemText>{o.label}</S.ItemText>
                <S.ItemIndicator>
                  <Check size={15} />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  )
}
function dateString(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function DatePicker({
  value,
  onValueChange,
  name,
  time = false,
  label,
}: {
  value?: string
  onValueChange?: (v: string) => void
  name?: string
  time?: boolean
  label?: string
}) {
  const [draft, set] = useState(''),
    [open, toggle] = useState(false)
  const [today] = useState(() => new Date())
  const text = value ?? draft
  const date = text ? new Date(text.slice(0, 10) + 'T12:00:00') : undefined
  const clock = text.slice(11, 16) || '09:00'
  function commit(next: string) {
    set(next)
    onValueChange?.(next)
    toggle(false)
  }
  return (
    <P.Root open={open} onOpenChange={toggle}>
      {name && <input type="hidden" value={text} name={name} />}
      <P.Trigger className="selectTrigger dateTrigger" type="button">
        <CalendarDays size={16} />
        {label && <span className="sr-only">{label} </span>}
        <span>
          {date
            ? date.toLocaleDateString(undefined, { dateStyle: 'medium' }) + (time ? ' · ' + clock : '')
            : 'Set date'}
        </span>
      </P.Trigger>
      <P.Portal>
        <P.Content
          aria-label={label ?? 'Choose date'}
          className="dateMenu stack"
          sideOffset={5}
          collisionPadding={8}
        >
          <DayPicker
            mode="single"
            showOutsideDays
            captionLayout="label"
            labels={{
              labelDayButton: (d, mods) =>
                `${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}${mods['today'] ? ', today' : ''}${mods['selected'] ? ', selected' : ''}`,
            }}
            defaultMonth={date ?? today}
            selected={date}
            onSelect={(d) => {
              if (d) commit(dateString(d) + (time ? 'T' + clock : ''))
            }}
          />
          {time && (
            <div className="row">
              <Select
                aria-label="Hour"
                value={clock.slice(0, 2)}
                onValueChange={(v) =>
                  commit(`${text.slice(0, 10) || dateString(new Date())}T${v}:${clock.slice(3)}`)
                }
              >
                {Array.from({ length: 24 }, (_, i) => (
                  <Option key={i}>{String(i).padStart(2, '0')}</Option>
                ))}
              </Select>
              <Select
                aria-label="Minute"
                value={clock.slice(3)}
                onValueChange={(v) =>
                  commit(`${text.slice(0, 10) || dateString(new Date())}T${clock.slice(0, 2)}:${v}`)
                }
              >
                {Array.from({ length: 60 }, (_, i) => (
                  <Option key={i}>{String(i).padStart(2, '0')}</Option>
                ))}
              </Select>
            </div>
          )}
          <div className="row between">
            <Button variant="ghost" type="button" onClick={() => commit('')}>
              Clear
            </Button>
            <Button
              type="button"
              onClick={() => commit(dateString(new Date()) + (time ? 'T' + clock : ''))}
            >
              Today
            </Button>
          </div>
        </P.Content>
      </P.Portal>
    </P.Root>
  )
}
