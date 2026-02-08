import { BlockType } from './voxel';

export const MAX_STACK = 64;
export const HOTBAR_SIZE = 9;
export const STORAGE_SIZE = 27;
export const TOTAL_SLOTS = HOTBAR_SIZE + STORAGE_SIZE; // 36
export const CRAFT_GRID_SIZE = 4; // 2x2

export interface InventorySlot {
  blockType: number;
  count: number;
}

// ---- Crafting Recipes ----
interface Recipe {
  // 2x2 grid pattern (0 = empty). null entries = don't care
  pattern: (number | 0)[];
  result: { blockType: number; count: number };
  shapeless?: boolean; // if true, order doesn't matter
}

const RECIPES: Recipe[] = [
  // OakLog → 4 OakPlanks (shapeless - just 1 log anywhere)
  {
    pattern: [BlockType.OakLog, 0, 0, 0],
    result: { blockType: BlockType.OakPlanks, count: 4 },
    shapeless: true,
  },
  // 4 OakPlanks → CraftingTable (we use Cobblestone as stand-in)
  {
    pattern: [BlockType.OakPlanks, BlockType.OakPlanks, BlockType.OakPlanks, BlockType.OakPlanks],
    result: { blockType: BlockType.Cobblestone, count: 4 },
  },
  // 4 Cobblestone → 4 Stone
  {
    pattern: [BlockType.Cobblestone, BlockType.Cobblestone, BlockType.Cobblestone, BlockType.Cobblestone],
    result: { blockType: BlockType.Stone, count: 4 },
  },
  // 4 Sand → 1 Glass (smelting shortcut)
  {
    pattern: [BlockType.Sand, BlockType.Sand, BlockType.Sand, BlockType.Sand],
    result: { blockType: BlockType.Glass, count: 4 },
  },
  // 4 Stone → 4 StoneBrick (we use Obsidian-look)
  {
    pattern: [BlockType.Stone, BlockType.Stone, BlockType.Stone, BlockType.Stone],
    result: { blockType: BlockType.Obsidian, count: 1 },
  },
  // 4 Netherrack → 4 NetherBrick
  {
    pattern: [BlockType.Netherrack, BlockType.Netherrack, BlockType.Netherrack, BlockType.Netherrack],
    result: { blockType: BlockType.NetherBrick, count: 4 },
  },
  // 1 Cobblestone → 1 Gravel (shapeless)
  {
    pattern: [BlockType.Cobblestone, 0, 0, 0],
    result: { blockType: BlockType.Gravel, count: 1 },
    shapeless: true,
  },
  // 1 Dirt + 1 Sand → 2 Grass (shapeless)
  {
    pattern: [BlockType.Dirt, BlockType.Sand, 0, 0],
    result: { blockType: BlockType.Grass, count: 2 },
    shapeless: true,
  },
  // 4 Glowstone → 1 Glowstone block (compacting)
  {
    pattern: [BlockType.SoulSand, BlockType.SoulSand, BlockType.SoulSand, BlockType.SoulSand],
    result: { blockType: BlockType.Glowstone, count: 1 },
  },
];

function matchesRecipe(grid: (InventorySlot | null)[], recipe: Recipe): boolean {
  const gridTypes = grid.map(s => (s && s.count > 0) ? s.blockType : 0);
  const pattern = recipe.pattern;

  if (recipe.shapeless) {
    // Shapeless: count non-zero items and check they all exist in grid
    const needed = pattern.filter(p => p !== 0);
    const available = gridTypes.filter(g => g !== 0);
    if (needed.length !== available.length) return false;
    const sortedNeeded = [...needed].sort();
    const sortedAvail = [...available].sort();
    return sortedNeeded.every((n, i) => n === sortedAvail[i]);
  }

  // Shaped: try all 4 positions in 2x2 grid
  // Direct match
  if (gridTypes.every((g, i) => {
    if (pattern[i] === 0) return g === 0;
    return g === pattern[i];
  })) return true;

  return false;
}

// ---- Inventory Class ----
export class Inventory {
  slots: (InventorySlot | null)[] = new Array(TOTAL_SLOTS).fill(null);
  craftGrid: (InventorySlot | null)[] = new Array(CRAFT_GRID_SIZE).fill(null);
  craftResult: InventorySlot | null = null;

  // Add item to inventory, returns amount that couldn't fit
  addItem(blockType: number, count = 1): number {
    let remaining = count;

    // First try to stack with existing slots
    for (let i = 0; i < TOTAL_SLOTS && remaining > 0; i++) {
      const slot = this.slots[i];
      if (slot && slot.blockType === blockType && slot.count < MAX_STACK) {
        const space = MAX_STACK - slot.count;
        const toAdd = Math.min(remaining, space);
        slot.count += toAdd;
        remaining -= toAdd;
      }
    }

    // Then fill empty slots
    for (let i = 0; i < TOTAL_SLOTS && remaining > 0; i++) {
      if (!this.slots[i]) {
        const toAdd = Math.min(remaining, MAX_STACK);
        this.slots[i] = { blockType, count: toAdd };
        remaining -= toAdd;
      }
    }

    return remaining;
  }

