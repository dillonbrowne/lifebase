import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button, FilePicker } from '../../packages/ui'
import { useCapabilities } from './Capabilities'
import { api, run, useStatus } from './store'

/** Re-encoding drops location and camera metadata and keeps the upload small. */
async function shrink(file: File) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw Error('Choose a JPEG, PNG or WebP photo.')
  })
  const canvas = document.createElement('canvas')
  try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw Error('This browser could not prepare the photo.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    image.close()
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!blob) throw Error('This browser could not prepare the photo.')
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' })
}
type Photo = { file: File; url: string }
export function usePhoto() {
  const [photo, set] = useState<Photo>()
  const uploaded = useRef<Photo | null>(null)
  const selection = useRef(0)
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url)
    },
    [photo],
  )
  useEffect(
    () => () => {
      selection.current++
    },
    [],
  )
  return {
    photo,
    clear: () => {
      selection.current++
      set(undefined)
    },
    choose: async (file: File) => {
      const id = ++selection.current
      const small = await shrink(file)
      if (selection.current === id) set({ file: small, url: URL.createObjectURL(small) })
    },
    // Upload only when the item is saved, and only once if saving is retried.
    upload: async () => {
      if (!photo) return undefined
      if (uploaded.current?.file !== photo.file)
        uploaded.current = { file: photo.file, url: await api.upload(photo.file) }
      return uploaded.current.url
    },
  }
}
export function PhotoButtons({
  photo,
  choose,
  disabled,
}: {
  photo: Photo | undefined
  choose: (file: File) => Promise<void>
  disabled: boolean
}) {
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  const pick = (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (file && !disabled) run(choose(file))
  }
  return (
    <div className="stack">
      {photo && <img className="inventoryPhoto" src={photo.url} alt="Selected" />}
      <div className="row wrap">
        <FilePicker
          hidden
          ref={camera}
          aria-label="Take a photo"
          accept="image/*"
          capture="environment"
          onChange={(e) => pick(e.currentTarget)}
        />
        <FilePicker
          hidden
          ref={library}
          aria-label="Choose a photo"
          accept="image/*"
          onChange={(e) => pick(e.currentTarget)}
        />
        <Button
          type="button"
          className="takePhoto"
          variant="outline"
          disabled={disabled}
          onClick={() => camera.current?.click()}
        >
          Take photo
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => library.current?.click()}
        >
          {photo ? 'Replace photo' : 'Choose photo'}
        </Button>
      </div>
    </div>
  )
}
export function ReadButton({
  photo,
  busy,
  read,
  children,
}: {
  photo: Photo | undefined
  busy: boolean
  read: () => void
  children: string
}) {
  const can = useCapabilities()
  const status = useStatus()
  if (!can.global('ai.ask') || !status) return null
  if (!status.vision)
    return <small>To fill this in with AI, choose a photo model in Settings → AI & search.</small>
  if (!photo) return null
  return (
    <div className="stack readPhoto">
      <Button type="button" disabled={busy} onClick={read}>
        <Sparkles />
        {busy ? 'Reading photo…' : children}
      </Button>
      <small>Sends this photo to {status.vision}. Review the result before saving.</small>
    </div>
  )
}
