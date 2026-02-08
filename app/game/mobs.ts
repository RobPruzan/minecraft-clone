import * as THREE from 'three';
import { BlockType, isSolid, CHUNK_HEIGHT } from './voxel';
import type { World } from './world';
import * as Audio from './audio';

// ---- Mob Types ----
export enum MobType {
  Pig,
  Zombie,
  Creeper,
  ZombiePigman,
}

interface MobDef {
  health: number;
  speed: number;
  hostile: boolean;
  damage: number;
  width: number;
  height: number;
  attackRange: number;
}

const MOB_DEFS: Record<MobType, MobDef> = {
  [MobType.Pig]: { health: 10, speed: 1.5, hostile: false, damage: 0, width: 0.45, height: 0.9, attackRange: 0 },
  [MobType.Zombie]: { health: 20, speed: 2.2, hostile: true, damage: 3, width: 0.3, height: 1.8, attackRange: 1.5 },
  [MobType.Creeper]: { health: 20, speed: 1.8, hostile: true, damage: 12, width: 0.3, height: 1.5, attackRange: 2.5 },
  [MobType.ZombiePigman]: { health: 20, speed: 2.0, hostile: false, damage: 5, width: 0.3, height: 1.8, attackRange: 1.5 },
};

const MAX_MOBS = 24;
const SPAWN_RADIUS = 30;
const DESPAWN_RADIUS = 60;
const SPAWN_INTERVAL = 2;
const DETECTION_RANGE = 16;

type MobState = 'idle' | 'wander' | 'chase' | 'flee' | 'fuse';

// ---- Mob Model Builders ----
function box(w: number, h: number, d: number, color: string): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshLambertMaterial({ color });
  return new THREE.Mesh(geo, mat);
}

function buildPigModel(): THREE.Group {
  const group = new THREE.Group();
  const body = box(0.5, 0.4, 0.75, '#E8A0A0');
  body.position.y = 0.4;
  group.add(body);

  const head = box(0.4, 0.4, 0.4, '#F0B0B0');
  head.position.set(0, 0.55, 0.45);
  group.add(head);

  const snout = box(0.2, 0.15, 0.1, '#F0C0C0');
  snout.position.set(0, 0.48, 0.68);
  group.add(snout);

  // Eyes
  const eyeL = box(0.06, 0.06, 0.02, '#222');
  eyeL.position.set(-0.1, 0.6, 0.61);
  group.add(eyeL);
  const eyeR = box(0.06, 0.06, 0.02, '#222');
  eyeR.position.set(0.1, 0.6, 0.61);
  group.add(eyeR);

  const legPositions = [[-0.15, 0, -0.2], [0.15, 0, -0.2], [-0.15, 0, 0.2], [0.15, 0, 0.2]];
  for (const [lx, , lz] of legPositions) {
    const leg = box(0.15, 0.2, 0.15, '#D09090');
    leg.position.set(lx, 0.1, lz);
    leg.name = 'leg';
    group.add(leg);
  }
  return group;
}

function buildZombieModel(): THREE.Group {
  const group = new THREE.Group();

  // Body
  const torso = box(0.5, 0.65, 0.25, '#4a7a3a');
  torso.position.y = 0.95;
  group.add(torso);

  // Head
  const head = box(0.45, 0.45, 0.45, '#5a8a4a');
  head.position.set(0, 1.5, 0);
  group.add(head);

  // Eyes
  const eyeL = box(0.08, 0.05, 0.02, '#111');
  eyeL.position.set(-0.1, 1.53, 0.24);
  group.add(eyeL);
  const eyeR = box(0.08, 0.05, 0.02, '#111');
  eyeR.position.set(0.1, 1.53, 0.24);
  group.add(eyeR);

  // Arms (extended forward like zombie)
  const armL = box(0.2, 0.55, 0.2, '#4a7a3a');
  armL.position.set(-0.35, 1.05, 0.25);
  armL.rotation.x = -Math.PI / 3;
  group.add(armL);
  const armR = box(0.2, 0.55, 0.2, '#4a7a3a');
  armR.position.set(0.35, 1.05, 0.25);
  armR.rotation.x = -Math.PI / 3;
  group.add(armR);

  // Legs
  const legL = box(0.22, 0.6, 0.22, '#2a3a6a');
  legL.position.set(-0.13, 0.3, 0);
  legL.name = 'leg';
  group.add(legL);
  const legR = box(0.22, 0.6, 0.22, '#2a3a6a');
  legR.position.set(0.13, 0.3, 0);
  legR.name = 'leg';
  group.add(legR);

  return group;
}

