import * as THREE from 'three';

// ---- Constants ----
export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 128;
export const WATER_LEVEL = 28;
export const RENDER_DISTANCE = 8;

// ---- Block Types ----
export enum BlockType {
  Air = 0,
  Grass,
  Dirt,
  Stone,
  Sand,
  OakLog,
  OakLeaves,
  Water,
  Cobblestone,
  OakPlanks,
  Glass,
  Bedrock,
  Snow,
  CoalOre,
  IronOre,
  DiamondOre,
  Gravel,
  Obsidian,
  Netherrack,
  SoulSand,
  Glowstone,
  NetherBrick,
  Lava,
  NetherPortal,
  COUNT,
}

export const HOTBAR_BLOCKS = [
  BlockType.Grass,
  BlockType.Dirt,
  BlockType.Stone,
  BlockType.OakLog,
  BlockType.OakPlanks,
  BlockType.Cobblestone,
  BlockType.Sand,
  BlockType.Glass,
  BlockType.OakLeaves,
];

export const BLOCK_NAMES: Record<number, string> = {
  [BlockType.Grass]: 'Grass',
  [BlockType.Dirt]: 'Dirt',
  [BlockType.Stone]: 'Stone',
  [BlockType.Sand]: 'Sand',
  [BlockType.OakLog]: 'Oak Log',
  [BlockType.OakLeaves]: 'Leaves',
  [BlockType.Cobblestone]: 'Cobble',
  [BlockType.OakPlanks]: 'Planks',
  [BlockType.Glass]: 'Glass',
  [BlockType.Obsidian]: 'Obsidian',
  [BlockType.Netherrack]: 'Nether',
  [BlockType.SoulSand]: 'Soul Sand',
  [BlockType.Glowstone]: 'Glow',
  [BlockType.NetherBrick]: 'N.Brick',
};

export function isTransparent(block: number): boolean {
  return block === BlockType.Air || block === BlockType.Water || block === BlockType.Glass
    || block === BlockType.OakLeaves || block === BlockType.Lava || block === BlockType.NetherPortal;
}

export function isLiquid(block: number): boolean {
  return block === BlockType.Water || block === BlockType.Lava;
}

export function isSolid(block: number): boolean {
  return block !== BlockType.Air && block !== BlockType.Water && block !== BlockType.Lava && block !== BlockType.NetherPortal;
}

// ---- Texture Atlas ----
const ATLAS_TILES = 8;
const TEX_SIZE = 16;
const ATLAS_PX = ATLAS_TILES * TEX_SIZE;

const TEX_GRASS_TOP = 0;
const TEX_GRASS_SIDE = 1;
const TEX_DIRT = 2;
const TEX_STONE = 3;
const TEX_SAND = 4;
const TEX_LOG_SIDE = 5;
const TEX_LOG_TOP = 6;
const TEX_LEAVES = 7;
const TEX_WATER = 8;
const TEX_COBBLE = 9;
const TEX_PLANKS = 10;
const TEX_GLASS = 11;
const TEX_BEDROCK = 12;
const TEX_SNOW = 13;
const TEX_COAL = 14;
const TEX_IRON = 15;
const TEX_DIAMOND = 16;
const TEX_GRAVEL = 17;
const TEX_OBSIDIAN = 18;
const TEX_NETHERRACK = 19;
const TEX_SOUL_SAND = 20;
const TEX_GLOWSTONE = 21;
const TEX_NETHER_BRICK = 22;
const TEX_LAVA = 23;
const TEX_PORTAL = 24;

