import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Camera as CameraIcon, Flashlight, Image as ImageIcon } from 'lucide-react'
import { Button, FilePicker, keepAwake } from '../../packages/ui'

const formats = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'code_93',
  'qr_code',
  'data_matrix',
] as const
type Decode = (image: ImageBitmap | HTMLCanvasElement) => Promise<string | undefined>
let loading: Promise<Decode> | undefined
// iPhone browsers have no built-in reader. Serve the decoder from this site, never its default CDN.
function decoder() {
  loading ??= Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
    .then(([{ BarcodeDetector, prepareZXingModule }, wasm]) => {
      prepareZXingModule({
        overrides: {
          locateFile: (path: string, prefix: string) =>
            path.endsWith('.wasm') ? wasm.default : prefix + path,
        },
      })
      const detector = new BarcodeDetector({ formats: [...formats] })
      return async (image: ImageBitmap | HTMLCanvasElement) =>
        (await detector.detect(image)).find((x) => x.rawValue)?.rawValue
    })
    .catch((error: unknown) => {
      loading = undefined
      throw error
    })
  return loading
}
// Map the centered guide back to source pixels, accounting for object-fit: cover.
function crop(video: HTMLVideoElement, guide: HTMLSpanElement, canvas: HTMLCanvasElement) {
  const { videoWidth, videoHeight, clientWidth, clientHeight } = video
  if (!videoWidth || !videoHeight || !guide.clientWidth || !guide.clientHeight) return false
  const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight)
  const width = Math.floor(guide.clientWidth / scale)
  const height = Math.floor(guide.clientHeight / scale)
  canvas.width = width
  canvas.height = height
  canvas
    .getContext('2d', { willReadFrequently: true })
    ?.drawImage(
      video,
      (videoWidth - width) / 2,
      (videoHeight - height) / 2,
      width,
      height,
      0,
      0,
      width,
      height,
    )
  return true
}
function cameraProblem(error: unknown) {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError')
    return 'Camera access is off. Allow it in your browser settings, or take a photo of the barcode.'
  if (name === 'NotFoundError') return 'No camera found. Type the code or choose a photo.'
  return 'The camera could not start. Take a photo of the barcode instead.'
}

export function Scanner({ paused, onScan }: { paused: boolean; onScan: (text: string) => void }) {
  // Phones scan with the camera. Computers usually have a USB reader, so wait to be asked.
  const [on, turn] = useState(() => matchMedia('(pointer: coarse)').matches && !!navigator.mediaDevices)
  const [error, report] = useState('')
  const [torch, light] = useState<boolean>()
  const [reading, wait] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const guide = useRef<HTMLSpanElement>(null)
  const track = useRef<MediaStreamTrack | null>(null)
  const latest = useRef({ paused, onScan })
  useLayoutEffect(() => {
    latest.current = { paused, onScan }
  })
  useEffect(() => {
    if (!on) return
    let session = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let stream: MediaStream | undefined
    let release: (() => void) | undefined
    const canvas = document.createElement('canvas')
    const last = { text: '', seen: 0 }
    function stop() {
      session++
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      stream = undefined
      release?.()
      release = undefined
      track.current = null
      light(undefined)
    }
    async function start() {
      const current = ++session
      const active = () => current === session
      try {
        const next = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        })
        if (!active()) return next.getTracks().forEach((t) => t.stop())
        stream = next
        const element = video.current
        if (!element) return stop()
        element.srcObject = next
        await element.play()
        const decode = await decoder()
        if (!active()) return
        track.current = next.getVideoTracks()[0] ?? null
        const abilities = track.current?.getCapabilities?.()
        if (abilities && 'torch' in abilities && abilities.torch) light(false)
        report('')
        // Do not let the phone lock halfway through a shelf. Not every browser allows this.
        const letSleep = await keepAwake()
        if (!active()) return letSleep()
        release = letSleep
        const tick = async () => {
          if (!active()) return
          // While a result is open, keep the visible code from scanning again on return.
          if (latest.current.paused) last.seen = Date.now()
          // Safari can pause a hidden video, so resume it after a result closes.
          else if (element.paused) await element.play()
          else if (element.readyState >= 2 && guide.current && crop(element, guide.current, canvas)) {
            const text = await decode(canvas)
            if (!active()) return
            if (text) {
              const repeat = text === last.text && Date.now() - last.seen < 1500
              last.text = text
              last.seen = Date.now()
              if (!repeat && !latest.current.paused) {
                navigator.vibrate?.(40)
                latest.current.onScan(text)
              }
            }
          }
          timer = setTimeout(() => void tick().catch(failed), 150)
        }
        await tick()
      } catch (error) {
        if (active()) failed(error)
      }
    }
    function failed(error: unknown) {
      stop()
      report(cameraProblem(error))
      turn(false)
    }
    // Never leave the camera running behind another app or tab.
    const visibility = () => {
      stop()
      if (!document.hidden) void start()
    }
    document.addEventListener('visibilitychange', visibility)
    void start()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      stop()
    }
  }, [on])
  async function still(file: File) {
    wait(true)
    report('')
    try {
      const image = await createImageBitmap(file)
      const text = await (await decoder())(image).finally(() => image.close())
      if (text) onScan(text)
      else report('No barcode found. Move closer, avoid glare and try again.')
    } catch {
      report('This photo could not be read. Try a JPEG or PNG, or type the code.')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack scanner" hidden={paused}>
      {on && (
        <div className="viewfinder">
          <video ref={video} muted playsInline aria-label="Camera view" />
          <span ref={guide} aria-hidden />
          {torch !== undefined && (
            <Button
              type="button"
              variant="outline"
              aria-pressed={torch}
              onClick={() => {
                const constraint: MediaTrackConstraintSet & { torch: boolean } = { torch: !torch }
                void track.current
                  ?.applyConstraints({ advanced: [constraint] })
                  .then(() => light(!torch))
                  .catch(() => light(undefined))
              }}
            >
              <Flashlight />
              Light
            </Button>
          )}
        </div>
      )}
      {error && <small role="alert">{error}</small>}
      <div className="row wrap">
        {!on && !!navigator.mediaDevices && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              report('')
              turn(true)
            }}
          >
            <CameraIcon />
            Use camera
          </Button>
        )}
        <FilePicker
          hidden
          ref={picker}
          aria-label="Choose a barcode photo"
          accept="image/*"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void still(file)
          }}
        />
        <Button
          type="button"
          variant={on ? 'ghost' : 'outline'}
          disabled={reading}
          onClick={() => picker.current?.click()}
        >
          <ImageIcon />
          {reading ? 'Reading…' : 'Barcode photo'}
        </Button>
      </div>
      {!navigator.mediaDevices && <small>Live camera scanning needs an HTTPS address.</small>}
    </div>
  )
}
