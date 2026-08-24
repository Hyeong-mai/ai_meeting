import { promises as fs } from 'fs'
import { join } from 'path'
import { app, safeStorage } from 'electron'

/**
 * API 키 보관 (wiki/Decisions.md D-005, Principles §8).
 * Electron `safeStorage`(OS 암호화: Windows DPAPI / macOS Keychain / Linux libsecret)로 암호화해
 * userData/secrets.json 에 ciphertext(base64) 로 저장한다. **네이티브 모듈 불필요**(keytar 대체).
 * 값(plaintext)은 main 내부에서만 복호화하고 renderer 로 절대 돌려주지 않는다.
 * 암호화 불가 환경(리눅스 무-keyring 등)에서는 세션 메모리로 폴백(재시작 시 소멸, §5).
 */

function secretsFile(): string {
  return join(app.getPath('userData'), 'secrets.json')
}

const memoryFallback = new Map<string, string>()

async function readStore(): Promise<Record<string, string>> {
  try {
    return JSON.parse(await fs.readFile(secretsFile(), 'utf-8')) as Record<string, string>
  } catch {
    return {}
  }
}

async function writeStore(store: Record<string, string>): Promise<void> {
  await fs.writeFile(secretsFile(), JSON.stringify(store), 'utf-8')
}

/** @returns true=OS 암호화로 영속 저장 / false=암호화 불가 → 세션 메모리 폴백(재시작 시 소멸). UI 가 이 값으로 문구를 분기한다. */
export async function setSecret(provider: string, key: string): Promise<boolean> {
  if (safeStorage.isEncryptionAvailable()) {
    const store = await readStore()
    store[provider] = safeStorage.encryptString(key).toString('base64')
    await writeStore(store)
    return true
  }
  console.warn('[secrets] OS 암호화 불가 — 세션 메모리 폴백(재시작 시 소멸)')
  memoryFallback.set(provider, key)
  return false
}

export async function hasSecret(provider: string): Promise<boolean> {
  if (memoryFallback.has(provider)) return true
  const store = await readStore()
  return typeof store[provider] === 'string'
}

/** main 내부 전용 — renderer 로 노출 금지 */
export async function getSecret(provider: string): Promise<string | null> {
  if (memoryFallback.has(provider)) return memoryFallback.get(provider) ?? null
  if (!safeStorage.isEncryptionAvailable()) return null
  const store = await readStore()
  const enc = store[provider]
  if (!enc) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}

export async function deleteSecret(provider: string): Promise<void> {
  memoryFallback.delete(provider)
  const store = await readStore()
  if (provider in store) {
    delete store[provider]
    await writeStore(store)
  }
}