function buildCreeperModel(): THREE.Group {
  const group = new THREE.Group();

  const body = box(0.4, 0.7, 0.25, '#5a9a5a');
  body.position.y = 0.75;
  group.add(body);

  const head = box(0.45, 0.45, 0.45, '#5a9a5a');
  head.position.set(0, 1.32, 0);
  group.add(head);

  // Creeper face
  const face1 = box(0.08, 0.12, 0.02, '#222');
  face1.position.set(-0.08, 1.38, 0.24);
  group.add(face1);
  const face2 = box(0.08, 0.12, 0.02, '#222');
  face2.position.set(0.08, 1.38, 0.24);
  group.add(face2);
  const mouth = box(0.12, 0.1, 0.02, '#222');
  mouth.position.set(0, 1.24, 0.24);
  group.add(mouth);

  // 4 short legs
  const legPositions = [[-0.1, 0, -0.06], [0.1, 0, -0.06], [-0.1, 0, 0.06], [0.1, 0, 0.06]];
  for (const [lx, , lz] of legPositions) {
    const leg = box(0.18, 0.4, 0.18, '#4a8a4a');
    leg.position.set(lx, 0.2, lz);
    leg.name = 'leg';
    group.add(leg);
  }
  return group;
}

function buildZombiePigmanModel(): THREE.Group {
  const group = new THREE.Group();

  const torso = box(0.5, 0.65, 0.25, '#8a6060');
  torso.position.y = 0.95;
  group.add(torso);

  const head = box(0.45, 0.45, 0.45, '#C09090');
  head.position.set(0, 1.5, 0);
  group.add(head);

  // Eyes (red)
  const eyeL = box(0.08, 0.05, 0.02, '#a00');
  eyeL.position.set(-0.1, 1.53, 0.24);
  group.add(eyeL);
  const eyeR = box(0.08, 0.05, 0.02, '#a00');
  eyeR.position.set(0.1, 1.53, 0.24);
  group.add(eyeR);

  // Decay patches
  const patch = box(0.15, 0.15, 0.02, '#5a8a5a');
  patch.position.set(0.1, 1.45, 0.24);
  group.add(patch);

  const armL = box(0.2, 0.55, 0.2, '#8a6060');
  armL.position.set(-0.35, 1.05, 0.15);
  armL.rotation.x = -Math.PI / 4;
  group.add(armL);
  const armR = box(0.2, 0.55, 0.2, '#8a6060');
  armR.position.set(0.35, 1.05, 0.15);
  armR.rotation.x = -Math.PI / 4;
  group.add(armR);

  // Gold sword in right hand
  const sword = box(0.06, 0.45, 0.06, '#d4a017');
  sword.position.set(0.35, 0.85, 0.4);
  group.add(sword);

  const legL = box(0.22, 0.6, 0.22, '#6a5050');
  legL.position.set(-0.13, 0.3, 0);
  legL.name = 'leg';
  group.add(legL);
  const legR = box(0.22, 0.6, 0.22, '#6a5050');
  legR.position.set(0.13, 0.3, 0);
  legR.name = 'leg';
  group.add(legR);

  return group;
}

function buildMobModel(type: MobType): THREE.Group {
  switch (type) {
    case MobType.Pig: return buildPigModel();
    case MobType.Zombie: return buildZombieModel();
    case MobType.Creeper: return buildCreeperModel();
    case MobType.ZombiePigman: return buildZombiePigmanModel();
  }
}

// ---- Mob Entity ----
export class Mob {
  type: MobType;
  def: MobDef;
  position: THREE.Vector3;
  velocity = new THREE.Vector3();
  health: number;
  maxHealth: number;
  mesh: THREE.Group;
  state: MobState = 'idle';
  stateTimer = 0;
  yaw = 0;
  targetYaw = 0;
  onGround = false;
  dead = false;
  hurtTimer = 0;
  fuseTimer = 0;
  angered = false; // for zombie pigman
  ambientSoundTimer = 3 + Math.random() * 8;

  constructor(type: MobType, position: THREE.Vector3) {
    this.type = type;
    this.def = MOB_DEFS[type];
    this.position = position.clone();
    this.health = this.def.health;
    this.maxHealth = this.def.health;
    this.mesh = buildMobModel(type);
    this.mesh.position.copy(position);
    this.yaw = Math.random() * Math.PI * 2;
    this.stateTimer = 1 + Math.random() * 3;
  }

