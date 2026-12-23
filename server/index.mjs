import { createReadStream, existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adminConfigured, getAdminContext, requireAdmin, sanitizeCommand } from './rbac.mjs'
import { createMultiplayerServer } from './multiplayer.mjs'

const root = resolve(join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist'))
const port = Number(process.env.PORT ?? 10000)
const host = process.env.HOST ?? '0.0.0.0'
const bodyLimit = 32 * 1024
let multiplayer

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg', '.hdr': 'application/octet-stream',
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

function sendText(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(body)
}

async function readJson(req) {
  let total = 0
  const chunks = []
  for await (const chunk of req) {
    total += chunk.length
    if (total > bodyLimit) throw new Error('request_too_large')
    chunks.push(chunk)
  }
  if (!total) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function safeKind(value) {
  return value === 'map' || value === 'character' || value === 'vehicle' ? value : null
}

function fallbackRecipe(kind, prompt) {
  let seed = 23
  for (const char of prompt) seed = (seed * 31 + char.charCodeAt(0)) | 0
  const labels = { map: '대형 맵', character: '캐릭터', vehicle: '차량' }
  return {
    kind,
    title: `${labels[kind]} AI 설계안`,
    summary: prompt.slice(0, 140),
    seed: Math.abs(seed),
    scale: /대형|넓|large/i.test(prompt) ? 1.35 : 1,
    density: /도시|항구|산업|city|port/i.test(prompt) ? 1.3 : .9,
    accent: kind === 'vehicle' ? '#d8893f' : kind === 'character' ? '#c85c48' : '#6685a3',
  }
}

function normalizeRecipe(kind, prompt, value) {
  const fallback = fallbackRecipe(kind, prompt)
  if (!value || typeof value !== 'object') return fallback
  const source = value
  const scale = Number(source.scale)
  const density = Number(source.density)
  const seed = Number(source.seed)
  return {
    ...fallback,
    title: typeof source.title === 'string' ? source.title.slice(0, 80) : fallback.title,
    summary: typeof source.summary === 'string' ? source.summary.slice(0, 180) : fallback.summary,
    seed: Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) : fallback.seed,
    scale: Number.isFinite(scale) ? Math.max(.7, Math.min(1.6, scale)) : fallback.scale,
    density: Number.isFinite(density) ? Math.max(.55, Math.min(1.5, density)) : fallback.density,
    accent: typeof source.accent === 'string' && /^#[0-9a-f]{6}$/i.test(source.accent) ? source.accent : fallback.accent,
  }
}

async function generateRecipe(kind, prompt) {
  const key = process.env.AI_API_KEY ?? process.env.OPENAI_API_KEY
  const base = (process.env.AI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '')
  const model = process.env.AI_MODEL ?? 'gpt-4o-mini'
  if (!key) return { recipe: fallbackRecipe(kind, prompt), provider: 'local-fallback' }
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: .55,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You design a safe, family-friendly browser game 3D asset preview. Return JSON only with title, summary, seed, scale, density, accent. Use Korean for title and summary. scale must be 0.7-1.6, density 0.55-1.5, accent must be a hex color.' },
          { role: 'user', content: `Asset kind: ${kind}\nKorean prompt: ${prompt}` },
        ],
      }),
      signal: AbortSignal.timeout(18_000),
    })
    if (!response.ok) throw new Error(`ai_provider_${response.status}`)
    const payload = await response.json()
    const content = payload?.choices?.[0]?.message?.content
    let parsed = {}
    if (typeof content === 'string') parsed = JSON.parse(content)
    return { recipe: normalizeRecipe(kind, prompt, parsed), provider: model }
  } catch {
    return { recipe: fallbackRecipe(kind, prompt), provider: 'local-fallback' }
  }
}

async function handleApi(req, res, pathname) {
  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, service: 'riftforge-render', adminConfigured: adminConfigured(), aiConfigured: Boolean(process.env.AI_API_KEY || process.env.OPENAI_API_KEY) })
  }
  if (pathname === '/api/multiplayer/status' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      mode: 'websocket-rooms',
      transport: 'ws',
      rooms: 'in-memory',
      ...(multiplayer?.stats?.() ?? { activeRooms: 0, connectedPlayers: 0, maxPlayers: 16, tickMs: 50 }),
      message: 'WebSocket 방 서버가 활성화되어 있습니다. 방과 위치 스냅샷은 서버 메모리에 유지됩니다.',
    })
  }
  if (pathname === '/api/admin/session' && req.method === 'GET') {
    const auth = requireAdmin(req)
    if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error })
    return sendJson(res, 200, { ok: true, permissions: [...auth.context.permissions] })
  }
  if (pathname === '/api/ai/generate' && req.method === 'POST') {
    const permission = process.env.ALLOW_PUBLIC_AI === 'true' ? null : 'admin:ai'
    const auth = requireAdmin(req, permission)
    if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error })
    try {
      const input = await readJson(req)
      const kind = safeKind(input.kind)
      const prompt = typeof input.prompt === 'string' ? input.prompt.trim().slice(0, 1024) : ''
      if (!kind || prompt.length < 4) return sendJson(res, 400, { ok: false, error: 'invalid_generation_request' })
      const result = await generateRecipe(kind, prompt)
      return sendJson(res, 200, { ok: true, recipe: result.recipe, message: result.provider === 'local-fallback' ? 'AI 공급자 키가 없어 안전한 로컬 레시피를 사용했습니다.' : `AI 공급자 ${result.provider}가 설계안을 반환했습니다.` })
    } catch (error) {
      return sendJson(res, 502, { ok: false, error: error instanceof Error ? error.message : 'ai_generation_failed' })
    }
  }
  if (pathname === '/api/admin/command' && req.method === 'POST') {
    try {
      const input = await readJson(req)
      const command = sanitizeCommand(input.command)
      if (!command) return sendJson(res, 400, { ok: false, error: 'unknown_admin_command' })
      const auth = requireAdmin(req, `admin:${command}`)
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error })
      const nickname = typeof input.payload?.nickname === 'string' ? input.payload.nickname.trim().slice(0, 24) : ''
      const label = { fly: '비행 모드', grant: '게임 내 지급', spawn: '오브젝트 생성', nameplate: '닉네임 표시', voice: '음성 토글' }[command]
      console.log(JSON.stringify({ event: 'admin_command', command, nickname, at: new Date().toISOString() }))
      return sendJson(res, 200, { ok: true, command, message: `${label} 명령을 승인했습니다. 실제 게임 서버 연결 시 이 이벤트를 권위 서버에 전달합니다.` })
    } catch (error) {
      return sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_admin_request' })
    }
  }
  return sendJson(res, 404, { ok: false, error: 'not_found' })
}

async function serveStatic(req, res, pathname) {
  let relative = pathname === '/' || pathname.startsWith('/admin') ? '/index.html' : pathname
  const requested = normalize(join(root, relative))
  if (!requested.startsWith(root)) return sendText(res, 403, 'forbidden')
  const file = existsSync(requested) && statSync(requested).isFile() ? requested : join(root, 'index.html')
  if (!existsSync(file)) return sendText(res, 503, 'build_not_found')
  res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable' })
  createReadStream(file).pipe(res)
}

const server = (await import('node:http')).createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url.pathname)
    return await serveStatic(req, res, url.pathname)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'server_error'
    if (!res.headersSent) sendJson(res, message === 'request_too_large' ? 413 : 500, { ok: false, error: message })
    else res.destroy()
  }
})

multiplayer = createMultiplayerServer(server, { path: '/ws' })
server.listen(port, host, () => console.log(`RiftForge Render server listening on ${host}:${port}`))
