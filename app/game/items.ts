import * as THREE from 'three';
import { BlockType, getBlockColor, isSolid, CHUNK_HEIGHT } from './voxel';
import type { World } from './world';

const ITEM_SIZE = 0.22;
const PICKUP_RANGE = 1.5;
const MAGNET_RANGE = 3;
const DESPAWN_TIME = 120;
const BOBBLE_SPEED = 2.5;
const BOBBLE_HEIGHT = 0.12;
const SPIN_SPEED = 1.8;

// Block hardness in seconds (time to mine)
export const BLOCK_HARDNESS: Partial<Record<number, number>> = {
  [BlockType.Grass]: 0.6,
  [BlockType.Dirt]: 0.5,
  [BlockType.Stone]: 1.5,
  [BlockType.Sand]: 0.5,
  [BlockType.OakLog]: 1.0,
  [BlockType.OakLeaves]: 0.2,
  [BlockType.Water]: Infinity,
  [BlockType.Cobblestone]: 1.5,
  [BlockType.OakPlanks]: 1.0,
  [BlockType.Glass]: 0.3,
  [BlockType.Bedrock]: Infinity,
  [BlockType.Snow]: 0.2,
  [BlockType.CoalOre]: 1.8,
  [BlockType.IronOre]: 2.0,
  [BlockType.DiamondOre]: 2.5,
  [BlockType.Gravel]: 0.5,
  [BlockType.Obsidian]: 5.0,
  [BlockType.Netherrack]: 0.4,
  [BlockType.SoulSand]: 0.5,
  [BlockType.Glowstone]: 0.3,
  [BlockType.NetherBrick]: 1.5,
  [BlockType.Lava]: Infinity,
  [BlockType.NetherPortal]: Infinity,
};

export function getHardness(block: number): number {
  return BLOCK_HARDNESS[block] ?? 1.0;
}

export class DroppedItem {
  blockType: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  mesh: THREE.Mesh;
  age = 0;
  dead = false;
  private baseY: number;

  constructor(blockType: number, position: THREE.Vector3) {
    this.blockType = blockType;
    this.position = position.clone();
    this.baseY = position.y;
    this.velocity = new THREE.Vector3(
      (Math.random() - 0.5) * 3,
      4 + Math.random() * 2,
      (Math.random() - 0.5) * 3,
    );

    const geo = new THREE.BoxGeometry(ITEM_SIZE, ITEM_SIZE, ITEM_SIZE);
    const color = getBlockColor(blockType);
    const mat = new THREE.MeshLambertMaterial({ color });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.copy(this.position);
  }

  update(dt: number, world: World, playerPos: THREE.Vector3): { pickedUp: boolean } {
    this.age += dt;
    if (this.age > DESPAWN_TIME) {
      this.dead = true;
      return { pickedUp: false };
    }

    // Gravity
    this.velocity.y -= 18 * dt;

    // Apply velocity
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    // Ground collision
    const groundY = Math.floor(this.position.y);
    if (groundY >= 0 && groundY < CHUNK_HEIGHT && isSolid(world.getBlock(
      Math.floor(this.position.x), groundY, Math.floor(this.position.z)
    ))) {
      this.position.y = groundY + 1;
      this.velocity.y = 0;
      this.velocity.x *= 0.8;
      this.velocity.z *= 0.8;
      this.baseY = this.position.y;
    }

    // Magnet toward player
    const dist = this.position.distanceTo(playerPos);
    if (dist < MAGNET_RANGE && this.age > 0.5) {
      const dir = new THREE.Vector3().subVectors(playerPos, this.position).normalize();
      const strength = (1 - dist / MAGNET_RANGE) * 8;
      this.velocity.x += dir.x * strength * dt * 10;
      this.velocity.z += dir.z * strength * dt * 10;
      this.velocity.y += dir.y * strength * dt * 10;
    }

    // Pickup
    if (dist < PICKUP_RANGE && this.age > 0.3) {
      this.dead = true;
      return { pickedUp: true };
    }

    // Bobble and spin
    const bobOffset = Math.sin(this.age * BOBBLE_SPEED) * BOBBLE_HEIGHT;
    this.mesh.position.set(
      this.position.x,
      this.position.y + ITEM_SIZE / 2 + bobOffset,
      this.position.z,
    );
    this.mesh.rotation.y = this.age * SPIN_SPEED;

    return { pickedUp: false };
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    if (this.mesh.material instanceof THREE.Material) this.mesh.material.dispose();
  }
}

export class ItemManager {
  items: DroppedItem[] = [];
  scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  spawnItem(blockType: number, worldPos: THREE.Vector3): void {
    // Don't drop items for air, water, lava, portal, bedrock
    if (blockType === BlockType.Air || blockType === BlockType.Water ||
        blockType === BlockType.Lava || blockType === BlockType.NetherPortal ||
        blockType === BlockType.Bedrock) return;

    const pos = worldPos.clone().addScalar(0.5); // center of block
    const item = new DroppedItem(blockType, pos);
    this.items.push(item);
    this.scene.add(item.mesh);
  }

  update(dt: number, world: World, playerPos: THREE.Vector3): number[] {
    const pickedUp: number[] = [];

    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      const result = item.update(dt, world, playerPos);
      if (result.pickedUp) {
        pickedUp.push(item.blockType);
      }
      if (item.dead) {
        this.scene.remove(item.mesh);
        item.dispose();
        this.items.splice(i, 1);
      }
    }

    return pickedUp;
  }

  dispose(): void {
    for (const item of this.items) {
      this.scene.remove(item.mesh);
      item.dispose();
    }
    this.items = [];
  }
}
