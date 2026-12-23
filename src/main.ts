import './styles/main.css'
import { Audio } from './engine/audio'
import { I18n, resolveLocale } from './engine/i18n'
import { Input } from './engine/input'
import { GameLoop } from './engine/loop'
import { SAVE_KEY, SaveStore, type SaveData } from './engine/save'
import type { Game } from './game/game'
import { Studio } from './studio/studio'
import { Operations } from './ops/ops'
import { RealtimeClient } from './net/realtime'
import { TouchControls } from './ui/touch'
import { Ui } from './ui/ui'

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  const firstRun = safeGet(SAVE_KEY) === null
  const save = new SaveStore()

  const i18n = new I18n(resolveLocale(save.data.locale, navigator.languages))
  const input = new Input(canvas)
  const audio = new Audio()
  let game: Game | undefined
  let realtime: RealtimeClient | undefined
  let inVehicle = false
  let lockLostAt = 0

  const applySettings = (d: SaveData) => {
    input.sensitivity = d.sensitivity
    input.invertY = d.invertY
    audio.setVolumes(d.musicVolume, d.sfxVolume, d.muted)
    if (game) game.reducedMotion = d.reducedMotion
  }

  const startRun = (tutorial: boolean) => {
    if (!game) return
    audio.unlock()
    audio.startMusic()
    game.start(tutorial)
    inVehicle = false
    realtime?.connect('PUBLIC', save.data.playerName)
    ui.show('hud')
    ui.showMissionBriefing()
    loop.resetAccumulator()
    input.lockPointer()
  }
  const pause = () => {
    if (game?.mode !== 'playing') return
    game.pause()
    ui.show('pause')
    input.unlockPointer()
  }
  const resume = () => {
    if (game?.mode !== 'paused') return
    game.resume()
    ui.show('hud')
    loop.resetAccumulator()
    input.lockPointer()
  }

  const ui = new Ui(i18n, save, audio, input, {
    play: () => startRun(!save.data.tutorialDone),
    restart: () => startRun(false),
    resume,
    quit: () => {
      game?.toTitle()
      inVehicle = false
      realtime?.close()
      ui.show('title')
      input.unlockPointer()
    },
    settings: patch => {
      const qualityChanged = patch.quality !== undefined && patch.quality !== save.data.quality
      save.update(patch)
      applySettings(save.data)
      if (patch.locale) i18n.set(patch.locale)
      if (qualityChanged) game?.setQuality(save.data.quality)
    },
  })
  const studio = new Studio()
  const operations = new Operations()
  ui.show('boot')
  applySettings(save.data)

  // Boot: the UI above is already on screen; three.js, Rapier (WASM) and the game load as a
  // separate chunk behind the progress bar. Preload models/textures here too (engine/assets.ts).
  let loaded = 0
  const track = <T>(p: Promise<T>): Promise<T> => p.then(v => (ui.setBootProgress(0.1 + (++loaded / 4) * 0.9), v))
  ui.setBootProgress(0.1)
  const [{ Game }, { Renderer, suggestQuality }, physics] = await Promise.all([
    track(import('./game/game')),
    track(import('./engine/renderer')),
    track(import('./engine/physics')),
    track(document.fonts.ready),
  ])
  await physics.initPhysics()
  // Quality is not a manual low/medium/high choice: every boot selects the
  // high-fidelity profile appropriate to the current input device.
  save.update({ quality: suggestQuality() })
  if (firstRun) ui.refreshSettings()

  const renderer = new Renderer(canvas, save.data.quality)
  game = new Game(renderer, input, audio, {
    popup: (text, at, kind) => ui.popup(text, at, kind),
    hurt: () => ui.hurt(),
    hint: hint => ui.hint(hint),
    fire: () => realtime?.fire(),
    tutorialDone: () => save.update({ tutorialDone: true }),
    end: run => {
      input.unlockPointer()
      window.setTimeout(() => ui.showResults(run), run.phase === 'won' ? 1400 : 900)
    },
  })
  game.reducedMotion = save.data.reducedMotion
  if (import.meta.env.DEV) {
    const [{ registerGameTuning }, { tuning }] = await Promise.all([
      import('../scripts/manus-tuning/adapter.js'), import('./game/tuning'),
    ])
    await registerGameTuning(tuning)
  }
  const g = game
  realtime = new RealtimeClient({
    snapshot: snapshot => { g.applyNetworkSnapshot(snapshot); ui.updateNetwork(snapshot) },
    spawn: spawn => g.setNetworkSpawn(spawn),
    status: status => console.info(`[RiftForge multiplayer] ${status}`),
  })
  g.applyLoadout(operations.getLoadout())
  window.addEventListener('riftforge:loadout', event => g.applyLoadout((event as CustomEvent<{ characterUrl: string; vehicleUrl: string }>).detail))

  const loop = new GameLoop({
    beforeFrame: frameSeconds => input.update(frameSeconds),
    step: dt => g.step(dt),
    render: (alpha, frameSeconds) => {
      if (input.consume('pause') && performance.now() - lockLostAt > 300) {
        if (g.mode === 'playing') pause()
        else if (g.mode === 'paused' && ui.screen === 'pause') resume()
      }
      ui.frame(frameSeconds)
      loop.paused = g.mode === 'paused'
      g.render(alpha, frameSeconds)
      if (g.mode === 'playing') {
        if (input.consume('interact')) {
          inVehicle = !inVehicle
          if (inVehicle) realtime?.enterVehicle()
          else realtime?.exitVehicle()
        }
        if (inVehicle) realtime?.vehicleInput(input.move.y, input.move.x)
        realtime?.sendPose(g.networkPose())
      }
      if (g.mode === 'playing' || g.mode === 'ended') ui.updateHud(g.run, g.compass())
    },
  })
  loop.start()

  document.addEventListener('pointerlockchange', () => {
    // Browsers release pointer lock on Escape without delivering the key: treat that as pause.
    if (!document.pointerLockElement && g.mode === 'playing' && input.method === 'keyboard') {
      lockLostAt = performance.now()
      pause()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  window.addEventListener('game:pause', pause)
  canvas.addEventListener('click', () => {
    if (g.mode === 'playing') input.lockPointer()
  })
  new TouchControls(document.getElementById('ui')!, input, () => g.mode === 'playing')

  window.setTimeout(() => {
    const showTitle = () => {
      ui.show('title')
      if (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')) studio.open('admin')
    }
    if (safeGet('riftforge_intro_seen') === null) ui.showIntroTrailer(showTitle)
    else showTitle()
  }, 250)
  // Debug/test hook (read-only use): smoke tests inspect run state through it.
  ;(window as unknown as { __game: unknown }).__game = { game: g, ui, input, save }
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

boot().catch(err => {
  console.error(err)
  const el = document.getElementById('ui')
  if (el) el.innerHTML = `<div class="fatal">Failed to start: ${String((err as Error)?.message ?? err).replace(/[<>&]/g, '')}</div>`
})
