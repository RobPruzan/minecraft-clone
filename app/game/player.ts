import * as THREE from 'three';
import { World } from './world';
import { isSolid, BlockType, CHUNK_HEIGHT } from './voxel';

const GRAVITY = 24;
const JUMP_VELOCITY = 9;
const PLAYER_HEIGHT = 1.62;
const PLAYER_WIDTH = 0.6;
const HALF_WIDTH = PLAYER_WIDTH / 2;
const MOVE_SPEED = 5.5;
const SPRINT_SPEED = 8;
const FLY_SPEED = 15;
const MOUSE_SENSITIVITY = 0.002;
const MAX_PITCH = Math.PI / 2 - 0.01;

export class Player {
  position: THREE.Vector3;
  velocity = new THREE.Vector3();
  camera: THREE.PerspectiveCamera;

  yaw = 0;
  pitch = -0.15;
  onGround = false;
  flying = false;

  keys: Record<string, boolean> = {};
  selectedSlot = 0;

  health = 20;
  maxHealth = 20;
  hurtTimer = 0;
  invulnTimer = 0;
  inventory = new Map<number, number>();
  private spawnPos: THREE.Vector3;

  private lastSpacePress = 0;

  constructor(camera: THREE.PerspectiveCamera, x: number, y: number, z: number) {
    this.camera = camera;
    this.position = new THREE.Vector3(x, y, z);
    this.spawnPos = new THREE.Vector3(x, y, z);
  }

  addItem(blockType: number, count = 1): void {
    this.inventory.set(blockType, (this.inventory.get(blockType) || 0) + count);
  }

  removeItem(blockType: number, count = 1): boolean {
    const current = this.inventory.get(blockType) || 0;
    if (current < count) return false;
    const newCount = current - count;
    if (newCount <= 0) this.inventory.delete(blockType);
    else this.inventory.set(blockType, newCount);
    return true;
  }

  getItemCount(blockType: number): number {
    return this.inventory.get(blockType) || 0;
  }

  takeDamage(amount: number): void {
    if (this.invulnTimer > 0 || this.flying) return;
    this.health = Math.max(0, this.health - amount);
    this.hurtTimer = 0.4;
    this.invulnTimer = 0.5;
    if (this.health <= 0) {
      this.respawn();
    }
  }

  private respawn(): void {
    this.health = this.maxHealth;
    this.position.copy(this.spawnPos);
    this.velocity.set(0, 0, 0);
  }

  handleMouseMove(dx: number, dy: number): void {
    this.yaw -= dx * MOUSE_SENSITIVITY;
    this.pitch -= dy * MOUSE_SENSITIVITY;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
  }

  handleKeyDown(key: string): void {
    this.keys[key.toLowerCase()] = true;

    // Double-tap space to toggle fly
    if (key === ' ') {
      const now = performance.now();
      if (now - this.lastSpacePress < 300) {
        this.flying = !this.flying;
        this.velocity.y = 0;
      }
      this.lastSpacePress = now;
    }

    // Number keys for hotbar
    const num = parseInt(key);
    if (num >= 1 && num <= 9) {
      this.selectedSlot = num - 1;
    }
  }

  handleKeyUp(key: string): void {
    this.keys[key.toLowerCase()] = false;
  }

  handleScroll(delta: number): void {
    if (delta > 0) {
      this.selectedSlot = (this.selectedSlot + 1) % 9;
    } else {
      this.selectedSlot = (this.selectedSlot + 8) % 9;
    }
  }

  update(dt: number, world: World): void {
    // Clamp dt to avoid huge jumps
    dt = Math.min(dt, 0.05);

    // Timers
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);

    // Unstick: if player is inside a solid block, push up
    if (this.collidesWithWorld(world)) {
      for (let i = 0; i < 20; i++) {
        this.position.y += 1;
        if (!this.collidesWithWorld(world)) break;
      }
    }

    const sprint = this.keys['shift'];
    const speed = this.flying ? FLY_SPEED : (sprint ? SPRINT_SPEED : MOVE_SPEED);

    // Movement direction
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const moveDir = new THREE.Vector3();
    if (this.keys['w']) moveDir.add(forward);
    if (this.keys['s']) moveDir.sub(forward);
    if (this.keys['a']) moveDir.sub(right);
    if (this.keys['d']) moveDir.add(right);

    if (moveDir.lengthSq() > 0) {
      moveDir.normalize().multiplyScalar(speed);
    }