// [top, bottom, side]
const BLOCK_TEX: Record<number, [number, number, number]> = {
  [BlockType.Grass]: [TEX_GRASS_TOP, TEX_DIRT, TEX_GRASS_SIDE],
  [BlockType.Dirt]: [TEX_DIRT, TEX_DIRT, TEX_DIRT],
  [BlockType.Stone]: [TEX_STONE, TEX_STONE, TEX_STONE],
  [BlockType.Sand]: [TEX_SAND, TEX_SAND, TEX_SAND],
  [BlockType.OakLog]: [TEX_LOG_TOP, TEX_LOG_TOP, TEX_LOG_SIDE],
  [BlockType.OakLeaves]: [TEX_LEAVES, TEX_LEAVES, TEX_LEAVES],
  [BlockType.Water]: [TEX_WATER, TEX_WATER, TEX_WATER],
  [BlockType.Cobblestone]: [TEX_COBBLE, TEX_COBBLE, TEX_COBBLE],
  [BlockType.OakPlanks]: [TEX_PLANKS, TEX_PLANKS, TEX_PLANKS],
  [BlockType.Glass]: [TEX_GLASS, TEX_GLASS, TEX_GLASS],
  [BlockType.Bedrock]: [TEX_BEDROCK, TEX_BEDROCK, TEX_BEDROCK],
  [BlockType.Snow]: [TEX_SNOW, TEX_SNOW, TEX_SNOW],
  [BlockType.CoalOre]: [TEX_COAL, TEX_COAL, TEX_COAL],
  [BlockType.IronOre]: [TEX_IRON, TEX_IRON, TEX_IRON],
  [BlockType.DiamondOre]: [TEX_DIAMOND, TEX_DIAMOND, TEX_DIAMOND],
  [BlockType.Gravel]: [TEX_GRAVEL, TEX_GRAVEL, TEX_GRAVEL],
  [BlockType.Obsidian]: [TEX_OBSIDIAN, TEX_OBSIDIAN, TEX_OBSIDIAN],
  [BlockType.Netherrack]: [TEX_NETHERRACK, TEX_NETHERRACK, TEX_NETHERRACK],
  [BlockType.SoulSand]: [TEX_SOUL_SAND, TEX_SOUL_SAND, TEX_SOUL_SAND],
  [BlockType.Glowstone]: [TEX_GLOWSTONE, TEX_GLOWSTONE, TEX_GLOWSTONE],
  [BlockType.NetherBrick]: [TEX_NETHER_BRICK, TEX_NETHER_BRICK, TEX_NETHER_BRICK],
  [BlockType.Lava]: [TEX_LAVA, TEX_LAVA, TEX_LAVA],
  [BlockType.NetherPortal]: [TEX_PORTAL, TEX_PORTAL, TEX_PORTAL],
};

function seededRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807 + 0) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function drawTexture(ctx: CanvasRenderingContext2D, index: number) {
  const col = index % ATLAS_TILES;
  const row = Math.floor(index / ATLAS_TILES);
  const ox = col * TEX_SIZE;
  const oy = row * TEX_SIZE;
  const rng = seededRandom(index * 7919 + 1);

  const fill = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(ox, oy, TEX_SIZE, TEX_SIZE);
  };

  const noise = (base: [number, number, number], variance: number) => {
    for (let y = 0; y < TEX_SIZE; y++) {
      for (let x = 0; x < TEX_SIZE; x++) {
        const v = Math.floor((rng() - 0.5) * variance);
        const r = Math.max(0, Math.min(255, base[0] + v));
        const g = Math.max(0, Math.min(255, base[1] + v));
        const b = Math.max(0, Math.min(255, base[2] + v));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(ox + x, oy + y, 1, 1);
      }
    }
  };

  switch (index) {
    case TEX_GRASS_TOP:
      noise([74, 140, 42], 30);
      break;
    case TEX_GRASS_SIDE:
      // top 4 rows grass, rest dirt
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor((rng() - 0.5) * 20);
          if (y < 4) {
            const r = Math.max(0, Math.min(255, 74 + v));
            const g = Math.max(0, Math.min(255, 140 + v));
            const b = Math.max(0, Math.min(255, 42 + v));
            ctx.fillStyle = `rgb(${r},${g},${b})`;
          } else {
            const r = Math.max(0, Math.min(255, 134 + v));
            const g = Math.max(0, Math.min(255, 96 + v));
            const b = Math.max(0, Math.min(255, 67 + v));
            ctx.fillStyle = `rgb(${r},${g},${b})`;
          }
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    case TEX_DIRT:
      noise([134, 96, 67], 20);
      break;
    case TEX_STONE:
      noise([128, 128, 128], 25);
      // add some darker cracks
      for (let i = 0; i < 8; i++) {
        const sx = Math.floor(rng() * 14) + 1;
        const sy = Math.floor(rng() * 14) + 1;
        ctx.fillStyle = `rgb(${90 + Math.floor(rng() * 20)},${90 + Math.floor(rng() * 20)},${90 + Math.floor(rng() * 20)})`;
        ctx.fillRect(ox + sx, oy + sy, 2, 1);
      }
      break;
    case TEX_SAND:
      noise([214, 196, 124], 15);
      break;
    case TEX_LOG_SIDE: {
      fill('#6b4226');
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor((rng() - 0.5) * 20);
          const base = (x % 4 === 0) ? 80 : 107;
          const r = Math.max(0, Math.min(255, base + v));
          const g = Math.max(0, Math.min(255, Math.floor(base * 0.6) + v));
          const b = Math.max(0, Math.min(255, Math.floor(base * 0.35) + v));
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    }
    case TEX_LOG_TOP: {
      noise([160, 130, 70], 15);
      // concentric rings
      const cx2 = 8, cy2 = 8;
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const d = Math.sqrt((x - cx2) ** 2 + (y - cy2) ** 2);
          if (Math.floor(d) % 3 === 0) {
            ctx.fillStyle = `rgba(80,55,25,0.5)`;
            ctx.fillRect(ox + x, oy + y, 1, 1);
          }
        }
      }
      break;
    }
    case TEX_LEAVES:
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          if (rng() > 0.25) {
            const v = Math.floor(rng() * 40);
            ctx.fillStyle = `rgb(${30 + v},${100 + v},${20 + v})`;
            ctx.fillRect(ox + x, oy + y, 1, 1);
          } else {
            ctx.fillStyle = `rgb(${20},${70},${15})`;
            ctx.fillRect(ox + x, oy + y, 1, 1);
          }
        }
      }
      break;
    case TEX_WATER:
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor((rng() - 0.5) * 20);
          ctx.fillStyle = `rgba(${40 + v},${90 + v},${200 + v},0.7)`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    case TEX_COBBLE: {
      fill('#888');
      for (let i = 0; i < 20; i++) {
        const sx = Math.floor(rng() * 12);
        const sy = Math.floor(rng() * 12);
        const sw = 2 + Math.floor(rng() * 4);
        const sh = 2 + Math.floor(rng() * 4);
        const v = Math.floor(rng() * 60) + 80;
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(ox + sx, oy + sy, sw, sh);
      }
      // add dark borders
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          if (rng() < 0.1) {
            ctx.fillStyle = `rgba(0,0,0,0.3)`;
            ctx.fillRect(ox + x, oy + y, 1, 1);
          }
        }
      }
      break;
    }
    case TEX_PLANKS: {
      fill('#b58d4c');
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor((rng() - 0.5) * 15);
          const plank = Math.floor(y / 4);
          const base = plank % 2 === 0 ? 181 : 170;
          ctx.fillStyle = `rgb(${base + v},${Math.floor(base * 0.78) + v},${Math.floor(base * 0.42) + v})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      // horizontal lines between planks
      for (let p = 1; p < 4; p++) {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(ox, oy + p * 4, TEX_SIZE, 1);
      }
      break;
    }
    case TEX_GLASS:
      fill('rgba(200,220,255,0.15)');
      ctx.strokeStyle = 'rgba(180,210,240,0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + 0.5, oy + 0.5, TEX_SIZE - 1, TEX_SIZE - 1);
      ctx.strokeRect(ox + 1.5, oy + 1.5, TEX_SIZE - 3, TEX_SIZE - 3);
      break;
    case TEX_BEDROCK:
      noise([50, 50, 50], 30);
      break;
    case TEX_SNOW:
      noise([240, 245, 255], 10);
      break;
    case TEX_COAL:
      noise([128, 128, 128], 20);
      for (let i = 0; i < 6; i++) {
        const sx = 2 + Math.floor(rng() * 10);
        const sy = 2 + Math.floor(rng() * 10);
        ctx.fillStyle = `rgb(${20 + Math.floor(rng() * 20)},${20 + Math.floor(rng() * 20)},${20 + Math.floor(rng() * 20)})`;
        ctx.fillRect(ox + sx, oy + sy, 3, 3);
      }
      break;
    case TEX_IRON:
      noise([128, 128, 128], 20);
      for (let i = 0; i < 5; i++) {
        const sx = 2 + Math.floor(rng() * 10);
        const sy = 2 + Math.floor(rng() * 10);
        ctx.fillStyle = `rgb(${190 + Math.floor(rng() * 20)},${170 + Math.floor(rng() * 20)},${150 + Math.floor(rng() * 20)})`;
        ctx.fillRect(ox + sx, oy + sy, 3, 3);
      }
      break;
    case TEX_DIAMOND:
      noise([128, 128, 128], 20);
      for (let i = 0; i < 5; i++) {
        const sx = 2 + Math.floor(rng() * 10);
        const sy = 2 + Math.floor(rng() * 10);
        ctx.fillStyle = `rgb(${80 + Math.floor(rng() * 20)},${220 + Math.floor(rng() * 30)},${230 + Math.floor(rng() * 25)})`;
        ctx.fillRect(ox + sx, oy + sy, 3, 2);
      }
      break;
    case TEX_GRAVEL:
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = 100 + Math.floor(rng() * 60);
          ctx.fillStyle = `rgb(${v},${v - 10},${v - 15})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    case TEX_OBSIDIAN:
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor(rng() * 12);
          ctx.fillStyle = `rgb(${15 + v},${8 + v},${25 + v})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    case TEX_NETHERRACK:
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor((rng() - 0.5) * 30);
          ctx.fillStyle = `rgb(${110 + v},${32 + Math.floor(v * 0.4)},${32 + Math.floor(v * 0.4)})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    case TEX_SOUL_SAND:
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor((rng() - 0.5) * 20);
          ctx.fillStyle = `rgb(${74 + v},${54 + v},${40 + v})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      // dark "face" depressions
      for (let i = 0; i < 3; i++) {
        const sx = 2 + Math.floor(rng() * 10);
        const sy = 2 + Math.floor(rng() * 10);
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(ox + sx, oy + sy, 3, 3);
      }
      break;
    case TEX_GLOWSTONE: {
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor(rng() * 40);
          ctx.fillStyle = `rgb(${212 + v},${180 + Math.floor(v * 0.5)},${60 + v})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      // bright spots
      for (let i = 0; i < 6; i++) {
        const sx = Math.floor(rng() * 14);
        const sy = Math.floor(rng() * 14);
        ctx.fillStyle = `rgba(255,240,150,0.6)`;
        ctx.fillRect(ox + sx, oy + sy, 2, 2);
      }
      break;
    }
    case TEX_NETHER_BRICK: {
      fill('#2e1519');
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor((rng() - 0.5) * 15);
          const brick_y = y % 8;
          const brick_x = (Math.floor(y / 8) % 2 === 0) ? x % 8 : (x + 4) % 8;
          const isMortar = brick_y === 0 || brick_x === 0;
          if (isMortar) {
            ctx.fillStyle = `rgb(${20 + v},${10 + v},${12 + v})`;
          } else {
            ctx.fillStyle = `rgb(${46 + v},${21 + v},${25 + v})`;
          }
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    }
    case TEX_LAVA:
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor(rng() * 40);
          const bright = rng() > 0.7;
          if (bright) {
            ctx.fillStyle = `rgb(${255},${180 + v},${40 + v})`;
          } else {
            ctx.fillStyle = `rgb(${200 + v},${80 + Math.floor(v * 0.5)},${10})`;
          }
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    case TEX_PORTAL:
      for (let y = 0; y < TEX_SIZE; y++) {
        for (let x = 0; x < TEX_SIZE; x++) {
          const v = Math.floor(rng() * 50);
          const swirl = Math.sin(x * 0.8 + y * 0.5) * 30;
          ctx.fillStyle = `rgb(${80 + v + Math.floor(swirl)},${20 + Math.floor(v * 0.3)},${160 + v})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
  }
}

export function createTextureAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_PX;
  canvas.height = ATLAS_PX;
  const ctx = canvas.getContext('2d')!;

  // Black background
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, ATLAS_PX, ATLAS_PX);

  for (let i = 0; i < 25; i++) {
    drawTexture(ctx, i);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function getBlockColor(block: number): string {
  switch (block) {
    case BlockType.Grass: return '#4a8c2a';
    case BlockType.Dirt: return '#866043';
    case BlockType.Stone: return '#808080';
    case BlockType.Sand: return '#d4c47c';
    case BlockType.OakLog: return '#6b4226';
    case BlockType.OakLeaves: return '#3a7a2a';
    case BlockType.Cobblestone: return '#7a7a7a';
    case BlockType.OakPlanks: return '#b58d4c';
    case BlockType.Glass: return '#c8dcff';
    case BlockType.Obsidian: return '#1a0a2e';
    case BlockType.Netherrack: return '#6e2020';
    case BlockType.SoulSand: return '#4a3628';
    case BlockType.Glowstone: return '#d4a017';
    case BlockType.NetherBrick: return '#2e1519';
    default: return '#888';
  }
}

// ---- Chunk ----
export class Chunk {
  cx: number;
  cz: number;
  blocks: Uint8Array;
  mesh: THREE.Mesh | null = null;
  waterMesh: THREE.Mesh | null = null;
  dirty = true;

  constructor(cx: number, cz: number) {
    this.cx = cx;
    this.cz = cz;
    this.blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
  }

  index(x: number, y: number, z: number): number {
    return y * CHUNK_SIZE * CHUNK_SIZE + z * CHUNK_SIZE + x;
  }

  getBlock(x: number, y: number, z: number): number {
    if (x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE || y < 0 || y >= CHUNK_HEIGHT) return BlockType.Air;
    return this.blocks[this.index(x, y, z)];
  }

  setBlock(x: number, y: number, z: number, type: number): void {
    if (x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE || y < 0 || y >= CHUNK_HEIGHT) return;
    this.blocks[this.index(x, y, z)] = type;
    this.dirty = true;
  }
}

// ---- Meshing ----
// Face data: [dx, dy, dz, vertices (4x3), normal (3)]
type FaceDef = {
  dir: [number, number, number];
  corners: [number, number, number][];
  uvs: [number, number][];
};

const FACES: FaceDef[] = [
  // Top (+Y)
  {
    dir: [0, 1, 0],
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  // Bottom (-Y)
  {
    dir: [0, -1, 0],
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  // North (-Z)
  {
    dir: [0, 0, -1],
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  // South (+Z)
  {
    dir: [0, 0, 1],
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  // East (+X)
  {
    dir: [1, 0, 0],
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  // West (-X)
  {
    dir: [-1, 0, 0],
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
];

function getAO(s1: boolean, s2: boolean, c: boolean): number {
  if (s1 && s2) return 0;
  return 3 - (Number(s1) + Number(s2) + Number(c));
}

const AO_CURVE = [0.4, 0.6, 0.8, 1.0];

// AO neighbor offsets for each face and each vertex
// For a face with direction (dx, dy, dz), each vertex has 3 neighbors to check
// These are relative to the neighbor block position
function getAONeighbors(faceIdx: number): [number, number, number][][] {
  // For each of 4 vertices, return 3 offsets [side1, side2, corner]
  // These are in world-relative coordinates from the block being checked
  const f = FACES[faceIdx];
  const [dx, dy, dz] = f.dir;
  const result: [number, number, number][][] = [];

  for (let vi = 0; vi < 4; vi++) {
    const [cx, cy, cz] = f.corners[vi];
    // Determine which edges this vertex is on relative to the face
    const offsets: [number, number, number][] = [];

    if (dy !== 0) {
      // Horizontal face (top/bottom)
      const ex = cx === 0 ? -1 : 1;
      const ez = cz === 0 ? -1 : 1;
      offsets.push([ex + dx, dy, dz]);     // side1
      offsets.push([dx, dy, ez + dz]);     // side2
      offsets.push([ex + dx, dy, ez + dz]); // corner
    } else if (dx !== 0) {
      // X-facing face
      const ey = cy === 0 ? -1 : 1;
      const ez = cz === 0 ? -1 : 1;
      offsets.push([dx, ey, 0]);     // side1
      offsets.push([dx, 0, ez]);     // side2
      offsets.push([dx, ey, ez]);    // corner
    } else {
      // Z-facing face
      const ex = cx === 0 ? -1 : 1;
      const ey = cy === 0 ? -1 : 1;
      offsets.push([0, ey, dz]);     // side1
      offsets.push([ex, 0, dz]);     // side2
      offsets.push([ex, ey, dz]);    // corner
    }
    result.push(offsets);
  }
  return result;
}

// Pre-compute AO neighbors for each face
const FACE_AO_NEIGHBORS = FACES.map((_, i) => getAONeighbors(i));

export function buildChunkMesh(
  chunk: Chunk,
  getWorldBlock: (wx: number, wy: number, wz: number) => number,
  material: THREE.Material,
  waterMaterial: THREE.Material,
): { mesh: THREE.Mesh; waterMesh: THREE.Mesh } {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const wPositions: number[] = [];
  const wNormals: number[] = [];
  const wUvs: number[] = [];
  const wIndices: number[] = [];

  let vertCount = 0;
  let wVertCount = 0;

  const worldX = chunk.cx * CHUNK_SIZE;
  const worldZ = chunk.cz * CHUNK_SIZE;

  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const block = chunk.getBlock(x, y, z);
        if (block === BlockType.Air) continue;

        const wx = worldX + x;
        const wz = worldZ + z;

        const blockIsLiquid = isLiquid(block);

        for (let fi = 0; fi < 6; fi++) {
          const face = FACES[fi];
          const [dx, dy, dz] = face.dir;
          const nx = x + dx;
          const ny = y + dy;
          const nz = z + dz;

          let neighbor: number;
          if (nx >= 0 && nx < CHUNK_SIZE && nz >= 0 && nz < CHUNK_SIZE && ny >= 0 && ny < CHUNK_HEIGHT) {
            neighbor = chunk.getBlock(nx, ny, nz);
          } else {
            neighbor = getWorldBlock(wx + dx, ny, wz + dz);
          }

          // Skip face if neighbor is same type (for liquids) or opaque
          if (blockIsLiquid) {
            if (neighbor === block) continue; // same liquid type
            if (!isTransparent(neighbor)) continue;
          } else {
            if (!isTransparent(neighbor)) continue;
            if (neighbor === block) continue; // same transparent block
          }

          // Get texture index
          const texInfo = BLOCK_TEX[block];
          let texIdx = texInfo ? texInfo[2] : 0; // side by default
          if (fi === 0) texIdx = texInfo ? texInfo[0] : 0; // top
          else if (fi === 1) texIdx = texInfo ? texInfo[1] : 0; // bottom

          const tcol = texIdx % ATLAS_TILES;
          const trow = Math.floor(texIdx / ATLAS_TILES);
          const u0 = tcol / ATLAS_TILES;
          const u1 = (tcol + 1) / ATLAS_TILES;
          const v0 = 1 - (trow + 1) / ATLAS_TILES;
          const v1 = 1 - trow / ATLAS_TILES;

          if (blockIsLiquid) {
            // Liquid mesh (water/lava) - no AO
            for (let vi = 0; vi < 4; vi++) {
              const [cx2, cy2, cz2] = face.corners[vi];
              wPositions.push(wx + cx2, y + cy2 - (fi === 0 ? 0.1 : 0), wz + cz2);
              wNormals.push(dx, dy, dz);
              const [su, sv] = face.uvs[vi];
              wUvs.push(u0 + su * (u1 - u0), v0 + sv * (v1 - v0));
            }
            wIndices.push(wVertCount, wVertCount + 1, wVertCount + 2, wVertCount, wVertCount + 2, wVertCount + 3);
            wVertCount += 4;
          } else {
            // Compute AO for each vertex
            const aoNeighbors = FACE_AO_NEIGHBORS[fi];
            const ao: number[] = [];
            for (let vi = 0; vi < 4; vi++) {
              const offsets = aoNeighbors[vi];
              const s1 = isSolid(getWorldBlock(wx + offsets[0][0], y + offsets[0][1], wz + offsets[0][2]));
              const s2 = isSolid(getWorldBlock(wx + offsets[1][0], y + offsets[1][1], wz + offsets[1][2]));
              const c = isSolid(getWorldBlock(wx + offsets[2][0], y + offsets[2][1], wz + offsets[2][2]));
              ao.push(getAO(s1, s2, c));
            }

            for (let vi = 0; vi < 4; vi++) {
              const [cx2, cy2, cz2] = face.corners[vi];
              positions.push(wx + cx2, y + cy2, wz + cz2);
              normals.push(dx, dy, dz);
              const [su, sv] = face.uvs[vi];
              uvs.push(u0 + su * (u1 - u0), v0 + sv * (v1 - v0));
              const aoVal = AO_CURVE[ao[vi]];
              colors.push(aoVal, aoVal, aoVal);
            }

            // Fix AO anisotropy - flip quad if needed
            if (ao[0] + ao[2] > ao[1] + ao[3]) {
              indices.push(vertCount + 1, vertCount + 2, vertCount + 3, vertCount + 1, vertCount + 3, vertCount);
            } else {
              indices.push(vertCount, vertCount + 1, vertCount + 2, vertCount, vertCount + 2, vertCount + 3);
            }
            vertCount += 4;
          }
        }
      }
    }
  }

  // Build solid geometry
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mesh = new THREE.Mesh(geo, material);

  // Build water geometry
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPositions, 3));
  wGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wNormals, 3));
  wGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUvs, 2));
  wGeo.setIndex(wIndices);
  const waterMesh = new THREE.Mesh(wGeo, waterMaterial);

  return { mesh, waterMesh };
}
