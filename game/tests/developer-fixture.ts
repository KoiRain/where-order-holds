// Test-only verifier: authoring suites use a real unlock, never the release password.
import { beforeAll, vi } from 'vitest'
import { switchRole } from '../src/save/fileStorage'
vi.mock('../src/save/file-rules.mjs', async importOriginal => ({
  ...await importOriginal<typeof import('../src/save/file-rules.mjs')>(),
  devSalt: 'test', devIterations: 1000, devVerifier: '12461d3e121e65a559bfa8ee84913fffc782d14c003d0503644da0436f0de47f',
}))
export function asDeveloper() {
  beforeAll(async () => {
    vi.stubGlobal('sessionStorage', { setItem() {}, removeItem() {} })
    if (!await switchRole('developer', 'fixture')) throw new Error('test author login failed')
  })
}
