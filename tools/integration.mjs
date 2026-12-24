import { execFileSync } from 'node:child_process'
if (!process.env.TEST_DATABASE_URL)
  throw Error('Set TEST_DATABASE_URL to a dedicated *_integration database')
execFileSync('pnpm', ['test', 'tests/api.test.ts', 'tests/sessions.test.ts'], { stdio: 'inherit' })
// A rollback changes the whole workspace, so it cannot share the database with other tests.
execFileSync('pnpm', ['test', 'tests/snapshots.test.ts'], { stdio: 'inherit' })
execFileSync(process.execPath, ['--import', 'tsx', 'tests/finance-ai.mjs'], { stdio: 'inherit' })
execFileSync(process.execPath, ['--import', 'tsx', 'tests/recovery-storage.mjs'], { stdio: 'inherit' })