  private get soundName(): string {
    switch (this.type) {
      case MobType.Pig: return 'pig';
      case MobType.Zombie: return 'zombie';
      case MobType.Creeper: return 'creeper';
      case MobType.ZombiePigman: return 'zombie';
    }
  }

  takeDamage(amount: number): void {
    this.health -= amount;
    this.hurtTimer = 0.3;
    if (this.health <= 0) {
      this.dead = true;
      Audio.playMobDeath(this.soundName);
    } else {
      Audio.playMobHurt(this.soundName);
    }
    // Zombie pigmen become hostile when hit
    if (this.type === MobType.ZombiePigman) {
      this.angered = true;
    }
  }

  update(dt: number, world: World, playerPos: THREE.Vector3): void {
    if (this.dead) return;
    dt = Math.min(dt, 0.05);

    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.stateTimer -= dt;

    // Ambient mob sounds
    this.ambientSoundTimer -= dt;
    if (this.ambientSoundTimer <= 0) {
      this.ambientSoundTimer = 5 + Math.random() * 12;
      switch (this.type) {
        case MobType.Pig: Audio.playPigOink(); break;
        case MobType.Zombie: case MobType.ZombiePigman: Audio.playZombieGroan(); break;
        case MobType.Creeper: break; // creepers are silent
      }
    }

    const distToPlayer = this.position.distanceTo(playerPos);
    const isHostile = this.def.hostile || (this.type === MobType.ZombiePigman && this.angered);

    // AI state machine
    if (this.type === MobType.Creeper && this.state === 'fuse') {
      this.fuseTimer -= dt;
      // Flash white during fuse
      const flash = Math.sin(this.fuseTimer * 15) > 0;
      this.mesh.traverse(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshLambertMaterial) {
          child.material.emissive.setHex(flash ? 0xffffff : 0x000000);
          child.material.emissiveIntensity = flash ? 0.8 : 0;
        }
      });
      if (this.fuseTimer <= 0) {
        this.dead = true; // Will be handled by manager for explosion
      }
      if (distToPlayer > 4) {
        this.state = 'chase';
        // Reset emissive
        this.mesh.traverse(child => {
          if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshLambertMaterial) {
            child.material.emissive.setHex(0x000000);
            child.material.emissiveIntensity = 0;
          }
        });
      }
      return;
    }

    if (this.stateTimer <= 0) {
      if (isHostile && distToPlayer < DETECTION_RANGE) {
        this.state = 'chase';
        this.stateTimer = 0.5 + Math.random();
      } else {
        this.state = Math.random() > 0.4 ? 'wander' : 'idle';
        this.stateTimer = 2 + Math.random() * 4;
        if (this.state === 'wander') {
          this.targetYaw = Math.random() * Math.PI * 2;
        }
      }
    }

    // Creeper fuse when close
    if (this.type === MobType.Creeper && isHostile && distToPlayer < 3 && this.state === 'chase') {
      this.state = 'fuse';
      this.fuseTimer = 1.5;
      this.velocity.x = 0;
      this.velocity.z = 0;
      Audio.playCreeperHiss();
      return;
    }

    // Movement
    let moveSpeed = 0;
    if (this.state === 'wander') {
      moveSpeed = this.def.speed * 0.4;
    } else if (this.state === 'chase') {
      moveSpeed = this.def.speed;
      // Face toward player
      const dx = playerPos.x - this.position.x;
      const dz = playerPos.z - this.position.z;
      this.targetYaw = Math.atan2(dx, dz);
    }

    // Smooth yaw rotation
    let yawDiff = this.targetYaw - this.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.yaw += yawDiff * Math.min(1, dt * 8);

    if (moveSpeed > 0) {
      this.velocity.x = Math.sin(this.yaw) * moveSpeed;
      this.velocity.z = Math.cos(this.yaw) * moveSpeed;
    } else {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }

    // Gravity
    this.velocity.y -= 20 * dt;

    // Apply movement with collision
    this.moveWithCollision(dt, world);

    // Jump over blocks
    if (moveSpeed > 0 && !this.dead) {
      const frontX = this.position.x + Math.sin(this.yaw) * 0.5;
      const frontZ = this.position.z + Math.cos(this.yaw) * 0.5;
      const blockInFront = world.getBlock(Math.floor(frontX), Math.floor(this.position.y), Math.floor(frontZ));
      if (isSolid(blockInFront) && this.onGround) {
        this.velocity.y = 7;
      }
    }

    // Update mesh
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw + Math.PI;

    // Walk animation
    const walkPhase = (performance.now() / 200) * (moveSpeed > 0 ? 1 : 0);
    let legIdx = 0;
    this.mesh.children.forEach(child => {
      if (child.name === 'leg') {
        const swing = Math.sin(walkPhase + legIdx * Math.PI) * 0.4 * (moveSpeed > 0 ? 1 : 0);
        child.rotation.x = swing;
        legIdx++;
      }
    });

    // Hurt flash
    if (this.hurtTimer > 0) {
      this.mesh.traverse(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshLambertMaterial) {
          child.material.emissive.setHex(0xff0000);
          child.material.emissiveIntensity = 0.6;
        }
      });
    } else if (this.state !== 'fuse') {
      this.mesh.traverse(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshLambertMaterial) {
          child.material.emissive.setHex(0x000000);
          child.material.emissiveIntensity = 0;
        }
      });
    }
  }

  private moveWithCollision(dt: number, world: World): void {
    const hw = this.def.width;
    const h = this.def.height;

    // X
    this.position.x += this.velocity.x * dt;
    if (this.collidesWithWorld(world, hw, h)) {
      this.position.x -= this.velocity.x * dt;
      this.velocity.x = 0;
    }

    // Z
    this.position.z += this.velocity.z * dt;
    if (this.collidesWithWorld(world, hw, h)) {
      this.position.z -= this.velocity.z * dt;
      this.velocity.z = 0;
    }

    // Y
    this.onGround = false;
    this.position.y += this.velocity.y * dt;
    if (this.collidesWithWorld(world, hw, h)) {
      if (this.velocity.y < 0) this.onGround = true;
      this.position.y -= this.velocity.y * dt;
      this.velocity.y = 0;
      if (this.onGround) {
        this.position.y = Math.floor(this.position.y) + 0.001;
      }
    }

    if (this.position.y < -10) this.dead = true;
  }

  private collidesWithWorld(world: World, hw: number, h: number): boolean {
    const minX = Math.floor(this.position.x - hw);
    const maxX = Math.floor(this.position.x + hw);
    const minY = Math.floor(this.position.y);
    const maxY = Math.floor(this.position.y + h);
    const minZ = Math.floor(this.position.z - hw);
    const maxZ = Math.floor(this.position.z + hw);

    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          if (y < 0 || y >= CHUNK_HEIGHT) continue;
          if (isSolid(world.getBlock(x, y, z))) return true;
        }
      }
    }
    return false;
  }

  canDamagePlayer(playerPos: THREE.Vector3): boolean {
    if (this.dead || this.hurtTimer > 0) return false;
    const isHostile = this.def.hostile || (this.type === MobType.ZombiePigman && this.angered);
    if (!isHostile) return false;
    if (this.type === MobType.Creeper) return false; // Creeper does explosion damage
    const dist = this.position.distanceTo(playerPos);
    return dist < this.def.attackRange;
  }

  getBoundingBox(): THREE.Box3 {
    const hw = this.def.width;
    const h = this.def.height;
    return new THREE.Box3(
      new THREE.Vector3(this.position.x - hw, this.position.y, this.position.z - hw),
      new THREE.Vector3(this.position.x + hw, this.position.y + h, this.position.z + hw),
    );
  }
}

