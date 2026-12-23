import * as THREE from 'three'
import type { Audio } from '../engine/audio'
import type { Input } from '../engine/input'
import { Physics, RAPIER } from '../engine/physics'
import type { Renderer } from '../engine/renderer'
import type { Quality } from '../engine/save'
import { FollowCamera } from './camera'
import { Collectibles } from './collectibles'
import { CONFIG } from './config'
import { tuning } from './tuning'
import { Drones } from './drones'
import { Effects } from './fx'
import { Player, type PlayerEvent } from './player'
import { collect, createRun, damage, tick, type RunState } from './rules'
import { World } from './world'
import type { NetworkPlayer, NetworkSnapshot } from '../net/realtime'

export type Mode = 'attract' | 'playing' | 'paused' | 'ended'
export type Hint = 'move' | 'look' | 'jump' | 'dash' | 'cores'
export type Compass = { angle: number; distance: number; rise: number }

export type GameHooks = {
  popup(text: string, screen: { x: number; y: number }, kind: 'score' | 'hurt'): void
  hurt(): void
  hint(hint: Hint | null): void
  fire?(): void
  /** The first-run tutorial reached its last step. */
  tutorialDone(): void
  end(run: RunState): void
}

/**
 * One playable scene: owns world, physics, player, camera, enemies and the run rules, and
 * translates simulation events into audio, particles and UI hooks. `main.ts` drives it from the
 * fixed-step loop; the UI never reaches inside.
 */
