import * as THREE from 'three'
import { buildRobot, RobotAnimator, type RobotAsset } from './robot'
import type { VmAssets } from './tripoguns'

export type RemotePose = {
  id: string
  name: string
  x: number
  y: number
  z: number
  yaw: number
  vx: number
  vz: number
  vehicle?: boolean
  character?: 'operator' | 'breacher' | 'sentinel' | 'rift_scout'
  vehicleType?: 'ranger' | 'buggy' | 'hauler'
  vehicleSkin?: 'ember' | 'ice' | 'hazard'
}

/** Client-side presentation for one authoritative remote seat. */
export class RemoteAvatar {
  readonly id: string
  readonly body: ReturnType<typeof buildRobot>
  private readonly animator: RobotAnimator
  private readonly vehicleRoot: THREE.Group
  private readonly generatedRoot?: THREE.Object3D
  private readonly position = new THREE.Vector3()
  private readonly target = new THREE.Vector3()
  private readonly velocity = new THREE.Vector3()
  private targetYaw = 0
  private yaw = 0
  private initialized = false
  private driving = false
  private currentCharacter: RemotePose['character'] = 'operator'
  private stale = 0
  private styledSkin = ''
  private styledType = ''

  constructor(scene: THREE.Scene, asset: RobotAsset, vm: VmAssets, vehicleSource: THREE.Group, pose: RemotePose, generatedSource?: THREE.Object3D) {
    this.id = pose.id
    this.body = buildRobot(asset, 'operator', '#42d9ff', 'rifle', vm)
    this.animator = new RobotAnimator(this.body)
    this.body.root.visible = true
    scene.add(this.body.root)
    if (generatedSource) {
      const generated = generatedSource.clone(true)
      const bounds = new THREE.Box3().setFromObject(generated)
      const size = bounds.getSize(new THREE.Vector3())
      const center = bounds.getCenter(new THREE.Vector3())
      const scale = size.y > 0 ? 1.8 / size.y : 1
      generated.scale.setScalar(scale)
      generated.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale)
      generated.visible = false
      generated.traverse(object => { object.castShadow = true; object.receiveShadow = true })
      this.generatedRoot = generated
      scene.add(generated)
    }

    this.vehicleRoot = vehicleSource.clone(true)
    this.vehicleRoot.visible = false
    this.vehicleRoot.traverse(object => {
      object.castShadow = true
      object.receiveShadow = true
    })
    scene.add(this.vehicleRoot)
    this.applyPose(pose, true)
  }

  applyPose(pose: RemotePose, immediate = false): void {
    this.target.set(pose.x, pose.y, pose.z)
    this.targetYaw = pose.yaw
    this.velocity.set(pose.vx, 0, pose.vz)
    this.driving = pose.vehicle === true
    this.currentCharacter = pose.character ?? 'operator'
    this.styleVehicle(pose.vehicleType, pose.vehicleSkin)
    this.stale = 0
    if (immediate || !this.initialized) {
      this.position.copy(this.target)
      this.yaw = this.targetYaw
      this.initialized = true
    }
  }

  private styleVehicle(type = 'ranger', skin = 'ember'): void {
    if (type === this.styledType && skin === this.styledSkin) return
    this.styledType = type
    this.styledSkin = skin
    const scale = type === 'buggy' ? [0.82, 0.82, 1.16] : type === 'hauler' ? [1.2, 1.08, 0.9] : [1, 1, 1]
    this.vehicleRoot.scale.set(scale[0], scale[1], scale[2])
    const color = skin === 'ice' ? '#5ab9db' : skin === 'hazard' ? '#d2a32f' : '#d66b2a'
    this.vehicleRoot.traverse(object => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || mesh.userData.remoteStyled) return
      mesh.userData.remoteStyled = true
      const materials = Array.isArray(mesh.material) ? mesh.material.map(material => material.clone()) : mesh.material.clone()
      mesh.material = materials
      const list = Array.isArray(materials) ? materials : [materials]
      for (const material of list) {
        const tintable = material as THREE.Material & { color?: THREE.Color; emissive?: THREE.Color }
        tintable.color?.set(color)
        tintable.emissive?.set(color)
      }
    })
  }

  update(dt: number): void {
    this.stale += dt
    const blend = 1 - Math.exp(-Math.min(0.25, dt) * 18)
    if (this.stale > 1.5) this.velocity.multiplyScalar(Math.max(0, 1 - dt * 4))
    this.position.lerp(this.target, blend)
    let delta = this.targetYaw - this.yaw
    delta = Math.atan2(Math.sin(delta), Math.cos(delta))
    this.yaw += delta * blend

    const useGenerated = this.generatedRoot !== undefined && this.currentCharacter === 'rift_scout'
    this.body.root.visible = !this.driving && !useGenerated
    if (this.generatedRoot) this.generatedRoot.visible = !this.driving && useGenerated
    this.vehicleRoot.visible = this.driving
    if (this.driving) {
      this.vehicleRoot.position.copy(this.position)
      this.vehicleRoot.rotation.y = this.yaw
      return
    }

    const speed = Math.hypot(this.velocity.x, this.velocity.z)
    const forward = this.velocity.x * -Math.sin(this.yaw) + this.velocity.z * -Math.cos(this.yaw)
    const side = this.velocity.x * -Math.cos(this.yaw) + this.velocity.z * Math.sin(this.yaw)
    this.animator.update(dt, speed, forward, side, 0, 0, performance.now() / 1000)
    const visual = useGenerated && this.generatedRoot ? this.generatedRoot : this.body.root
    visual.position.set(this.position.x, this.position.y, this.position.z)
    visual.rotation.y = this.yaw
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.body.root)
    if (this.generatedRoot) scene.remove(this.generatedRoot)
    scene.remove(this.vehicleRoot)
  }
}
