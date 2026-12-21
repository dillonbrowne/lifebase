// No application imports, credentials or database access. One fresh WASM
// runtime per connection. Only serialized strings cross the guest boundary.
import { createServer } from 'node:net'
import { unlink } from 'node:fs/promises'
import { getQuickJS } from 'quickjs-emscripten'

const engine = await getQuickJS()
const socketPath = process.env.LIFEBASE_SANDBOX || '/run/lifebase/code.sock'
await unlink(socketPath).catch((err) => {
  if (err.code !== 'ENOENT') throw err
})
const server = createServer((socket) => {
  const vm = engine.newContext()
  const until = Date.now() + 10000
  vm.runtime.setMemoryLimit(64 * 1024 * 1024)
  vm.runtime.setMaxStackSize(512 * 1024)
  vm.runtime.setInterruptHandler(() => Date.now() > until)
  const timeout = setTimeout(() => socket.destroy(), 10000)
  const queue = []
  let calls = 0,
    started = false,
    finished = false,
    buffer = ''
  function bridge(name, fn) {
    const handle = vm.newFunction(name, fn)
    vm.setProp(vm.global, name, handle)
    handle.dispose()
  }
  bridge('rpc', (value) => {
    if (vm.typeof(value) !== 'string' || ++calls > 50) throw Error('Invalid call')
    const line = vm.getString(value)
    if (Buffer.byteLength(line) > 262144) throw Error('RPC too large')
    const promise = vm.newPromise()
    queue.push(promise)
    socket.write(JSON.stringify({ call: JSON.parse(line) }) + '\n')
    return promise.handle
  })
  bridge('done', (value) => {
    if (vm.typeof(value) !== 'string' || finished || queue.length) throw Error('Await all operations')
    const line = vm.getString(value)
    if (Buffer.byteLength(line) > 262144) throw Error('Output too large')
    finished = true
    socket.end(JSON.stringify({ result: JSON.parse(line) }) + '\n')
  })
  bridge('failed', () => {
    socket.destroy()
  })
  function pump() {
    const jobs = vm.runtime.executePendingJobs()
    if (jobs.error) {
      jobs.error.dispose()
      throw Error('Execution failed')
    }
    if (!finished && !queue.length) socket.destroy()
  }
  socket.setEncoding('utf8')
  socket.on('data', (chunk) => {
    try {
      buffer += chunk
      if (buffer.length > 2200000) throw Error('Input too large')
      while (buffer.includes('\n') && !finished) {
        const line = buffer.slice(0, buffer.indexOf('\n'))
        buffer = buffer.slice(line.length + 1)
        if (!started) {
          started = true
          const { code, names } = JSON.parse(line)
          const result = vm.evalCode(`
            const lifebase=Object.create(null);
            for(const name of ${JSON.stringify(names)}){
              const [group,method]=name.split('.');
              lifebase[group]??=Object.create(null);
              lifebase[group][method]=async (input={})=>JSON.parse(await rpc(JSON.stringify({name,input})));
            }
            Promise.resolve().then(()=>(${code}\n)()).then(v=>done(JSON.stringify(v??null))).catch(failed)
          `)
          if (result.error) {
            result.error.dispose()
            throw Error('Execution failed')
          }
          result.value.dispose()
        } else {
          const next = queue.shift()
          if (!next) throw Error('Unexpected response')
          const value = vm.newString(line)
          next.resolve(value)
          value.dispose()
          next.dispose()
        }
        pump()
      }
    } catch {
      socket.destroy()
    }
  })
  socket.on('error', () => socket.destroy())
  socket.on('close', () => {
    clearTimeout(timeout)
    for (const item of queue) item.dispose()
    vm.dispose()
  })
})
server.maxConnections = 6
process.umask(0o077)
server.listen(socketPath, () => console.log('Sandbox listening on', socketPath))