// ---- Mob Manager ----
export class MobManager {
  mobs: Mob[] = [];
  scene: THREE.Scene;
  private spawnTimer = 0;
  private attackCooldowns = new Map<Mob, number>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  update(dt: number, world: World, playerPos: THREE.Vector3, dimension: string): number {
    this.spawnTimer += dt;
    if (this.spawnTimer > SPAWN_INTERVAL) {
      this.spawnTimer = 0;
      this.trySpawnAroundPlayer(playerPos, world, dimension);
    }

    let playerDamage = 0;

    for (const mob of this.mobs) {
      mob.update(dt, world, playerPos);

      // Mob melee damage to player
      if (mob.canDamagePlayer(playerPos)) {
        let cd = this.attackCooldowns.get(mob) || 0;
        cd -= dt;
        if (cd <= 0) {
          playerDamage += mob.def.damage;
          cd = 1.0; // 1 second between attacks
        }
        this.attackCooldowns.set(mob, cd);
      }

      // Creeper explosion
      if (mob.type === MobType.Creeper && mob.dead && mob.fuseTimer <= 0 && mob.state === 'fuse') {
        Audio.playExplosion();
        const dist = mob.position.distanceTo(playerPos);
        if (dist < 5) {
          playerDamage += Math.floor(mob.def.damage * (1 - dist / 5));
        }
        // Destroy blocks around explosion
        const ex = Math.floor(mob.position.x);
        const ey = Math.floor(mob.position.y);
        const ez = Math.floor(mob.position.z);
        for (let dy = -2; dy <= 2; dy++) {
          for (let dz2 = -2; dz2 <= 2; dz2++) {
            for (let dx = -2; dx <= 2; dx++) {
              if (dx * dx + dy * dy + dz2 * dz2 > 5) continue;
              const b = world.getBlock(ex + dx, ey + dy, ez + dz2);
              if (b !== BlockType.Air && b !== BlockType.Bedrock && b !== BlockType.Obsidian && b !== BlockType.NetherPortal) {
                world.setBlock(ex + dx, ey + dy, ez + dz2, BlockType.Air);
              }
            }
          }
        }
      }
    }

    // Remove dead mobs
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const mob = this.mobs[i];
      if (mob.dead) {
        this.scene.remove(mob.mesh);
        mob.mesh.traverse(child => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
            if (child.material instanceof THREE.Material) child.material.dispose();
          }
        });
        this.attackCooldowns.delete(mob);
        this.mobs.splice(i, 1);
        continue;
      }
      // Despawn far mobs
      if (mob.position.distanceTo(playerPos) > DESPAWN_RADIUS) {
        this.scene.remove(mob.mesh);
        this.mobs.splice(i, 1);
      }
    }

    return playerDamage;
  }

  private trySpawnAroundPlayer(playerPos: THREE.Vector3, world: World, dimension: string): void {
    if (this.mobs.length >= MAX_MOBS) return;

    // Pick a random position around the player
    const angle = Math.random() * Math.PI * 2;
    const dist = 15 + Math.random() * (SPAWN_RADIUS - 15);
    const sx = Math.floor(playerPos.x + Math.cos(angle) * dist);
    const sz = Math.floor(playerPos.z + Math.sin(angle) * dist);

    // Find ground level
    let groundY = -1;
    for (let y = Math.min(Math.floor(playerPos.y) + 10, CHUNK_HEIGHT - 2); y > 0; y--) {
      if (isSolid(world.getBlock(sx, y, sz)) && world.getBlock(sx, y + 1, sz) === BlockType.Air && world.getBlock(sx, y + 2, sz) === BlockType.Air) {
        groundY = y + 1;
        break;
      }
    }
    if (groundY < 0) return;

    // For nether, also scan upward to find cavern floor
    if (dimension === 'nether') {
      groundY = -1;
      for (let y = 1; y < 80; y++) {
        if (isSolid(world.getBlock(sx, y, sz)) && world.getBlock(sx, y + 1, sz) === BlockType.Air && world.getBlock(sx, y + 2, sz) === BlockType.Air) {
          groundY = y + 1;
          break;
        }
      }
      if (groundY < 0) return;
    }

    // Choose mob type based on dimension
    let type: MobType;
    if (dimension === 'nether') {
      type = MobType.ZombiePigman;
    } else {
      const roll = Math.random();
      if (roll < 0.4) type = MobType.Pig;
      else if (roll < 0.75) type = MobType.Zombie;
      else type = MobType.Creeper;
    }

    const pos = new THREE.Vector3(sx + 0.5, groundY, sz + 0.5);
    const mob = new Mob(type, pos);
    this.mobs.push(mob);
    this.scene.add(mob.mesh);
  }

  // Raycast hit test against mobs
  hitMob(origin: THREE.Vector3, direction: THREE.Vector3, maxDist: number): Mob | null {
    const ray = new THREE.Ray(origin, direction);
    let closest: Mob | null = null;
    let closestDist = maxDist;

    for (const mob of this.mobs) {
      if (mob.dead) continue;
      const bb = mob.getBoundingBox();
      const hit = new THREE.Vector3();
      if (ray.intersectBox(bb, hit)) {
        const d = origin.distanceTo(hit);
        if (d < closestDist) {
          closestDist = d;
          closest = mob;
        }
      }
    }
    return closest;
  }

  hide(): void {
    for (const mob of this.mobs) {
      this.scene.remove(mob.mesh);
    }
  }

  show(): void {
    for (const mob of this.mobs) {
      if (!mob.dead) this.scene.add(mob.mesh);
    }
  }

  dispose(): void {
    for (const mob of this.mobs) {
      this.scene.remove(mob.mesh);
      mob.mesh.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (child.material instanceof THREE.Material) child.material.dispose();
        }
      });
    }
    this.mobs = [];
  }
}