    if (this.flying) {
      // Flying mode
      this.velocity.x = moveDir.x;
      this.velocity.z = moveDir.z;
      if (this.keys[' ']) this.velocity.y = FLY_SPEED;
      else if (this.keys['control']) this.velocity.y = -FLY_SPEED;
      else this.velocity.y = 0;
    } else {
      // Walking mode
      this.velocity.x = moveDir.x;
      this.velocity.z = moveDir.z;

      // Gravity
      this.velocity.y -= GRAVITY * dt;

      // Jump
      if (this.keys[' '] && this.onGround) {
        this.velocity.y = JUMP_VELOCITY;
        this.onGround = false;
      }
    }

    // Apply velocity with collision
    this.moveWithCollision(dt, world);

    // Update camera
    this.camera.position.set(this.position.x, this.position.y + PLAYER_HEIGHT, this.position.z);

    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);
  }

  private moveWithCollision(dt: number, world: World): void {
    // Move along each axis separately
    const dx = this.velocity.x * dt;
    const dy = this.velocity.y * dt;
    const dz = this.velocity.z * dt;

    // X axis
    this.position.x += dx;
    if (this.collidesWithWorld(world)) {
      this.position.x -= dx;
      this.velocity.x = 0;
    }

    // Z axis
    this.position.z += dz;
    if (this.collidesWithWorld(world)) {
      this.position.z -= dz;
      this.velocity.z = 0;
    }

    // Y axis
    this.onGround = false;
    this.position.y += dy;
    if (this.collidesWithWorld(world)) {
      if (dy < 0) {
        this.onGround = true;
      }
      this.position.y -= dy;
      this.velocity.y = 0;

      // Snap to ground
      if (this.onGround) {
        this.position.y = Math.floor(this.position.y) + 0.001;
      }
    }

    // Prevent falling through the world
    if (this.position.y < 0) {
      this.position.y = 80;
    }
  }

  private collidesWithWorld(world: World): boolean {
    const minX = Math.floor(this.position.x - HALF_WIDTH);
    const maxX = Math.floor(this.position.x + HALF_WIDTH);
    const minY = Math.floor(this.position.y);
    const maxY = Math.floor(this.position.y + PLAYER_HEIGHT + 0.18);
    const minZ = Math.floor(this.position.z - HALF_WIDTH);
    const maxZ = Math.floor(this.position.z + HALF_WIDTH);

    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          if (y < 0 || y >= CHUNK_HEIGHT) continue;
          const block = world.getBlock(x, y, z);
          if (isSolid(block)) return true;
        }
      }
    }
    return false;
  }
}

// ---- DDA Raycasting ----
export interface RaycastHit {
  position: THREE.Vector3; // Block position
  normal: THREE.Vector3;   // Face normal (indicates which face was hit)
  block: number;
}

export function raycast(
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  maxDistance: number,
  world: World,
): RaycastHit | null {
  const dx = direction.x;
  const dy = direction.y;
  const dz = direction.z;

  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);

  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;

  const tDeltaX = Math.abs(1 / dx);
  const tDeltaY = Math.abs(1 / dy);
  const tDeltaZ = Math.abs(1 / dz);

  let tMaxX = dx > 0 ? (x + 1 - origin.x) / dx : (origin.x - x) / -dx;
  let tMaxY = dy > 0 ? (y + 1 - origin.y) / dy : (origin.y - y) / -dy;
  let tMaxZ = dz > 0 ? (z + 1 - origin.z) / dz : (origin.z - z) / -dz;

  // Handle edge cases for zero direction components
  if (dx === 0) tMaxX = Infinity;
  if (dy === 0) tMaxY = Infinity;
  if (dz === 0) tMaxZ = Infinity;

  let t = 0;
  const normal = new THREE.Vector3();

  while (t < maxDistance) {
    const block = world.getBlock(x, y, z);
    if (block !== BlockType.Air && block !== BlockType.Water) {
      return {
        position: new THREE.Vector3(x, y, z),
        normal: normal.clone(),
        block,
      };
    }

    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        t = tMaxX;
        x += stepX;
        tMaxX += tDeltaX;
        normal.set(-stepX, 0, 0);
      } else {
        t = tMaxZ;
        z += stepZ;
        tMaxZ += tDeltaZ;
        normal.set(0, 0, -stepZ);
      }
    } else {
      if (tMaxY < tMaxZ) {
        t = tMaxY;
        y += stepY;
        tMaxY += tDeltaY;
        normal.set(0, -stepY, 0);
      } else {
        t = tMaxZ;
        z += stepZ;
        tMaxZ += tDeltaZ;
        normal.set(0, 0, -stepZ);
      }
    }
  }

  return null;
}
