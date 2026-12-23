import crypto from 'node:crypto'

export const ADMIN_COMMANDS = new Set(['fly', 'grant', 'spawn', 'nameplate', 'voice'])

function permissionsFromEnv() {
  const raw = process.env.ADMIN_PERMISSIONS ?? 'admin:fly,admin:grant,admin:spawn,admin:nameplate,admin:voice,admin:ai'
  return new Set(raw.split(',').map(value => value.trim()).filter(Boolean))
}

function sameSecret(a, b) {
  if (!a || !b) return false
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

export function adminConfigured() {
  return Boolean(process.env.ADMIN_ACCESS_TOKEN)
}

export function getAdminContext(req) {
  const token = req.headers['x-admin-token']
  const supplied = Array.isArray(token) ? token[0] : token
  const valid = typeof supplied === 'string' && sameSecret(supplied, process.env.ADMIN_ACCESS_TOKEN)
  const permissions = permissionsFromEnv()
  return {
    valid,
    permissions,
    can: permission => valid && (permissions.has('admin:all') || permissions.has(permission)),
  }
}

export function requireAdmin(req, permission) {
  const context = getAdminContext(req)
  if (!context.valid) return { ok: false, status: 401, error: 'admin_auth_required' }
  if (permission && !context.can(permission)) return { ok: false, status: 403, error: 'admin_permission_denied' }
  return { ok: true, context }
}

export function sanitizeCommand(value) {
  return typeof value === 'string' && ADMIN_COMMANDS.has(value) ? value : null
}