export class Game {
  mode: Mode = 'attract'
  run: RunState
  reducedMotion = false
  private readonly physics: Physics
  private readonly world: World
  private readonly player: Player
  private readonly cam: FollowCamera
  private readonly cores: Collectibles
  private readonly drones: Drones
  private readonly fx = new Effects()
  private simTime = 0
  private time = 0
  private tutorial: Hint | null = null
  private tutorialLook = 0
  private tutorialStart = new THREE.Vector3()
  private readonly down = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
  private readonly remoteGroup = new THREE.Group()
  private readonly remotePlayers = new Map<string, THREE.Group>()
  private readonly weapon = new THREE.Group()
  private readonly safeZone = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshBasicMaterial({ color: '#7ef9ff', transparent: true, opacity: .08, side: THREE.DoubleSide }))
  private fireCooldown = 0

  constructor(
    private readonly renderer: Renderer,
    private readonly input: Input,
    private readonly audio: Audio,
    private readonly hooks: GameHooks,
  ) {
    this.physics = new Physics(CONFIG.player.gravity)
    this.world = new World(this.physics, renderer.shadowMapSize)
    this.player = new Player(this.physics, this.world.spawn, this.world.movers)
    this.cam = new FollowCamera(this.physics, this.player.collider)
    this.player.setFirstPerson(true)
    this.weapon.add(this.buildWeapon())
    this.cam.camera.add(this.weapon)
    this.cores = new Collectibles(this.world.coreSpots)
    this.drones = new Drones(this.physics, this.world.droneRoutes)
    this.world.scene.add(this.player.root, this.player.shadowMesh, this.cores.group, this.drones.group, this.fx.mesh, this.remoteGroup)
    this.safeZone.rotation.x = -Math.PI / 2
    this.safeZone.position.y = .08
    this.world.scene.add(this.safeZone)
    this.run = createRun(this.cores.total)
    this.cam.reset(this.world.spawn, 0.6)
  }

  get camera(): THREE.PerspectiveCamera {
    return this.cam.camera
  }

  /** Begin (or restart) a run. `tutorial` shows first-time control hints. */
  start(tutorial: boolean): void {
    tuning.activate('run')
    this.cores.reset()
    this.fx.clear()
    this.player.teleport(this.world.spawn)
    this.player.facing = 0
    this.cam.pitch = 0.42
    this.cam.reset(this.world.spawn, 0)
    this.run = { ...createRun(this.cores.total), unranked: tuning.unranked }
    this.fireCooldown = 0
    this.mode = 'playing'
    this.input.endFrame()
    this.input.takeLook()
    this.tutorial = tutorial ? 'move' : null
    this.tutorialLook = 0
    this.tutorialStart.copy(this.world.spawn)
    this.hooks.hint(this.tutorial)
  }

  pause(): void {
    if (this.mode === 'playing') this.mode = 'paused'
  }

  resume(): void {
    if (this.mode !== 'paused') return
    this.mode = 'playing'
    this.input.endFrame()
    this.input.takeLook()
  }

  toTitle(): void {
    this.mode = 'attract'
    this.hooks.hint(null)
    this.clearRemotePlayers()
  }

  networkPose(): { x: number; y: number; z: number; yaw: number } {
    const position = this.player.position
    return { x: position.x, y: position.y, z: position.z, yaw: this.cam.yaw }
  }

  /** Apply the authoritative server spawn to the physics body and camera. */
  setNetworkSpawn(spawn: { x: number; y: number; z: number; yaw?: number }): void {
    const position = new THREE.Vector3(spawn.x, spawn.y, spawn.z)
    this.player.teleport(position)
    this.player.facing = spawn.yaw ?? 0
    this.cam.reset(position, this.player.facing)
  }

  applyNetworkSnapshot(snapshot: NetworkSnapshot): void {
    this.safeZone.position.set(snapshot.safeZone.cx, .08, snapshot.safeZone.cz)
    this.safeZone.scale.setScalar(snapshot.safeZone.radius)
    const active = new Set(snapshot.players.map(player => player.id))
    for (const [id, group] of this.remotePlayers) {
      if (!active.has(id)) { this.remoteGroup.remove(group); this.remotePlayers.delete(id) }
    }
    for (const player of snapshot.players) {
      const group = this.remotePlayers.get(player.id) ?? this.createRemotePlayer(player)
      group.position.lerp(new THREE.Vector3(player.x, player.y, player.z), 0.45)
      group.rotation.y = player.yaw
      group.userData.name = player.name
      group.userData.team = player.team
    }
  }

  clearRemotePlayers(): void {
    for (const group of this.remotePlayers.values()) this.remoteGroup.remove(group)
    this.remotePlayers.clear()
  }

  applyLoadout(loadout: { characterUrl?: string; vehicleUrl?: string }): void {
    if (loadout.characterUrl) this.player.applyCharacterModel(loadout.characterUrl)
    if (loadout.vehicleUrl) this.world.applyVehicleModel(loadout.vehicleUrl)
  }

  setQuality(quality: Quality): void {
    this.renderer.applyQuality(quality)
    const size = this.renderer.shadowMapSize
    const shadow = this.world.sun.shadow
    shadow.map?.dispose()
    shadow.map = null
    shadow.mapSize.set(size, size)
    // Shadow support is compiled into shaders: recompile after toggling shadows at runtime.
    this.world.scene.traverse(obj => {
      const material = (obj as THREE.Mesh).material
      for (const m of Array.isArray(material) ? material : material ? [material] : []) m.needsUpdate = true
    })
  }

  step(dt: number): void {
    this.simTime += dt
    this.fireCooldown = Math.max(0, this.fireCooldown - dt)
    // Presses are always consumed so a jump pressed in a menu never fires on resume.
    const jumpPressed = this.input.consume('jump')
    const dashPressed = this.input.consume('dash')
    const playing = this.mode === 'playing'
    const rage = playing && this.run.timeLeft <= CONFIG.drones.rageAt

    this.world.stepMovers(this.simTime)
    const events: PlayerEvent[] = []
    if (playing) {
      this.player.step(
        dt,
        {
          moveX: this.input.move.x,
          moveY: this.input.move.y,
          sprint: this.input.held('sprint'),
          jumpPressed,
          jumpHeld: this.input.held('jump'),
          dashPressed,
        },
        this.cam.yaw,
        events,
      )
      if (this.input.held('fire') && this.fireCooldown <= 0) {
        this.fireCooldown = 0.12
        this.weapon.userData.recoil = 1
        this.weapon.userData.flash = 1
        const direction = new THREE.Vector3()
        this.cam.camera.getWorldDirection(direction)
        if (this.drones.shoot(this.physics, this.cam.camera.position, direction)) this.hooks.popup('HIT', { x: this.renderer.canvas.clientWidth / 2, y: this.renderer.canvas.clientHeight / 2 }, 'score')
        this.hooks.fire?.()
      }
    }
    this.drones.step(dt, rage)
    this.physics.step(dt)
    if (!playing) return
    this.run.unranked ||= tuning.unranked

    const pos = this.player.position
    for (const e of events) this.onPlayerEvent(e, pos)

    for (const at of this.cores.collect(pos, CONFIG.player.radius + 0.75)) {
      const result = collect(this.run)
      this.run = result.state
      this.audio.play('pickup')
      this.fx.burst(at, '#ffd35c', 26, 7)
      const combo = this.run.combo > 1 ? `  ×${this.run.combo}` : ''
      this.hooks.popup(`+${result.points}${combo}`, this.project(at), 'score')
      if (this.tutorial === 'cores') {
        this.advanceTutorial(null)
        this.hooks.tutorialDone()
      }
    }

    const hitFrom = this.drones.hits(pos, CONFIG.player.radius)[0]
    if (hitFrom) {
      const result = damage(this.run)
      if (result.hurt) {
        this.run = result.state
        this.player.knockback(hitFrom)
        this.onHurt(pos)
      }
    }

    if (pos.y < CONFIG.run.killY) {
      this.run = damage(this.run, true).state
      this.onHurt(pos)
      if (this.run.phase === 'playing') {
        this.player.teleport(this.player.safe)
        this.cam.reset(this.player.safe)
      }
    }

    this.run = tick(this.run, dt)
    this.updateTutorial(pos)
    if (this.run.phase !== 'playing') {
      this.mode = 'ended'
      this.hooks.hint(null)
      this.audio.play(this.run.phase === 'won' ? 'win' : 'lose')
      if (this.run.phase === 'won') this.fx.burst(pos.clone().setY(pos.y + 1), '#7ef9ff', 60, 10)
      this.hooks.end(this.run)
    }
  }

  render(alpha: number, frameSeconds: number): void {
    this.time += frameSeconds
    this.physics.sync(alpha)
    const target = this.player.root.position
    if (this.mode === 'attract') {
      // Slow establishing orbit over the port combat zone; never use the retired island layout.
      const t = this.time * 0.045 + 0.9
      const cam = this.cam.camera
      cam.position.set(Math.sin(t) * 72, 24 + Math.sin(this.time * 0.2) * 2, Math.cos(t) * 72)
      cam.lookAt(0, 2, 0)
    } else {
      const look = this.mode === 'playing' ? this.input.takeLook() : { x: 0, y: 0 }
      if (this.mode === 'playing' && this.tutorial === 'look') {
        // Measure total movement, so slow input and high refresh rates can complete the hint.
        this.tutorialLook += Math.abs(look.x) + Math.abs(look.y)
        if (this.tutorialLook > 0.05) this.advanceTutorial('jump')
      }
      this.cam.update(target, look, frameSeconds, false, this.reducedMotion)
    }
    this.player.animate(frameSeconds, this.time, this.run.invulnerable > 0 && this.mode === 'playing', this.groundBelow(target))
    const weapon = this.weapon as THREE.Group | undefined
    if (weapon) {
      const recoil = Number(weapon.userData.recoil ?? 0)
      weapon.userData.recoil = Math.max(0, recoil - frameSeconds * 10)
      weapon.position.z = -recoil * 0.08
      weapon.userData.flash = Math.max(0, Number(weapon.userData.flash ?? 0) - frameSeconds * 18)
      const flash = weapon.getObjectByName('muzzle-flash')
      if (flash) flash.visible = Number(weapon.userData.flash ?? 0) > 0
    }
    this.cores.animate(frameSeconds)
    this.drones.animate(frameSeconds, this.mode === 'playing' && this.run.timeLeft <= CONFIG.drones.rageAt)
    this.fx.update(frameSeconds)
    this.world.update(frameSeconds, target)
    this.renderer.render(this.world.scene, this.cam.camera)
  }

  /** Direction to the nearest remaining core relative to the camera (HUD compass). */
  compass(): Compass | null {
    const pos = this.player.root.position
    let best: THREE.Vector3 | undefined
    let bestD = Infinity
    for (const c of this.cores.remaining()) {
      const d = c.distanceToSquared(pos)
      if (d < bestD) {
        bestD = d
        best = c
      }
    }
    if (!best) return null
    const toCore = Math.atan2(-(best.x - pos.x), -(best.z - pos.z))
    let angle = toCore - this.cam.yaw
    angle = Math.atan2(Math.sin(angle), Math.cos(angle))
    return { angle, distance: Math.sqrt(bestD), rise: best.y - pos.y }
  }

  private onPlayerEvent(e: PlayerEvent, pos: THREE.Vector3): void {
    const feet = pos.clone().setY(pos.y - CONFIG.player.halfHeight - CONFIG.player.radius)
    if (e.type === 'jump') {
      this.audio.play('jump')
      this.fx.puff(feet, 0.3)
      if (this.tutorial === 'jump') this.advanceTutorial('dash')
    } else if (e.type === 'land') {
      this.audio.play('land')
      this.fx.puff(feet, e.impact)
      if (e.impact > 0.5) this.cam.addShake(e.impact * 0.5)
    } else if (e.type === 'dash') {
      this.audio.play('dash')
      this.fx.burst(pos, '#7ef9ff', 10, 3)
      if (this.tutorial === 'dash') this.advanceTutorial('cores')
    }
  }

  private onHurt(pos: THREE.Vector3): void {
    this.audio.play('hurt')
    this.cam.addShake(0.8)
    this.fx.burst(pos, '#ff4d6d', 30, 8)
    this.hooks.hurt()
    this.hooks.popup(`-1`, this.project(pos.clone().setY(pos.y + 1)), 'hurt')
  }

  private updateTutorial(pos: THREE.Vector3): void {
    if (this.tutorial === 'move' && pos.distanceTo(this.tutorialStart) > 2.5) this.advanceTutorial(this.input.method === 'touch' ? 'jump' : 'look')
  }

  private advanceTutorial(next: Hint | null): void {
    this.tutorial = next
    this.tutorialLook = 0
    this.hooks.hint(next)
  }

  private groundBelow(p: THREE.Vector3): number | null {
    this.down.origin = { x: p.x, y: p.y, z: p.z }
    const hit = this.physics.world.castRay(this.down, 30, true, undefined, undefined, this.player.collider)
    return hit ? p.y - hit.timeOfImpact : null
  }

  private createRemotePlayer(player: NetworkPlayer): THREE.Group {
    const group = new THREE.Group()
    const color = player.team === 'alpha' ? '#58c7ff' : '#ff765e'
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.75, 5, 10), new THREE.MeshStandardMaterial({ color, roughness: .72 }))
    body.position.y = .65
    const visor = new THREE.Mesh(new THREE.BoxGeometry(.42, .12, .18), new THREE.MeshStandardMaterial({ color: '#162234', metalness: .7, roughness: .25 }))
    visor.position.set(0, 1.14, -.26)
    group.add(body, visor)
    group.position.set(player.x, player.y, player.z)
    group.userData.name = player.name
    this.remotePlayers.set(player.id, group)
    this.remoteGroup.add(group)
    return group
  }

  private buildWeapon(): THREE.Group {
    const rifle = new THREE.Group()
    rifle.position.set(.34, -.3, -.62)
    rifle.rotation.set(-.08, -.12, -.04)
    const dark = new THREE.MeshStandardMaterial({ color: '#151b25', metalness: .72, roughness: .24 })
    const accent = new THREE.MeshStandardMaterial({ color: '#d8893f', metalness: .35, roughness: .4 })
    const body = new THREE.Mesh(new THREE.BoxGeometry(.18, .2, .82), dark)
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.045, .055, .6, 10), dark)
    barrel.rotation.x = Math.PI / 2
    barrel.position.z = -.68
    const sight = new THREE.Mesh(new THREE.BoxGeometry(.06, .08, .16), accent)
    sight.position.set(0, .14, -.2)
    const sleeve = new THREE.MeshStandardMaterial({ color: '#3a3028', roughness: .92 })
    const glove = new THREE.MeshStandardMaterial({ color: '#9a7655', roughness: .82 })
    const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(.09, .42, 5, 8), sleeve)
    leftArm.rotation.set(-.72, .18, -.55)
    leftArm.position.set(-.16, -.18, -.42)
    const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(.1, .46, 5, 8), sleeve)
    rightArm.rotation.set(-.78, -.12, .48)
    rightArm.position.set(.22, -.22, -.38)
    const leftGlove = new THREE.Mesh(new THREE.SphereGeometry(.12, 10, 8), glove)
    leftGlove.position.set(-.07, -.19, -.7)
    const rightGlove = new THREE.Mesh(new THREE.SphereGeometry(.12, 10, 8), glove)
    rightGlove.position.set(.16, -.22, -.62)
    const flash = new THREE.Mesh(new THREE.ConeGeometry(.16, .42, 8), new THREE.MeshBasicMaterial({ color: '#ffd35c', transparent: true }))
    flash.name = 'muzzle-flash'
    flash.rotation.x = -Math.PI / 2
    flash.position.z = -1.02
    flash.visible = false
    rifle.add(leftArm, rightArm, leftGlove, rightGlove, body, barrel, sight, flash)
    rifle.userData.recoil = 0
    rifle.userData.flash = 0
    return rifle
  }

  project(world: THREE.Vector3): { x: number; y: number } {
    const v = world.clone().project(this.cam.camera)
    const canvas = this.renderer.canvas
    return { x: ((v.x + 1) / 2) * canvas.clientWidth, y: ((1 - v.y) / 2) * canvas.clientHeight }
  }
}
