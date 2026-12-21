import { createReadStream, createWriteStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createCipheriv, createDecipheriv, randomBytes, type DecipherGCM } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { join } from 'node:path'
import {
  S3Client,
  ListObjectsV2Command,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { z } from 'zod'
import { snapshotName, type BackupSettings } from '../contracts/backups'
import { Problem } from '../core/service'

const fileList = z.object({ blobs: z.array(z.string().regex(/^[0-9a-f]{64}$/)) })
const manifest = 'manifest.json'
// The manifest is the commit marker. Every object is authenticated separately
// against its snapshot and relative path, including the manifest itself.
async function* encrypt(path: string, key: Buffer, object: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(object))
  yield iv
  for await (const part of createReadStream(path)) yield cipher.update(part)
  yield cipher.final()
  yield cipher.getAuthTag()
}
async function* decrypt(stream: AsyncIterable<Uint8Array>, key: Buffer, object: string) {
  let pending: Buffer = Buffer.alloc(0)
  let cipher: DecipherGCM | undefined
  for await (const chunk of stream) {
    pending = Buffer.concat([pending, chunk])
    if (!cipher && pending.length >= 12) {
      const gcm = createDecipheriv('aes-256-gcm', key, pending.subarray(0, 12))
      gcm.setAAD(Buffer.from(object))
      cipher = gcm
      pending = pending.subarray(12)
    }
    if (cipher && pending.length > 16) {
      yield cipher.update(pending.subarray(0, -16))
      pending = pending.subarray(-16)
    }
  }
  if (!cipher || pending.length !== 16) throw Error('Incomplete snapshot')
  cipher.setAuthTag(pending)
  yield cipher.final()
}
export class RemoteSnapshots {
  private readonly client: S3Client
  private readonly key: Buffer
  constructor(private readonly settings: BackupSettings) {
    const { endpoint, region, accessKey, secret, encryptionKey, bucket } = settings
    if (!bucket || !encryptionKey || !accessKey || !secret)
      throw new Problem('Incomplete S3 snapshot settings')
    this.key = Buffer.from(encryptionKey, 'hex')
    this.client = new S3Client({
      region,
      ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
      credentials: { accessKeyId: accessKey, secretAccessKey: secret },
      requestHandler: { connectionTimeout: 5000, socketTimeout: 30000 },
      maxAttempts: 3,
    })
  }
  close() {
    this.client.destroy()
  }
  private params(relative: string) {
    return { Bucket: this.settings.bucket, Key: this.settings.prefix + relative }
  }
  private async list(prefix: string, abortSignal?: AbortSignal) {
    const keys: string[] = []
    let token: string | undefined
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.settings.bucket,
          Prefix: this.settings.prefix + prefix,
          ContinuationToken: token,
        }),
        abortSignal ? { abortSignal } : undefined,
      )
      for (const item of page.Contents ?? [])
        if (item.Key) keys.push(item.Key.slice(this.settings.prefix.length))
      token = page.NextContinuationToken
    } while (token)
    return keys
  }
  async names(signal?: AbortSignal) {
    return (await this.list('lifebase-', signal))
      .flatMap((key) => {
        const [name] = key.split('/')
        return name && snapshotName.safeParse(name).success && key === `${name}/${manifest}`
          ? [name]
          : []
      })
      .sort((a, b) => b.localeCompare(a))
  }
  async test() {
    const options = { abortSignal: AbortSignal.timeout(15000) }
    await this.names(options.abortSignal)
    const probe = this.params(`.probe-${crypto.randomUUID()}`)
    const body = randomBytes(24)
    await this.client.send(new PutObjectCommand({ ...probe, Body: body }), options)
    try {
      const read = await this.client.send(new GetObjectCommand(probe), options)
      if (!read.Body || !body.equals(await read.Body.transformToByteArray()))
        throw Error('S3 read failed')
    } finally {
      await this.client.send(new DeleteObjectCommand(probe), { abortSignal: AbortSignal.timeout(5000) })
    }
  }
  async publish(name: string, path: string, blobs: string[]) {
    snapshotName.parse(name)
    for (const file of ['workspace.dump', ...blobs, manifest]) {
      const relative = `${name}/${file}`
      const upload = new Upload({
        client: this.client,
        queueSize: 2,
        partSize: 8 * 1024 * 1024,
        params: {
          ...this.params(relative),
          Body: Readable.from(encrypt(join(path, file), this.key, relative), { objectMode: false }),
        },
      })
      await upload.done()
    }
  }
  async hydrate(name: string, path: string) {
    snapshotName.parse(name)
    const get = async (file: string) => {
      const relative = `${name}/${file}`
      const { Body } = await this.client.send(new GetObjectCommand(this.params(relative)))
      if (!Body) throw Error('Missing snapshot object')
      await pipeline(
        decrypt(Body.transformToWebStream(), this.key, relative),
        createWriteStream(join(path, file), { flags: 'wx', mode: 0o600 }),
      )
    }
    await get(manifest)
    const { blobs } = fileList.parse(JSON.parse(await readFile(join(path, manifest), 'utf8')))
    for (const file of ['workspace.dump', ...blobs]) await get(file)
  }
  async remove(name: string) {
    snapshotName.parse(name)
    const files = await this.list(name + '/')
    for (const key of files.filter((k) =>
      /^(?:workspace\.dump|[0-9a-f]{64}|manifest\.json)$/.test(k.slice(name.length + 1)),
    ))
      await this.client.send(new DeleteObjectCommand(this.params(key)))
  }
}