  // Remove count of blockType from anywhere in inventory
  removeItem(blockType: number, count = 1): boolean {
    // Check total first
    let total = 0;
    for (const slot of this.slots) {
      if (slot && slot.blockType === blockType) total += slot.count;
    }
    if (total < count) return false;

    let remaining = count;
    for (let i = 0; i < TOTAL_SLOTS && remaining > 0; i++) {
      const slot = this.slots[i];
      if (slot && slot.blockType === blockType) {
        const toRemove = Math.min(remaining, slot.count);
        slot.count -= toRemove;
        remaining -= toRemove;
        if (slot.count <= 0) this.slots[i] = null;
      }
    }
    return true;
  }

  removeFromSlot(slotIdx: number, count = 1): InventorySlot | null {
    const slot = this.slots[slotIdx];
    if (!slot || slot.count < count) return null;
    const taken = { blockType: slot.blockType, count };
    slot.count -= count;
    if (slot.count <= 0) this.slots[slotIdx] = null;
    return taken;
  }

  getItemCount(blockType: number): number {
    let total = 0;
    for (const slot of this.slots) {
      if (slot && slot.blockType === blockType) total += slot.count;
    }
    return total;
  }

  getHotbarBlock(idx: number): number {
    const slot = this.slots[idx];
    return slot ? slot.blockType : BlockType.Air;
  }

  getHotbarCount(idx: number): number {
    const slot = this.slots[idx];
    return slot ? slot.count : 0;
  }

  // Swap or merge two slots (inventory or craft grid)
  // slotType: 'inv' for inventory slots, 'craft' for craft grid
  clickSlot(
    heldItem: InventorySlot | null,
    slotType: 'inv' | 'craft' | 'result',
    slotIdx: number,
  ): { newHeld: InventorySlot | null; changed: boolean } {
    if (slotType === 'result') {
      // Take crafting result
      if (!this.craftResult) return { newHeld: heldItem, changed: false };
      if (heldItem && heldItem.blockType !== this.craftResult.blockType) {
        return { newHeld: heldItem, changed: false };
      }
      if (heldItem && heldItem.count + this.craftResult.count > MAX_STACK) {
        return { newHeld: heldItem, changed: false };
      }

      const result = this.craftResult;
      // Consume craft ingredients
      for (let i = 0; i < CRAFT_GRID_SIZE; i++) {
        const cs = this.craftGrid[i];
        if (cs && cs.count > 0) {
          cs.count -= 1;
          if (cs.count <= 0) this.craftGrid[i] = null;
        }
      }

      if (heldItem) {
        heldItem.count += result.count;
        this.checkCrafting();
        return { newHeld: heldItem, changed: true };
      }
      this.checkCrafting();
      return { newHeld: { ...result }, changed: true };
    }

    const slots = slotType === 'inv' ? this.slots : this.craftGrid;
    const target = slots[slotIdx];

    if (!heldItem && !target) {
      return { newHeld: null, changed: false };
    }

    if (!heldItem) {
      // Pick up from slot
      const picked = { ...target! };
      slots[slotIdx] = null;
      if (slotType === 'craft') this.checkCrafting();
      return { newHeld: picked, changed: true };
    }

    if (!target) {
      // Place into empty slot
      slots[slotIdx] = { ...heldItem };
      if (slotType === 'craft') this.checkCrafting();
      return { newHeld: null, changed: true };
    }

    if (heldItem.blockType === target.blockType) {
      // Stack merge
      const space = MAX_STACK - target.count;
      if (space <= 0) {
        // Full stack - swap
        const old = { ...target };
        slots[slotIdx] = { ...heldItem };
        if (slotType === 'craft') this.checkCrafting();
        return { newHeld: old, changed: true };
      }
      const toMove = Math.min(heldItem.count, space);
      target.count += toMove;
      heldItem.count -= toMove;
      if (slotType === 'craft') this.checkCrafting();
      return { newHeld: heldItem.count > 0 ? heldItem : null, changed: true };
    }

    // Different types - swap
    const old = { ...target };
    slots[slotIdx] = { ...heldItem };
    if (slotType === 'craft') this.checkCrafting();
    return { newHeld: old, changed: true };
  }

  checkCrafting(): void {
    this.craftResult = null;
    for (const recipe of RECIPES) {
      if (matchesRecipe(this.craftGrid, recipe)) {
        this.craftResult = { ...recipe.result };
        return;
      }
    }
  }

  // Return any items left in craft grid to inventory
  returnCraftItems(): void {
    for (let i = 0; i < CRAFT_GRID_SIZE; i++) {
      const slot = this.craftGrid[i];
      if (slot && slot.count > 0) {
        this.addItem(slot.blockType, slot.count);
        this.craftGrid[i] = null;
      }
    }
    this.craftResult = null;
  }
}
