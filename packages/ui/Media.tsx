import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Camera, ImagePlus } from 'lucide-react'
import { photoTypes } from '../contracts/inventory'
import { Action, Button, FilePicker, Input, TextLink } from './index'

export function Progress({ value }: { value: number }) {
  return (
    <span className="row recordProgress">
      <span className="track">
        <span style={{ width: `${value}%` }} />
      </span>
      {value}%
    </span>
  )
}
export function Rating({
  label,
  value,
  set,
}: {
  label: string
  value: number | undefined
  set?: (value: number | '') => void
}) {
  if (!set)
    return (
      <span aria-label={`${value ?? 0} out of 5`}>
        {'★'.repeat(value ?? 0)}
        {'☆'.repeat(5 - (value ?? 0))}
      </span>
    )
  return (
    <div className="rating row" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Action key={n} aria-pressed={value === n} aria-label={`${n} of 5`} onClick={() => set(n)}>
          {n <= (value ?? 0) ? '★' : '☆'}
        </Action>
      ))}
      <Input
        type="number"
        min={0}
        max={5}
        step={1}
        aria-label={label}
        value={value ?? ''}
        onChange={(e) => set(e.target.value === '' ? '' : e.target.valueAsNumber)}
      />
    </div>
  )
}
export type MediaShape = 'avatar' | 'landscape' | 'product' | 'file'
const images = photoTypes.join(',')
export function MediaPicker({
  shape,
  label,
  src,
  upload,
  set,
  pending,
  inline = false,
  attached = false,
}: {
  shape: MediaShape
  label: string
  src?: string | undefined
  upload: (file: File) => Promise<string>
  set: (url: string) => void
  pending?: ((busy: boolean) => void) | undefined
  inline?: boolean
  attached?: boolean
}) {
  const photo = shape !== 'file'
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const latest = useRef(set)
  const inFlight = useRef(false)
  useLayoutEffect(() => {
    latest.current = set
  })
  useEffect(
    () => () => {
      if (inFlight.current) {
        inFlight.current = false
        pending?.(false)
      }
    },
    [pending],
  )
  async function choose(file?: File) {
    if (!file || inFlight.current) return
    if (photo && !photoTypes.some((type) => type === file.type)) {
      report('Choose a JPEG, PNG or WebP image.')
      return
    }
    inFlight.current = true
    wait(true)
    pending?.(true)
    report('')
    try {
      const url = await upload(file)
      if (inFlight.current) latest.current(url)
    } catch {
      if (inFlight.current) report('Upload failed. Check the file and try again.')
    } finally {
      if (inFlight.current) {
        inFlight.current = false
        wait(false)
        pending?.(false)
      }
    }
  }
  const input = (el: HTMLInputElement) => {
    void choose(el.files?.[0])
    el.value = ''
  }
  return (
    <div
      className={`mediaPicker${inline ? ' compactMedia' : ''}`}
      data-shape={shape}
      aria-busy={busy}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        void choose(e.dataTransfer.files[0])
      }}
    >
      {src && (photo ? <img src={src} alt={label} /> : <TextLink href={src}>Download {label}</TextLink>)}
      <div className="row wrap">
        <FilePicker
          hidden
          ref={picker}
          aria-label={`Upload ${label}`}
          accept={photo ? images : undefined}
          onChange={(e) => input(e.currentTarget)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          {photo && !inline && <ImagePlus />}
          {busy ? 'Uploading…' : attached ? 'Replace' : photo ? 'Add photo' : 'Choose file'}
        </Button>
        {photo && !inline && (
          <>
            <FilePicker
              ref={camera}
              hidden
              aria-label={`Capture ${label}`}
              accept={images}
              capture="environment"
              onChange={(e) => input(e.currentTarget)}
            />
            <Button
              className="cameraAction"
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => camera.current?.click()}
            >
              <Camera />
              Camera
            </Button>
          </>
        )}
        {attached && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              report('')
              set('')
            }}
          >
            Remove
          </Button>
        )}
      </div>
      {!inline && photo && !attached && <small>Drop a JPEG, PNG or WebP here</small>}
      {error && <small role="alert">{error}</small>}
    </div>
  )
}
