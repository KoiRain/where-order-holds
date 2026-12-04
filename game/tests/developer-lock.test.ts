import { expect, it, vi } from 'vitest'
import './developer-fixture'
import { deriveProof, validProof } from '../src/save/developerLock'
import { devVerifier } from '../src/save/file-rules.mjs'
import { getRole, switchRole } from '../src/save/fileStorage'

it('starts locked; only the configured password unlocks, not the public verifier', async () => {
  vi.stubGlobal('sessionStorage', { setItem: vi.fn(), removeItem: vi.fn() })
  expect(getRole()).toBe('player')
  await expect(switchRole('developer', 'wrong')).rejects.toThrow()
  expect(getRole()).toBe('player')
  expect(await validProof(devVerifier)).toBe(false)
  expect(await validProof(await deriveProof('fixture'))).toBe(true)
  expect(await switchRole('developer', 'fixture')).toBe(true)
  expect(getRole()).toBe('developer')
  expect(await switchRole('player')).toBe(true)
  expect(getRole()).toBe('player')
  expect(sessionStorage.removeItem).toHaveBeenCalled()
})
