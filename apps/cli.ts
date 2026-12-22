// SPDX-License-Identifier: AGPL-3.0-only
import { Lifebase } from '../packages/sdk'
import { create, patch, definition } from '../packages/contracts'
const api = new Lifebase(
  `${(process.env['LIFEBASE_URL'] ?? 'http://127.0.0.1:4310').replace(/\/+$/, '')}/api/v1`,
  process.env['LIFEBASE_TOKEN'],
)
const [command, arg = '', input = ''] = process.argv.slice(2)
async function run() {
  switch (command) {
    case 'objects':
      return api.objects()
    case 'get':
      return api.get(arg)
    case 'create':
      return api.create(create.parse(JSON.parse(arg)))
    case 'define':
      return api.define(definition.parse(JSON.parse(arg)))
    case 'update':
      return api.update(arg, patch.parse(JSON.parse(input)))
    case 'search':
      return api.search(arg)
    case 'ask':
      return api.ask(arg)
    case 'export':
      return api.workspace()
    default:
      return 'lifebase objects | get ID | create JSON | update ID JSON | define JSON | search TEXT | ask TEXT | export'
  }
}
console.log(JSON.stringify(await run(), null, 2))
