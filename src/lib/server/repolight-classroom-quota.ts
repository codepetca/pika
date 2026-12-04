import { createHmac } from 'node:crypto'
import type { RepoLightConnection } from './repolight-config'

export const repoLightClassroomQuotaHeader = 'x-repolight-pika-classroom-quota'

export function readRepoLightClassroomQuotaSecret(value = process.env.REPOLIGHT_PIKA_QUOTA_SECRET) {
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null
  const secret = Buffer.from(value, 'base64url')
  return secret.length === 32 && secret.toString('base64url') === value ? secret : null
}

/** Bind the entitlement to this exact operation and existing installation credential. */
export function signRepoLightClassroomQuota(connection: RepoLightConnection, secret: Buffer,
  idempotencyKey: string, requestFingerprint: string, accessEndsAt?: string | null, now = Date.now()) {
  const keyId = connection.apiKey.slice('rl_v2_'.length).split('.')[0]
  const seconds = Math.floor(now / 1000)
  const planExpiry = accessEndsAt ? Math.floor(Date.parse(accessEndsAt) / 1000) : Infinity
  const expiresAt = Math.min(seconds + 60, planExpiry)
  if (!Number.isFinite(expiresAt) || expiresAt <= seconds) return undefined
  const claims = ['pika-classroom-quota-v1', connection.workspaceRef, connection.installationRef,
    keyId, idempotencyKey, requestFingerprint, expiresAt]
  const signature = createHmac('sha256', secret).update(JSON.stringify(claims)).digest('hex')
  return `1.${expiresAt}.${signature}`
}
