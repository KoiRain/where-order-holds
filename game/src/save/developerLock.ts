import { devIterations, devSalt, devVerifier } from './file-rules.mjs'

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('')
const utf8 = new TextEncoder()
export async function deriveProof(password: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8.encode(devSalt), iterations: devIterations }, key, 256))
}
export async function validProof(value: string): Promise<boolean> {
  return /^[a-f0-9]{64}$/.test(value) && hex(await crypto.subtle.digest('SHA-256', utf8.encode(value))) === devVerifier
}
