import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import test from 'node:test'
import { WebSocket } from 'ws'

const marker = 'iron-rift-mp-v1'
let child
let port

function waitForLine(stream, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server start timeout')), timeout)
    let buffer = ''
    const onData = chunk => {
      buffer += chunk.toString()
      const line = buffer.split('\n')[0]
      if (!line) return
      clearTimeout(timer)
      stream.off('data', onData)
      resolve(JSON.parse(line))
    }
    stream.on('data', onData)
  })
}

function open(path = '') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${path}`)
    const messages = []
    const waiters = []
    ws.on('message', data => {
      const message = JSON.parse(data.toString())
      messages.push(message)
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].predicate(message)) {
          const waiter = waiters.splice(i, 1)[0]
          waiter.resolve(message)
        }
      }
    })
    ws.on('error', reject)
    ws.on('open', () => resolve({ ws, messages, next: predicate => new Promise((res, rej) => {
      const found = messages.find(predicate)
      if (found) res(found)
      else waiters.push({ predicate, resolve: res, reject: rej })
    }) }))
  })
}

function send(ws, value) { ws.send(JSON.stringify({ marker, ...value })) }
async function close(ws) { if (ws.readyState === WebSocket.OPEN) ws.close(); await once(ws, 'close').catch(() => {}) }

// The server is intentionally launched once for the suite so room isolation is observable.
test.before(async () => {
  child = spawn(process.execPath, ['authoritative_server.mjs'], { env: { ...process.env, HOST: '127.0.0.1', PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] })
  const ready = await waitForLine(child.stdout)
  port = ready.port
  const health = await fetch(`http://127.0.0.1:${port}/healthz`)
  assert.equal(health.status, 200)
  assert.deepEqual((await health.json()).ok, true)
})

test.after(async () => {
  child.kill('SIGTERM')
  await once(child, 'exit').catch(() => {})
})

test('creates and isolates rooms, relays poses, and resumes a seat', async () => {
  const a = await open()
  send(a.ws, { type: 'hello', displayName: 'ALPHA', character: 'breacher', vehicleType: 'buggy', vehicleSkin: 'ice' })
  const welcomeA = await a.next(message => message.type === 'welcome')
  assert.match(welcomeA.room.code, /^[A-Z0-9]{6}$/)
  assert.equal(welcomeA.role, 'p1')
  assert.equal(welcomeA.room.connectedSeats, 1)

  const room = welcomeA.room.code
  const b = await open(`?room=${room}`)
  send(b.ws, { type: 'hello', room, displayName: 'BRAVO' })
  const welcomeB = await b.next(message => message.type === 'welcome')
  assert.equal(welcomeB.room.code, room)
  assert.equal(welcomeB.role, 'p2')
  await a.next(message => message.type === 'room' && message.room.connectedSeats === 2)

  send(a.ws, { type: 'chat', room, text: 'hello rift' })
  const chat = await b.next(message => message.type === 'chat' && message.text === 'hello rift')
  assert.equal(chat.from, 'p1')
  assert.equal(chat.name, 'ALPHA')
  send(a.ws, { type: 'voice_signal', room, to: 'p2', kind: 'offer', data: '{"type":"offer"}' })
  const signal = await b.next(message => message.type === 'voice_signal' && message.kind === 'offer')
  assert.equal(signal.from, 'p1')
  assert.equal(signal.data, '{"type":"offer"}')

  await new Promise(resolve => setTimeout(resolve, 3300))
  send(a.ws, { type: 'pose', room, seq: 1, x: 1, y: 1, z: 2, yaw: 0.3, vx: 0, vz: -1, vehicle: true })
  const snapshot = await b.next(message => message.type === 'snapshot' && message.room.players.some(player => player.seat === 'p1' && player.seq === 1))
  assert.equal(snapshot.room.players.find(player => player.seat === 'p1').name, 'ALPHA')
  assert.equal(snapshot.room.players.find(player => player.seat === 'p1').vehicle, true)
  assert.equal(snapshot.room.players.find(player => player.seat === 'p1').character, 'breacher')
  assert.equal(snapshot.room.players.find(player => player.seat === 'p1').vehicleType, 'buggy')
  assert.equal(snapshot.room.players.find(player => player.seat === 'p1').vehicleSkin, 'ice')

  const token = welcomeA.resumeToken
  await close(a.ws)
  const c = await open(`?room=${room}&resume=${encodeURIComponent(token)}`)
  send(c.ws, { type: 'hello', room, displayName: 'ALPHA-RETURN' , resumeToken: token })
  const resumed = await c.next(message => message.type === 'welcome')
  assert.equal(resumed.role, 'p1')
  assert.equal(resumed.resumeToken, token)

  const isolated = await open()
  send(isolated.ws, { type: 'hello', displayName: 'ISOLATED' })
  const isolatedWelcome = await isolated.next(message => message.type === 'welcome')
  assert.notEqual(isolatedWelcome.room.code, room)

  await Promise.all([close(b.ws), close(c.ws), close(isolated.ws)])
})
