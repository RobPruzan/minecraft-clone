import { createNoise2D, createNoise3D } from 'simplex-noise';
import {
  Chunk,
  CHUNK_SIZE,
  CHUNK_HEIGHT,
  WATER_LEVEL,
  BlockType,
  buildChunkMesh,
  RENDER_DISTANCE,
  isLiquid,
  isSolid,
} from './voxel';
import * as THREE from 'three';

export type Dimension = 'overworld' | 'nether';

const NETHER_LAVA_LEVEL = 20;

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class World {
  chunks = new Map<string, Chunk>();
  scene: THREE.Scene;
  dimension: Dimension;
  material!: THREE.MeshLambertMaterial;
  waterMaterial!: THREE.MeshLambertMaterial;
  visible = true;

  private noise2D: ReturnType<typeof createNoise2D>;
  private noise2D2: ReturnType<typeof createNoise2D>;
  private noise3D: ReturnType<typeof createNoise3D>;
  private treeNoise: ReturnType<typeof createNoise2D>;

  constructor(scene: THREE.Scene, atlas: THREE.CanvasTexture, dimension: Dimension = 'overworld') {
    this.scene = scene;
    this.dimension = dimension;

    const baseSeed = dimension === 'nether' ? 5555 : 42;
    const rng = mulberry32(baseSeed);
    this.noise2D = createNoise2D(rng);
    this.noise2D2 = createNoise2D(mulberry32(baseSeed + 95));
    this.noise3D = createNoise3D(mulberry32(baseSeed + 957));
    this.treeNoise = createNoise2D(mulberry32(baseSeed + 7735));

    this.material = new THREE.MeshLambertMaterial({
      map: atlas,
      vertexColors: true,
      side: THREE.FrontSide,
    });

    this.waterMaterial = new THREE.MeshLambertMaterial({
      map: atlas,
      transparent: true,
      opacity: dimension === 'nether' ? 0.8 : 0.6,
      side: THREE.DoubleSide,
    });
  }

  static key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  getChunk(cx: number, cz: number): Chunk | undefined {
    return this.chunks.get(World.key(cx, cz));
  }

  getBlock(wx: number, wy: number, wz: number): number {
    if (wy < 0 || wy >= CHUNK_HEIGHT) return BlockType.Air;
    const cx = Math.floor(wx / CHUNK_SIZE);
    const cz = Math.floor(wz / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return BlockType.Air;
    const lx = ((wx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((wz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    return chunk.getBlock(lx, wy, lz);
  }

  setBlock(wx: number, wy: number, wz: number, type: number): void {
    if (wy < 0 || wy >= CHUNK_HEIGHT) return;
    const cx = Math.floor(wx / CHUNK_SIZE);
    const cz = Math.floor(wz / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return;
    const lx = ((wx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((wz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    chunk.setBlock(lx, wy, lz, type);
    chunk.dirty = true;

    if (lx === 0) { const n = this.getChunk(cx - 1, cz); if (n) n.dirty = true; }
    if (lx === CHUNK_SIZE - 1) { const n = this.getChunk(cx + 1, cz); if (n) n.dirty = true; }
    if (lz === 0) { const n = this.getChunk(cx, cz - 1); if (n) n.dirty = true; }
    if (lz === CHUNK_SIZE - 1) { const n = this.getChunk(cx, cz + 1); if (n) n.dirty = true; }

    this.rebuildDirtyChunks();
  }

  private octaveNoise2D(x: number, z: number, octaves: number, scale: number, persistence: number, lacunarity: number): number {
    let value = 0;
    let amplitude = 1;
    let frequency = scale;
    let max = 0;
    for (let i = 0; i < octaves; i++) {
      value += this.noise2D(x * frequency, z * frequency) * amplitude;
      max += amplitude;
      amplitude *= persistence;
      frequency *= lacunarity;
    }
    return value / max;
  }

  private getHeight(wx: number, wz: number): number {
    const base = this.octaveNoise2D(wx, wz, 6, 0.003, 0.5, 2.0);
    const mountain = this.octaveNoise2D(wx + 1000, wz + 1000, 4, 0.001, 0.5, 2.0);
    const mountainFactor = Math.max(0, mountain) * 2;
    const detail = this.noise2D2(wx * 0.02, wz * 0.02) * 3;
    const height = 40 + base * 20 + mountainFactor * 25 + detail;
    return Math.floor(Math.max(1, Math.min(CHUNK_HEIGHT - 10, height)));
  }

  generateChunk(cx: number, cz: number): Chunk {
    if (this.dimension === 'nether') {
      return this.generateNetherChunk(cx, cz);
    }
    return this.generateOverworldChunk(cx, cz);
  }

  private generateOverworldChunk(cx: number, cz: number): Chunk {
    const chunk = new Chunk(cx, cz);
    const wx0 = cx * CHUNK_SIZE;
    const wz0 = cz * CHUNK_SIZE;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = wx0 + lx;
        const wz = wz0 + lz;
        const height = this.getHeight(wx, wz);

        chunk.setBlock(lx, 0, lz, BlockType.Bedrock);

        for (let y = 1; y < height - 4; y++) {
          const cave = this.noise3D(wx * 0.05, y * 0.05, wz * 0.05);
          const cave2 = this.noise3D(wx * 0.03 + 500, y * 0.05 + 500, wz * 0.03 + 500);
          if (cave > 0.5 || cave2 > 0.6) continue;

          const oreNoise = this.noise3D(wx * 0.1 + 200, y * 0.1, wz * 0.1 + 200);
          if (y < 16 && oreNoise > 0.7) {
            chunk.setBlock(lx, y, lz, BlockType.DiamondOre);
          } else if (y < 40 && oreNoise > 0.6) {
            chunk.setBlock(lx, y, lz, BlockType.IronOre);
          } else if (y < 60 && oreNoise > 0.55) {
            chunk.setBlock(lx, y, lz, BlockType.CoalOre);
          } else {
            chunk.setBlock(lx, y, lz, BlockType.Stone);
          }
        }

        for (let y = Math.max(1, height - 4); y < height; y++) {
          if (height <= WATER_LEVEL + 2) {
            chunk.setBlock(lx, y, lz, BlockType.Sand);
          } else {
            chunk.setBlock(lx, y, lz, BlockType.Dirt);
          }
        }

        if (height > WATER_LEVEL + 2) {
          chunk.setBlock(lx, height, lz, BlockType.Grass);
        } else {
          chunk.setBlock(lx, height, lz, BlockType.Sand);
        }

        for (let y = height + 1; y <= WATER_LEVEL; y++) {
          if (chunk.getBlock(lx, y, lz) === BlockType.Air) {
            chunk.setBlock(lx, y, lz, BlockType.Water);
          }
        }

        if (height < WATER_LEVEL - 2) {
          const gravelNoise = this.noise2D2(wx * 0.1 + 300, wz * 0.1 + 300);
          if (gravelNoise > 0.5) {
            chunk.setBlock(lx, height, lz, BlockType.Gravel);
          }
        }
      }
    }

    // Trees
    for (let lz = 2; lz < CHUNK_SIZE - 2; lz++) {
      for (let lx = 2; lx < CHUNK_SIZE - 2; lx++) {
        const wx = wx0 + lx;
        const wz = wz0 + lz;
        const height = this.getHeight(wx, wz);
        if (height <= WATER_LEVEL + 2) continue;
        if (chunk.getBlock(lx, height, lz) !== BlockType.Grass) continue;
        const treeVal = this.treeNoise(wx * 0.5, wz * 0.5);
        if (treeVal > 0.75) {
          this.placeTree(chunk, lx, height + 1, lz);
        }
      }
    }

    // Structures - villages and isolated buildings
    const structNoise = this.noise2D(cx * 0.7 + 1000, cz * 0.7 + 1000);
    const villageNoise = this.noise2D(cx * 0.15 + 2000, cz * 0.15 + 2000);

    if (villageNoise > 0.55) {
      // Village! Place multiple buildings
      const buildingCount = 2 + Math.floor(Math.abs(this.noise2D(cx * 2.1, cz * 2.1)) * 4);
      const positions: [number, number][] = [];

      for (let b = 0; b < buildingCount; b++) {
        const bx = 1 + Math.floor(Math.abs(this.noise2D(cx * 4.1 + b * 7.3, cz * 4.1 + b * 3.7)) * (CHUNK_SIZE - 8));
        const bz = 1 + Math.floor(Math.abs(this.noise2D(cx * 4.7 + b * 5.1, cz * 4.7 + b * 9.3)) * (CHUNK_SIZE - 8));
        if (bx >= CHUNK_SIZE - 6 || bz >= CHUNK_SIZE - 6) continue;

        // Check not too close to other buildings
        const tooClose = positions.some(([px, pz]) => Math.abs(px - bx) < 6 && Math.abs(pz - bz) < 6);
        if (tooClose) continue;

        const bheight = this.getHeight(wx0 + bx, wz0 + bz);
        if (bheight <= WATER_LEVEL + 3) continue;

        positions.push([bx, bz]);
        const btype = Math.floor(Math.abs(this.noise2D(cx * 6.3 + b * 2.9, cz * 6.3 + b * 4.1)) * 5);

        // Flatten ground around building
        for (let dx = -1; dx < 7; dx++) {
          for (let dz = -1; dz < 7; dz++) {
            const fx = bx + dx, fz = bz + dz;
            if (fx >= 0 && fx < CHUNK_SIZE && fz >= 0 && fz < CHUNK_SIZE) {
              chunk.setBlock(fx, bheight, fz, BlockType.Grass);
              // Clear trees/blocks above
              for (let fy = bheight + 1; fy < bheight + 10; fy++) {
                if (chunk.getBlock(fx, fy, fz) !== BlockType.Air) {
                  chunk.setBlock(fx, fy, fz, BlockType.Air);
                }
              }
            }
          }
        }

        // Place path (dirt) connecting buildings
        if (positions.length > 1) {
          const [prevX, prevZ] = positions[positions.length - 2];
          const steps = Math.max(Math.abs(bx - prevX), Math.abs(bz - prevZ));
          for (let s = 0; s <= steps; s++) {
            const px = Math.round(prevX + (bx - prevX) * s / steps);
            const pz = Math.round(prevZ + (bz - prevZ) * s / steps);
            if (px >= 0 && px < CHUNK_SIZE && pz >= 0 && pz < CHUNK_SIZE) {
              const ph = this.getHeight(wx0 + px, wz0 + pz);
              chunk.setBlock(px, ph, pz, BlockType.Gravel);
              if (px + 1 < CHUNK_SIZE) chunk.setBlock(px + 1, ph, pz, BlockType.Gravel);
            }
          }
        }

        if (btype === 0 || btype === 1) {
          this.placeHouse(chunk, bx, bheight + 1, bz);
        } else if (btype === 2) {
          this.placeTower(chunk, bx, bheight + 1, bz);
        } else if (btype === 3) {
          this.placeWell(chunk, bx, bheight, bz);
        } else {
          // Small garden/farm
          for (let dx = 0; dx < 4; dx++) {
            for (let dz = 0; dz < 4; dz++) {
              if (bx + dx < CHUNK_SIZE && bz + dz < CHUNK_SIZE) {
                chunk.setBlock(bx + dx, bheight, bz + dz, BlockType.Dirt);
              }
            }
          }
          // Fence posts
          chunk.setBlock(bx, bheight + 1, bz, BlockType.OakLog);
          chunk.setBlock(bx + 3, bheight + 1, bz, BlockType.OakLog);
          chunk.setBlock(bx, bheight + 1, bz + 3, BlockType.OakLog);
          chunk.setBlock(bx + 3, bheight + 1, bz + 3, BlockType.OakLog);
        }
      }
    } else if (structNoise > 0.65) {
      // Isolated structure
      const sx = 4 + Math.floor(Math.abs(this.noise2D(cx * 3.1, cz * 3.1)) * 8);
      const sz = 4 + Math.floor(Math.abs(this.noise2D(cx * 3.7, cz * 3.7)) * 8);
      const sheight = this.getHeight(wx0 + sx, wz0 + sz);
      if (sheight > WATER_LEVEL + 3 && sx < CHUNK_SIZE - 6 && sz < CHUNK_SIZE - 6) {
        const structType = Math.floor(Math.abs(this.noise2D(cx * 5.3, cz * 5.3)) * 4);
        if (structType === 0) {
          this.placeHouse(chunk, sx, sheight + 1, sz);
        } else if (structType === 1) {
          this.placeTower(chunk, sx, sheight + 1, sz);
        } else if (structType === 2) {
          this.placeWell(chunk, sx, sheight, sz);
        } else {
          this.placeRuin(chunk, sx, sheight + 1, sz);
        }
      }
    }

    this.chunks.set(World.key(cx, cz), chunk);
    return chunk;
  }

  private placeHouse(chunk: Chunk, x: number, y: number, z: number): void {
    const w = 5, d = 5, h = 4;
    // Foundation and floor
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < d; dz++) {
        chunk.setBlock(x + dx, y - 1, z + dz, BlockType.Cobblestone);
        chunk.setBlock(x + dx, y, z + dz, BlockType.OakPlanks);
      }
    }
    // Walls
    for (let dy = 1; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          const isWall = dx === 0 || dx === w - 1 || dz === 0 || dz === d - 1;
          if (isWall) {
            // Door opening
            if (dx === 2 && dz === 0 && dy < 3) continue;
            // Window
            if (dy === 2 && ((dx === 2 && dz === d - 1) || (dz === 2 && (dx === 0 || dx === w - 1)))) {
              chunk.setBlock(x + dx, y + dy, z + dz, BlockType.Glass);
              continue;
            }
            chunk.setBlock(x + dx, y + dy, z + dz, BlockType.OakPlanks);
          } else {
            // Clear interior
            chunk.setBlock(x + dx, y + dy, z + dz, BlockType.Air);
          }
        }
      }
    }
    // Roof (pyramid-ish)
    for (let dx = -1; dx <= w; dx++) {
      for (let dz = -1; dz <= d; dz++) {
        if (x + dx >= 0 && x + dx < CHUNK_SIZE && z + dz >= 0 && z + dz < CHUNK_SIZE) {
          chunk.setBlock(x + dx, y + h, z + dz, BlockType.OakLog);
        }
      }
    }
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < d; dz++) {
        chunk.setBlock(x + dx, y + h + 1, z + dz, BlockType.OakLog);
      }
    }
    // Light inside
    chunk.setBlock(x + 2, y + 3, z + 2, BlockType.Glowstone);
  }

  private placeTower(chunk: Chunk, x: number, y: number, z: number): void {
    const size = 3, height = 8;
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < size; dx++) {
        for (let dz = 0; dz < size; dz++) {
          const isWall = dx === 0 || dx === size - 1 || dz === 0 || dz === size - 1;
          if (isWall) {
            // Door at bottom
            if (dx === 1 && dz === 0 && dy < 2) continue;
            chunk.setBlock(x + dx, y + dy, z + dz, BlockType.Cobblestone);
          } else {
            chunk.setBlock(x + dx, y + dy, z + dz, BlockType.Air);
          }
        }
      }
    }
    // Battlements on top
    for (let dx = -1; dx <= size; dx++) {
      for (let dz = -1; dz <= size; dz++) {
        if (x + dx >= 0 && x + dx < CHUNK_SIZE && z + dz >= 0 && z + dz < CHUNK_SIZE) {
          chunk.setBlock(x + dx, y + height, z + dz, BlockType.Cobblestone);
          // Crenellations
          if ((dx + dz) % 2 === 0 && (dx === -1 || dx === size || dz === -1 || dz === size)) {
            chunk.setBlock(x + dx, y + height + 1, z + dz, BlockType.Cobblestone);
          }
        }
      }
    }
    // Light on top
    chunk.setBlock(x + 1, y + height + 1, z + 1, BlockType.Glowstone);
  }

  private placeWell(chunk: Chunk, x: number, y: number, z: number): void {
    // Dig down
    for (let dy = -3; dy <= 0; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        for (let dz = 0; dz < 3; dz++) {
          if (dx === 0 || dx === 2 || dz === 0 || dz === 2) {
            chunk.setBlock(x + dx, y + dy, z + dz, BlockType.Cobblestone);
          } else {
            chunk.setBlock(x + dx, y + dy, z + dz, dy < 0 ? BlockType.Water : BlockType.Air);
          }
        }
      }
    }
    // Posts and roof
    chunk.setBlock(x, y + 1, z, BlockType.OakLog);
    chunk.setBlock(x + 2, y + 1, z, BlockType.OakLog);
    chunk.setBlock(x, y + 1, z + 2, BlockType.OakLog);
    chunk.setBlock(x + 2, y + 1, z + 2, BlockType.OakLog);
    for (let dx = 0; dx < 3; dx++) {
      for (let dz = 0; dz < 3; dz++) {
        chunk.setBlock(x + dx, y + 2, z + dz, BlockType.OakPlanks);
      }
    }
  }

  private placeRuin(chunk: Chunk, x: number, y: number, z: number): void {
    const w = 4 + Math.floor(Math.abs(this.treeNoise(x, z)) * 3);
    const d = 4 + Math.floor(Math.abs(this.treeNoise(z, x)) * 3);
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < d; dz++) {
        if (x + dx >= CHUNK_SIZE || z + dz >= CHUNK_SIZE) continue;
        const isWall = dx === 0 || dx === w - 1 || dz === 0 || dz === d - 1;
        if (!isWall) continue;
        // Broken walls - random height
        const wallH = 1 + Math.floor(Math.abs(this.noise2D((x + dx) * 2.3, (z + dz) * 2.3)) * 4);
        for (let dy = 0; dy < wallH; dy++) {
          // Random gaps
          if (this.noise2D((x + dx) * 5.0 + dy, (z + dz) * 5.0) > 0.3) {
            chunk.setBlock(x + dx, y + dy, z + dz, BlockType.Cobblestone);
          }
        }
        // Mossy floor
        chunk.setBlock(x + dx, y - 1, z + dz, BlockType.Cobblestone);
      }
    }
  }

  private generateNetherChunk(cx: number, cz: number): Chunk {
    const chunk = new Chunk(cx, cz);
    const wx0 = cx * CHUNK_SIZE;
    const wz0 = cz * CHUNK_SIZE;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = wx0 + lx;
        const wz = wz0 + lz;

        // Floor and ceiling heights from noise
        const floorNoise = this.octaveNoise2D(wx, wz, 3, 0.01, 0.5, 2.0);
        const ceilNoise = this.octaveNoise2D(wx + 500, wz + 500, 3, 0.008, 0.5, 2.0);
        const floorH = Math.floor(28 + floorNoise * 12);
        const ceilH = Math.floor(90 + ceilNoise * 10);

        // Bedrock floor and ceiling
        chunk.setBlock(lx, 0, lz, BlockType.Bedrock);
        chunk.setBlock(lx, 127, lz, BlockType.Bedrock);

        // Netherrack floor
        for (let y = 1; y <= floorH; y++) {
          // Carve some caves in the floor
          const cave = this.noise3D(wx * 0.06, y * 0.08, wz * 0.06);
          if (cave > 0.55 && y > 5 && y < floorH - 1) continue;
          chunk.setBlock(lx, y, lz, BlockType.Netherrack);
        }

        // Netherrack ceiling
        for (let y = ceilH; y < 127; y++) {
          chunk.setBlock(lx, y, lz, BlockType.Netherrack);
        }

        // Stalactites / stalagmites from 3D noise
        for (let y = floorH + 1; y < ceilH; y++) {
          const density = this.noise3D(wx * 0.04, y * 0.04, wz * 0.04);
          if (density > 0.45) {
            chunk.setBlock(lx, y, lz, BlockType.Netherrack);
          }
        }

        // Lava ocean fills open space below lava level
        for (let y = 1; y <= NETHER_LAVA_LEVEL; y++) {
          if (chunk.getBlock(lx, y, lz) === BlockType.Air) {
            chunk.setBlock(lx, y, lz, BlockType.Lava);
          }
        }

        // Soul sand patches on the floor
        const soulNoise = this.noise2D2(wx * 0.08 + 100, wz * 0.08 + 100);
        if (soulNoise > 0.4) {
          // Find the top of the floor
          for (let y = floorH; y >= 1; y--) {
            if (chunk.getBlock(lx, y, lz) === BlockType.Netherrack) {
              // Check if the block above is air (surface block)
              if (chunk.getBlock(lx, y + 1, lz) === BlockType.Air || isLiquid(chunk.getBlock(lx, y + 1, lz))) {
                if (!isLiquid(chunk.getBlock(lx, y, lz))) {
                  chunk.setBlock(lx, y, lz, BlockType.SoulSand);
                }
              }
              break;
            }
          }
        }

        // Glowstone on ceiling
        const glowNoise = this.noise2D2(wx * 0.15 + 200, wz * 0.15 + 200);
        if (glowNoise > 0.6) {
          // Find the bottom of the ceiling
          for (let y = ceilH; y < 127; y++) {
            if (chunk.getBlock(lx, y, lz) === BlockType.Netherrack) {
              if (y > 0 && chunk.getBlock(lx, y - 1, lz) === BlockType.Air) {
                chunk.setBlock(lx, y, lz, BlockType.Glowstone);
                // Hang down 1-2 blocks
                if (this.noise2D(wx * 0.3, wz * 0.3) > 0.3) {
                  chunk.setBlock(lx, y - 1, lz, BlockType.Glowstone);
                }
              }
              break;
            }
          }
        }

        // Nether brick structures (scattered pillars)
        const structNoise = this.noise2D(wx * 0.02 + 300, wz * 0.02 + 300);
        if (structNoise > 0.7) {
          const struct3D = this.noise3D(wx * 0.08 + 300, 50 * 0.08, wz * 0.08 + 300);
          if (struct3D > 0.3) {
            for (let y = floorH - 2; y < Math.min(floorH + 12, ceilH); y++) {
              if (y > 0 && y < CHUNK_HEIGHT) {
                chunk.setBlock(lx, y, lz, BlockType.NetherBrick);
              }
            }
          }
        }
      }
    }

    this.chunks.set(World.key(cx, cz), chunk);
    return chunk;
  }

  private placeTree(chunk: Chunk, x: number, y: number, z: number): void {
    const trunkHeight = 4 + Math.floor(Math.abs(this.treeNoise(x * 10, z * 10)) * 3);
    for (let dy = 0; dy < trunkHeight; dy++) {
      if (y + dy < CHUNK_HEIGHT) chunk.setBlock(x, y + dy, z, BlockType.OakLog);
    }
    const canopyStart = y + trunkHeight - 2;
    const canopyEnd = y + trunkHeight + 1;
    for (let dy2 = canopyStart; dy2 <= canopyEnd; dy2++) {
      const radius = dy2 < canopyEnd ? 2 : 1;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz2 = -radius; dz2 <= radius; dz2++) {
          if (dx === 0 && dz2 === 0 && dy2 < y + trunkHeight) continue;
          if (Math.abs(dx) === radius && Math.abs(dz2) === radius && Math.random() > 0.5) continue;
          const nx = x + dx;
          const nz = z + dz2;
          if (nx >= 0 && nx < CHUNK_SIZE && nz >= 0 && nz < CHUNK_SIZE && dy2 < CHUNK_HEIGHT) {
            if (chunk.getBlock(nx, dy2, nz) === BlockType.Air) {
              chunk.setBlock(nx, dy2, nz, BlockType.OakLeaves);
            }
          }
        }
      }
    }
  }

  // Place a nether portal frame at world coordinates
  placePortal(wx: number, wy: number, wz: number): void {
    // Portal is 4 wide (x), 5 tall (y), 1 deep (z)
    // Frame is obsidian, interior is portal blocks
    for (let dy = 0; dy < 5; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const isFrame = dx === 0 || dx === 3 || dy === 0 || dy === 4;
        const isCorner = (dx === 0 || dx === 3) && (dy === 0 || dy === 4);
        if (isCorner) continue; // skip corners like real MC
        if (isFrame) {
          this.setBlockDirect(wx + dx, wy + dy, wz, BlockType.Obsidian);
        } else {
          this.setBlockDirect(wx + dx, wy + dy, wz, BlockType.NetherPortal);
        }
      }
    }
    // Clear space in front and behind portal
    for (let dy = 0; dy < 5; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const b1 = this.getBlock(wx + dx, wy + dy, wz - 1);
        if (b1 !== BlockType.Air && b1 !== BlockType.NetherPortal && b1 !== BlockType.Obsidian) {
          this.setBlockDirect(wx + dx, wy + dy, wz - 1, BlockType.Air);
        }
        const b2 = this.getBlock(wx + dx, wy + dy, wz + 1);
        if (b2 !== BlockType.Air && b2 !== BlockType.NetherPortal && b2 !== BlockType.Obsidian) {
          this.setBlockDirect(wx + dx, wy + dy, wz + 1, BlockType.Air);
        }
      }
    }
    // Place a ground platform under the portal
    for (let dx = -1; dx < 5; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (this.getBlock(wx + dx, wy - 1, wz + dz) === BlockType.Air ||
            isLiquid(this.getBlock(wx + dx, wy - 1, wz + dz))) {
          this.setBlockDirect(wx + dx, wy - 1, wz + dz,
            this.dimension === 'nether' ? BlockType.NetherBrick : BlockType.Obsidian);
        }
      }
    }
  }

  // Set block without triggering mesh rebuild (used during generation)
  private setBlockDirect(wx: number, wy: number, wz: number, type: number): void {
    if (wy < 0 || wy >= CHUNK_HEIGHT) return;
    const cx = Math.floor(wx / CHUNK_SIZE);
    const cz = Math.floor(wz / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return;
    const lx = ((wx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((wz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    chunk.setBlock(lx, wy, lz, type);
    chunk.dirty = true;
  }

  updateChunksAroundPlayer(px: number, pz: number): void {
    const pcx = Math.floor(px / CHUNK_SIZE);
    const pcz = Math.floor(pz / CHUNK_SIZE);

    const needed = new Set<string>();
    const toGenerate: [number, number, number][] = [];

    for (let dz = -RENDER_DISTANCE; dz <= RENDER_DISTANCE; dz++) {
      for (let dx = -RENDER_DISTANCE; dx <= RENDER_DISTANCE; dx++) {
        if (dx * dx + dz * dz > RENDER_DISTANCE * RENDER_DISTANCE) continue;
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = World.key(cx, cz);
        needed.add(key);
        if (!this.chunks.has(key)) {
          toGenerate.push([cx, cz, dx * dx + dz * dz]);
        }
      }
    }

    toGenerate.sort((a, b) => a[2] - b[2]);

    const batchSize = 4;
    for (let i = 0; i < Math.min(batchSize, toGenerate.length); i++) {
      const [cx, cz] = toGenerate[i];
      this.generateChunk(cx, cz);
    }

    // Unload far chunks
    for (const [key, chunk] of this.chunks) {
      if (!needed.has(key)) {
        if (chunk.mesh) {
          this.scene.remove(chunk.mesh);
          chunk.mesh.geometry.dispose();
          chunk.mesh = null;
        }
        if (chunk.waterMesh) {
          this.scene.remove(chunk.waterMesh);
          chunk.waterMesh.geometry.dispose();
          chunk.waterMesh = null;
        }
        this.chunks.delete(key);
      }
    }

    this.buildMeshBatch();
  }

  private buildMeshBatch(): void {
    const toBuild: Chunk[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.dirty || (!chunk.mesh && chunk.blocks.length > 0)) {
        toBuild.push(chunk);
      }
    }
    const batchSize = 3;
    for (let i = 0; i < Math.min(batchSize, toBuild.length); i++) {
      this.buildChunkMesh(toBuild[i]);
    }
  }

  private buildChunkMesh(chunk: Chunk): void {
    if (chunk.mesh) {
      this.scene.remove(chunk.mesh);
      chunk.mesh.geometry.dispose();
    }
    if (chunk.waterMesh) {
      this.scene.remove(chunk.waterMesh);
      chunk.waterMesh.geometry.dispose();
    }

    const getWorldBlock = (wx: number, wy: number, wz: number) => this.getBlock(wx, wy, wz);
    const { mesh, waterMesh } = buildChunkMesh(chunk, getWorldBlock, this.material, this.waterMaterial);

    chunk.mesh = mesh;
    chunk.waterMesh = waterMesh;
    chunk.dirty = false;

    if (this.visible) {
      this.scene.add(mesh);
      this.scene.add(waterMesh);
    }
  }

  rebuildDirtyChunks(): void {
    for (const chunk of this.chunks.values()) {
      if (chunk.dirty) {
        this.buildChunkMesh(chunk);
      }
    }
  }

  // Hide all meshes from scene (keep chunk data)
  hide(): void {
    this.visible = false;
    for (const chunk of this.chunks.values()) {
      if (chunk.mesh) this.scene.remove(chunk.mesh);
      if (chunk.waterMesh) this.scene.remove(chunk.waterMesh);
    }
  }

  // Show all meshes in scene
  show(): void {
    this.visible = true;
    for (const chunk of this.chunks.values()) {
      if (chunk.mesh) this.scene.add(chunk.mesh);
      if (chunk.waterMesh) this.scene.add(chunk.waterMesh);
    }
  }

  getSpawnHeight(wx: number, wz: number): number {
    if (this.dimension === 'nether') {
      // Nether: scan upward from the floor to find a walkable surface inside the cavern
      for (let y = 1; y < 80; y++) {
        const block = this.getBlock(wx, y, wz);
        const above = this.getBlock(wx, y + 1, wz);
        const above2 = this.getBlock(wx, y + 2, wz);
        // Found solid ground with 2 air blocks above = walkable
        if (isSolid(block) && above === BlockType.Air && above2 === BlockType.Air) {
          return y + 1;
        }
      }
      return 35;
    }
    // Overworld: scan top-down
    for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
      const block = this.getBlock(wx, y, wz);
      if (block !== BlockType.Air && block !== BlockType.Water && block !== BlockType.OakLeaves
        && block !== BlockType.Lava && block !== BlockType.NetherPortal) {
        return y + 1;
      }
    }
    return this.getHeight(wx, wz) + 2;
  }

  dispose(): void {
    for (const chunk of this.chunks.values()) {
      if (chunk.mesh) {
        this.scene.remove(chunk.mesh);
        chunk.mesh.geometry.dispose();
      }
      if (chunk.waterMesh) {
        this.scene.remove(chunk.waterMesh);
        chunk.waterMesh.geometry.dispose();
      }
    }
    this.chunks.clear();
    this.material.dispose();
    this.waterMaterial.dispose();
  }
}
