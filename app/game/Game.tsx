'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { World } from './world';
import { Player, raycast } from './player';
import { MobManager } from './mobs';
import { ItemManager, getHardness } from './items';
import * as Audio from './audio';
import { Inventory, type InventorySlot, HOTBAR_SIZE } from './inventory';
import {
  createTextureAtlas,
  BLOCK_NAMES,
  BlockType,
  getBlockColor,
} from './voxel';

export default function Game() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [locked, setLocked] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [fps, setFps] = useState(0);
  const [playerPos, setPlayerPos] = useState({ x: 0, y: 0, z: 0 });
  const [flyMode, setFlyMode] = useState(false);
  const [dimension, setDimension] = useState<'overworld' | 'nether'>('overworld');
  const [health, setHealth] = useState(20);
  const [hurtFlash, setHurtFlash] = useState(false);
  const [miningProgress, setMiningProgress] = useState(0);
  const [inventoryCounts, setInventoryCounts] = useState<Record<number, number>>({});
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [heldItem, setHeldItem] = useState<InventorySlot | null>(null);
  const [invSnapshot, setInvSnapshot] = useState<(InventorySlot | null)[]>(new Array(36).fill(null));
  const [craftSnapshot, setCraftSnapshot] = useState<(InventorySlot | null)[]>(new Array(4).fill(null));
  const [craftResult, setCraftResult] = useState<InventorySlot | null>(null);
  const gameRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    overworld: World;
    nether: World;
    currentWorld: World;
    player: Player;
    highlightMesh: THREE.LineSegments;
    portalLight: THREE.PointLight;
    mobManager: MobManager;
    itemManager: ItemManager;
    miningOverlay: THREE.Mesh;
    mining: { active: boolean; blockX: number; blockY: number; blockZ: number; blockType: number; progress: number; hardness: number };
    leftMouseDown: boolean;
    inventoryOpen: boolean;
    animId: number;
    disposed: boolean;
    currentDimension: 'overworld' | 'nether';
    portalCooldown: number;
    overworldPortalPos: { x: number; y: number; z: number };
    netherPortalPos: { x: number; y: number; z: number };
  } | null>(null);

  const init = useCallback(() => {
    if (!containerRef.current || gameRef.current) return;

    const container = containerRef.current;

    // Scene
    const scene = new THREE.Scene();
    const fogColor = new THREE.Color('#87CEEB');
    scene.fog = new THREE.Fog(fogColor, 60, 140);
    scene.background = new THREE.Color('#000000');

    // Sky dome with gradient shader
    const skyUniforms = {
      uZenith: { value: new THREE.Color('#87CEEB') },
      uHorizon: { value: new THREE.Color('#87CEEB') },
      uSunDir: { value: new THREE.Vector3(0.5, 0.2, 0.0).normalize() },
      uSunColor: { value: new THREE.Color('#fff4e0') },
      uSunIntensity: { value: 0.0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vWorldPos = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          // Smooth gradient from below horizon through horizon to zenith
          // Map y from [-1,1] to [0,1] with bias toward horizon
          float y = dir.y;
          // Below horizon fades to darker horizon color smoothly
          float aboveHorizon = smoothstep(-0.08, 0.02, y);
          // Zenith blend - how much of zenith color vs horizon
          float zenithBlend = pow(max(y, 0.0), 0.45);
          vec3 sky = mix(uHorizon, uZenith, zenithBlend);
          // Darken below horizon smoothly
          vec3 belowColor = uHorizon * 0.35;
          sky = mix(belowColor, sky, aboveHorizon);
          // Sun glow near sun direction
          float sunDot = max(dot(dir, uSunDir), 0.0);
          float sunGlow = pow(sunDot, 6.0) * 0.5 + pow(sunDot, 48.0) * 1.5;
          sky += uSunColor * sunGlow * uSunIntensity;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 16), skyMat);
    scene.add(skyDome);

    // Camera
    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 200);

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);

    // Lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambient);

    const sun = new THREE.DirectionalLight(0xfff4e0, 0.8);
    sun.position.set(100, 200, 50);
    scene.add(sun);

    // Hemisphere light for sky/ground color variation
    const hemi = new THREE.HemisphereLight(0x87CEEB, 0x556B2F, 0.3);
    scene.add(hemi);

    // Texture atlas
    const atlas = createTextureAtlas();

    // Create both worlds
    const overworld = new World(scene, atlas, 'overworld');
    const nether = new World(scene, atlas, 'nether');

    // Generate initial overworld chunks
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        overworld.generateChunk(dx, dz);
      }
    }

    // Find a spawn point on open ground
    let spawnX = 0;
    let spawnZ = 0;
    let spawnY = overworld.getSpawnHeight(0, 0);
    for (let z = -24; z <= 24; z += 2) {
      for (let x = -24; x <= 24; x += 2) {
        const h = overworld.getSpawnHeight(x, z);
        const blockBelow = overworld.getBlock(x, h - 1, z);
        const isGround = blockBelow === 1 || blockBelow === 2 || blockBelow === 4;
        const headClear = overworld.getBlock(x, h, z) === 0 && overworld.getBlock(x, h + 1, z) === 0;
        if (isGround && headClear && h > spawnY) {
          spawnY = h;
          spawnX = x;
          spawnZ = z;
        }
      }
    }

    // Place overworld portal near spawn
    const portalX = spawnX + 8;
    const portalZ = spawnZ;
    const portalY = overworld.getSpawnHeight(portalX, portalZ);
    overworld.placePortal(portalX, portalY, portalZ);
    overworld.rebuildDirtyChunks();

    // Generate initial nether chunks and place a return portal
    const netherPortalX = 0;
    const netherPortalZ = 0;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        nether.generateChunk(dx, dz);
      }
    }
    const netherPortalY = nether.getSpawnHeight(netherPortalX, netherPortalZ);
    // Carve out a room around the nether portal so player has space
    for (let dy = 0; dy < 6; dy++) {
      for (let dx = -2; dx < 6; dx++) {
        for (let dz = -3; dz <= 3; dz++) {
          const bx = netherPortalX + dx;
          const by = netherPortalY + dy;
          const bz = netherPortalZ + dz;
          const b = nether.getBlock(bx, by, bz);
          if (b !== BlockType.Air && b !== BlockType.Bedrock) {
            nether.setBlock(bx, by, bz, BlockType.Air);
          }
        }
      }
    }
    nether.placePortal(netherPortalX, netherPortalY, netherPortalZ);
    nether.rebuildDirtyChunks();
    nether.hide(); // Start hidden

    const player = new Player(camera, spawnX, spawnY, spawnZ);

    // Purple point light for portal glow
    const portalLight = new THREE.PointLight(0x8b2fbe, 2, 15);
    portalLight.position.set(portalX + 2, portalY + 2.5, portalZ);
    scene.add(portalLight);

    // First-person arm (right hand only, like MC)
    // In MC the held block is big and prominent, arm is just supporting it
    const armGroup = new THREE.Group();
    // Arm (skin-colored, thin)
    const armMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.18, 0.04),
      new THREE.MeshLambertMaterial({ color: '#C49A6C' }),
    );
    armMesh.position.set(0, -0.12, 0);
    armGroup.add(armMesh);
    // Held block - big and chunky like MC
    const heldBlockMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.12, 0.12),
      new THREE.MeshLambertMaterial({ color: '#4a8c2a' }),
    );
    heldBlockMesh.position.set(0, 0.02, -0.02);
    // Slight tilt so you see the top and side faces
    heldBlockMesh.rotation.set(0.2, 0.45, 0);
    armGroup.add(heldBlockMesh);
    armGroup.position.set(0.28, -0.22, -0.38);
    armGroup.rotation.set(-0.3, -0.15, 0.1);
    camera.add(armGroup);
    scene.add(camera);
    let armSwing = 0;
    let armBob = 0;

    // Block highlight wireframe
    const highlightGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.001, 1.001, 1.001));
    const highlightMat = new THREE.LineBasicMaterial({ color: 0x000000, linewidth: 2 });
    const highlightMesh = new THREE.LineSegments(highlightGeo, highlightMat);
    highlightMesh.visible = false;
    scene.add(highlightMesh);

    // Mob manager
    const mobManager = new MobManager(scene);

    // Item manager
    const itemManager = new ItemManager(scene);

    // Mining overlay (semi-transparent dark box that shows mining progress)
    const miningGeo = new THREE.BoxGeometry(1.005, 1.005, 1.005);
    const miningMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const miningOverlay = new THREE.Mesh(miningGeo, miningMat);
    miningOverlay.visible = false;
    miningOverlay.renderOrder = 1;
    scene.add(miningOverlay);

    // Give player starting inventory in hotbar slots
    player.inventory.slots[0] = { blockType: BlockType.Grass, count: 32 };
    player.inventory.slots[1] = { blockType: BlockType.Dirt, count: 64 };
    player.inventory.slots[2] = { blockType: BlockType.Stone, count: 64 };
    player.inventory.slots[3] = { blockType: BlockType.OakLog, count: 32 };
    player.inventory.slots[4] = { blockType: BlockType.OakPlanks, count: 32 };
    player.inventory.slots[5] = { blockType: BlockType.Cobblestone, count: 64 };
    player.inventory.slots[6] = { blockType: BlockType.Sand, count: 32 };
    player.inventory.slots[7] = { blockType: BlockType.Glass, count: 16 };
    player.inventory.slots[8] = { blockType: BlockType.OakLeaves, count: 16 };

    const state = {
      renderer,
      scene,
      camera,
      overworld,
      nether,
      currentWorld: overworld,
      player,
      highlightMesh,
      mobManager,
      itemManager,
      miningOverlay,
      mining: { active: false, blockX: 0, blockY: 0, blockZ: 0, blockType: 0, progress: 0, hardness: 1 },
      leftMouseDown: false,
      inventoryOpen: false,
      portalLight,
      animId: 0,
      disposed: false,
      currentDimension: 'overworld' as const,
      portalCooldown: 0,
      overworldPortalPos: { x: portalX + 1, y: portalY + 1, z: portalZ },
      netherPortalPos: { x: netherPortalX + 1, y: netherPortalY + 1, z: netherPortalZ },
    };
    gameRef.current = state;

    // ---- Input handlers ----
    let mouseButtonsDown = 0;
    let mouseMoveAccum = 0; // track total mouse movement during a click
    let isPointerLocked = false;
    let gameActive = false; // becomes true after first click

    const onMouseMove = (e: MouseEvent) => {
      // Camera look: works with pointer lock OR while any mouse button is held (not in inventory)
      if (!state.inventoryOpen && (isPointerLocked || (gameActive && mouseButtonsDown > 0))) {
        player.handleMouseMove(e.movementX, e.movementY);
        mouseMoveAccum += Math.abs(e.movementX) + Math.abs(e.movementY);
      }
    };

    const doAttackOrStartMine = () => {
      armSwing = 1; // trigger swing animation
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

      // Try to hit a mob first (instant)
      const hitMob = state.mobManager.hitMob(camera.position, dir, 5);
      if (hitMob) {
        hitMob.takeDamage(4);
        Audio.playHitEntity();
        const kb = new THREE.Vector3().subVectors(hitMob.position, player.position).normalize();
        hitMob.velocity.x += kb.x * 6;
        hitMob.velocity.y += 4;
        hitMob.velocity.z += kb.z * 6;
        return;
      }

      // Start mining a block
      state.leftMouseDown = true;
      state.mining.active = false;
      state.mining.progress = 0;
    };

    const doPlaceBlock = () => {
      armSwing = 0.6;
      const w = state.currentWorld;
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      const hit = raycast(camera.position, dir, 7, w);
      if (!hit) return;

      const px = hit.position.x + hit.normal.x;
      const py = hit.position.y + hit.normal.y;
      const pz = hit.position.z + hit.normal.z;

      const pp = player.position;
      const inPlayer =
        px >= Math.floor(pp.x - 0.3) &&
        px <= Math.floor(pp.x + 0.3) &&
        pz >= Math.floor(pp.z - 0.3) &&
        pz <= Math.floor(pp.z + 0.3) &&
        py >= Math.floor(pp.y) &&
        py <= Math.floor(pp.y + 1.8);

      if (inPlayer) return;

      const blockType = player.inventory.getHotbarBlock(player.selectedSlot);
      if (blockType === BlockType.Air) return;
      // In fly mode, infinite blocks. Otherwise need inventory.
      if (!player.flying && !player.inventory.removeFromSlot(player.selectedSlot)) return;
      w.setBlock(px, py, pz, blockType);
      Audio.playBlockPlace();
    };

    const onMouseDown = (e: MouseEvent) => {
      mouseButtonsDown++;
      mouseMoveAccum = 0;

      if (!gameActive) {
        gameActive = true;
        setLocked(true);
        Audio.initAudio();
        Audio.startMusic();
      }

      if (!isPointerLocked) {
        renderer.domElement.requestPointerLock?.();
      }

      if (e.button === 0) {
        doAttackOrStartMine();
      } else if (e.button === 2) {
        doPlaceBlock();
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      mouseButtonsDown = Math.max(0, mouseButtonsDown - 1);

      if (e.button === 0) {
        state.leftMouseDown = false;
        state.mining.active = false;
        state.mining.progress = 0;
        state.miningOverlay.visible = false;
      }

      // Fallback for no pointer lock: short click to place
      if (!isPointerLocked && gameActive && mouseMoveAccum < 15 && e.button === 2) {
        doPlaceBlock();
      }
    };

    const syncInventoryUI = () => {
      setInvSnapshot([...player.inventory.slots]);
      setCraftSnapshot([...player.inventory.craftGrid]);
      setCraftResult(player.inventory.craftResult ? { ...player.inventory.craftResult } : null);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (gameActive) {
        e.preventDefault();
      }
      // E key toggles inventory
      if (e.key === 'e' || e.key === 'E') {
        state.inventoryOpen = !state.inventoryOpen;
        if (!state.inventoryOpen) {
          // Closing: return held item and craft items to inventory
          setHeldItem(prev => {
            if (prev) player.inventory.addItem(prev.blockType, prev.count);
            return null;
          });
          player.inventory.returnCraftItems();
        }
        syncInventoryUI();
        setInventoryOpen(state.inventoryOpen);
        return;
      }
      if (!state.inventoryOpen) {
        player.handleKeyDown(e.key);
        if (e.key >= '1' && e.key <= '9') {
          setSelectedSlot(parseInt(e.key) - 1);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (gameActive) {
        e.preventDefault();
      }
      player.handleKeyUp(e.key);
    };

    const onWheel = (e: WheelEvent) => {
      player.handleScroll(e.deltaY);
      setSelectedSlot(player.selectedSlot);
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onPointerLockChange = () => {
      isPointerLocked = document.pointerLockElement === renderer.domElement;
      setLocked(isPointerLocked || gameActive);
    };

    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };

    document.addEventListener('mousemove', onMouseMove);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: true });
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('resize', onResize);

    // ---- Game loop ----
    let lastTime = performance.now();
    let frameCount = 0;
    let fpsTimer = 0;
    let chunkTimer = 0;
    let footstepTimer = 0;
    let wasOnGround = false;

    // Day/night cycle - full cycle = 600s (10 min), starts at sunset
    const DAY_CYCLE = 600;
    let dayTime = DAY_CYCLE * 0.68; // start at golden hour, heading into sunset
    // Color stops for sky gradient through the day
    // zenith = top of sky, horizon = bottom edge of sky, fog = terrain fog color
    const skyColors = [
      { t: 0.0, zenith: '#050510', horizon: '#0a0a18', fog: '#080818', sunColor: '#223', sunGlow: 0.0, ambI: 0.1, sunI: 0.0, hemiI: 0.04 },
      { t: 0.2, zenith: '#0c0a20', horizon: '#1a1530', fog: '#12102a', sunColor: '#442', sunGlow: 0.0, ambI: 0.12, sunI: 0.02, hemiI: 0.06 },
      { t: 0.25, zenith: '#2a3560', horizon: '#dd7730', fog: '#b06030', sunColor: '#ff8833', sunGlow: 0.8, ambI: 0.3, sunI: 0.35, hemiI: 0.15 },
      { t: 0.3, zenith: '#5588bb', horizon: '#e8aa66', fog: '#c09060', sunColor: '#ffd8a0', sunGlow: 0.5, ambI: 0.45, sunI: 0.55, hemiI: 0.22 },
      { t: 0.38, zenith: '#5599cc', horizon: '#87CEEB', fog: '#87CEEB', sunColor: '#fff4e0', sunGlow: 0.2, ambI: 0.6, sunI: 0.8, hemiI: 0.3 },
      { t: 0.62, zenith: '#5599cc', horizon: '#87CEEB', fog: '#87CEEB', sunColor: '#fff4e0', sunGlow: 0.2, ambI: 0.6, sunI: 0.8, hemiI: 0.3 },
      { t: 0.7, zenith: '#3a70aa', horizon: '#e8a050', fog: '#c88850', sunColor: '#ffbb66', sunGlow: 0.6, ambI: 0.5, sunI: 0.6, hemiI: 0.25 },
      { t: 0.76, zenith: '#1a2855', horizon: '#ee4411', fog: '#cc4420', sunColor: '#ff4400', sunGlow: 1.0, ambI: 0.35, sunI: 0.5, hemiI: 0.18 },
      { t: 0.82, zenith: '#10102a', horizon: '#662244', fog: '#301540', sunColor: '#993355', sunGlow: 0.4, ambI: 0.18, sunI: 0.12, hemiI: 0.08 },
      { t: 0.88, zenith: '#0c0a20', horizon: '#1a1530', fog: '#12102a', sunColor: '#332', sunGlow: 0.0, ambI: 0.12, sunI: 0.03, hemiI: 0.06 },
      { t: 1.0, zenith: '#050510', horizon: '#0a0a18', fog: '#080818', sunColor: '#223', sunGlow: 0.0, ambI: 0.1, sunI: 0.0, hemiI: 0.04 },
    ];
    const lerpColor = (a: string, b: string, f: number) => {
      const ca = new THREE.Color(a), cb = new THREE.Color(b);
      return ca.lerp(cb, f);
    };
    const getDayLighting = (t: number) => {
      let lo = skyColors[0], hi = skyColors[1];
      for (let i = 0; i < skyColors.length - 1; i++) {
        if (t >= skyColors[i].t && t <= skyColors[i + 1].t) {
          lo = skyColors[i]; hi = skyColors[i + 1]; break;
        }
      }
      const f = (t - lo.t) / (hi.t - lo.t || 1);
      return {
        zenith: lerpColor(lo.zenith, hi.zenith, f),
        horizon: lerpColor(lo.horizon, hi.horizon, f),
        fog: lerpColor(lo.fog, hi.fog, f),
        sunColor: lerpColor(lo.sunColor, hi.sunColor, f),
        sunGlow: lo.sunGlow + (hi.sunGlow - lo.sunGlow) * f,
        ambI: lo.ambI + (hi.ambI - lo.ambI) * f,
        sunI: lo.sunI + (hi.sunI - lo.sunI) * f,
        hemiI: lo.hemiI + (hi.hemiI - lo.hemiI) * f,
      };
    };

    const loop = (time: number) => {
      if (state.disposed) return;
      state.animId = requestAnimationFrame(loop);

      const dt = (time - lastTime) / 1000;
      lastTime = time;

      // FPS counter
      frameCount++;
      fpsTimer += dt;
      if (fpsTimer >= 0.5) {
        setFps(Math.round(frameCount / fpsTimer));
        frameCount = 0;
        fpsTimer = 0;
      }

      const w = state.currentWorld;

      // Update player
      player.update(dt, w);
      setFlyMode(player.flying);

      // Footstep and jump sounds
      if (gameActive) {
        const isMoving = player.keys['w'] || player.keys['a'] || player.keys['s'] || player.keys['d'];
        if (isMoving && player.onGround && !player.flying) {
          footstepTimer -= dt;
          if (footstepTimer <= 0) {
            Audio.playFootstep();
            footstepTimer = player.keys['shift'] ? 0.28 : 0.38;
          }
        } else {
          footstepTimer = 0;
        }
        // Jump sound
        if (!wasOnGround && player.velocity.y > 0 && !player.flying) {
          Audio.playJump();
        }
        wasOnGround = player.onGround;
      }

      // Update mobs
      const mobDamage = state.mobManager.update(dt, w, player.position, state.currentDimension);
      if (mobDamage > 0) {
        player.takeDamage(mobDamage);
        Audio.playHurt();
      }
      setHealth(player.health);
      setHurtFlash(player.hurtTimer > 0);

      // Update items (dropped block pickups)
      const pickedUp = state.itemManager.update(dt, w, player.position);
      if (pickedUp.length > 0) Audio.playItemPickup();
      for (const blockType of pickedUp) {
        player.addItem(blockType);
      }

      // Mining: hold left click to progressively break a block
      if (state.leftMouseDown) {
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
        const hit = raycast(camera.position, dir, 7, w);

        if (hit) {
          const hx = hit.position.x, hy = hit.position.y, hz = hit.position.z;
          const hardness = getHardness(hit.block);

          if (hardness >= Infinity) {
            // Unbreakable
            state.mining.active = false;
            state.miningOverlay.visible = false;
          } else if (state.mining.active && state.mining.blockX === hx && state.mining.blockY === hy && state.mining.blockZ === hz) {
            // Continue mining same block
            state.mining.progress += dt / hardness;
            if (state.mining.progress >= 1) {
              // Block broken
              const brokenType = hit.block;
              w.setBlock(hx, hy, hz, BlockType.Air);
              state.itemManager.spawnItem(brokenType, hit.position);
              Audio.playBlockBreak();
              state.mining.active = false;
              state.mining.progress = 0;
              state.miningOverlay.visible = false;
            } else {
              // Update overlay
              state.miningOverlay.visible = true;
              state.miningOverlay.position.set(hx + 0.5, hy + 0.5, hz + 0.5);
              (state.miningOverlay.material as THREE.MeshBasicMaterial).opacity = state.mining.progress * 0.55;
            }
          } else {
            // Start mining new block
            state.mining.active = true;
            state.mining.blockX = hx;
            state.mining.blockY = hy;
            state.mining.blockZ = hz;
            state.mining.blockType = hit.block;
            state.mining.progress = 0;
            state.mining.hardness = hardness;
          }
        } else {
          state.mining.active = false;
          state.miningOverlay.visible = false;
        }
        setMiningProgress(state.mining.progress);
      }

      // Sync inventory snapshots for UI
      setInvSnapshot([...player.inventory.slots]);

      // Portal cooldown
      if (state.portalCooldown > 0) state.portalCooldown -= dt;

      // Portal detection - check if player is standing in a portal block
      const px = Math.floor(player.position.x);
      const py = Math.floor(player.position.y);
      const pz = Math.floor(player.position.z);
      const blockAtFeet = w.getBlock(px, py, pz);
      const blockAtHead = w.getBlock(px, py + 1, pz);
      if ((blockAtFeet === BlockType.NetherPortal || blockAtHead === BlockType.NetherPortal) && state.portalCooldown <= 0) {
        state.portalCooldown = 3;
        Audio.playPortal();

        if (state.currentDimension === 'overworld') {
          // Go to nether
          state.overworld.hide();
          state.nether.show();
          state.currentWorld = state.nether;
          state.currentDimension = 'nether';

          // Teleport to nether portal
          const np = state.netherPortalPos;
          player.position.set(np.x, np.y, np.z);
          player.velocity.set(0, 0, 0);

          // Change atmosphere
          const netherFog = new THREE.Color('#1a0505');
          scene.fog = new THREE.Fog(netherFog, 15, 80);
          scene.background = netherFog;
          skyDome.visible = false;
          ambient.intensity = 0.35;
          sun.intensity = 0.1;
          hemi.intensity = 0.1;

          // Move portal light to nether portal
          state.portalLight.position.set(np.x, np.y + 1, np.z);

          // Clear mobs and items
          state.mobManager.dispose();
          state.itemManager.dispose();

          setDimension('nether');
        } else {
          // Go to overworld
          state.nether.hide();
          state.overworld.show();
          state.currentWorld = state.overworld;
          state.currentDimension = 'overworld';

          // Teleport to overworld portal
          const op = state.overworldPortalPos;
          player.position.set(op.x, op.y, op.z);
          player.velocity.set(0, 0, 0);

          // Restore atmosphere - let the day/night cycle handle colors
          const curLighting = getDayLighting(dayTime / DAY_CYCLE);
          scene.fog = new THREE.Fog(curLighting.fog, 60, 140);
          ambient.intensity = curLighting.ambI;
          sun.intensity = curLighting.sunI;
          hemi.intensity = curLighting.hemiI;
          skyDome.visible = true;

          // Move portal light to overworld portal
          state.portalLight.position.set(op.x, op.y + 1, op.z);

          // Clear mobs and items
          state.mobManager.dispose();
          state.itemManager.dispose();

          setDimension('overworld');
        }
      }

      // Update chunks periodically
      chunkTimer += dt;
      if (chunkTimer > 0.1) {
        chunkTimer = 0;
        state.currentWorld.updateChunksAroundPlayer(player.position.x, player.position.z);
        setPlayerPos({
          x: Math.floor(player.position.x),
          y: Math.floor(player.position.y),
          z: Math.floor(player.position.z),
        });
      }

      // Update block highlight
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      const hit = raycast(camera.position, dir, 7, state.currentWorld);
      if (hit) {
        highlightMesh.position.set(hit.position.x + 0.5, hit.position.y + 0.5, hit.position.z + 0.5);
        highlightMesh.visible = true;
      } else {
        highlightMesh.visible = false;
      }

      // Arm animation
      const isMoving = player.keys['w'] || player.keys['a'] || player.keys['s'] || player.keys['d'];
      if (isMoving && player.onGround) {
        armBob += dt * (player.keys['shift'] ? 12 : 8);
      } else {
        armBob *= 0.9;
      }
      // Continuous swing while mining
      if (state.leftMouseDown && state.mining.active) {
        armSwing = Math.abs(Math.sin(time * 0.01)) * 0.4;
      } else {
        armSwing = Math.max(0, armSwing - dt * 8);
      }
      // Apply to arm
      const bobX = Math.sin(armBob) * 0.008;
      const bobY = Math.abs(Math.cos(armBob)) * 0.01;
      armGroup.position.set(0.28 + bobX, -0.22 + bobY, -0.38);
      armGroup.rotation.z = 0.1 + armSwing * 0.25;
      armGroup.rotation.x = -0.3 - armSwing * 0.4;

      // Update held block color
      const hbType = player.inventory.getHotbarBlock(player.selectedSlot);
      if (hbType !== BlockType.Air) {
        (heldBlockMesh.material as THREE.MeshLambertMaterial).color.set(getBlockColor(hbType));
        heldBlockMesh.visible = true;
      } else {
        heldBlockMesh.visible = false;
      }
      armGroup.visible = !state.inventoryOpen;

      // Day/night cycle (overworld only)
      if (state.currentDimension === 'overworld') {
        dayTime = (dayTime + dt) % DAY_CYCLE;
        const t = dayTime / DAY_CYCLE;
        const lighting = getDayLighting(t);

        (scene.fog as THREE.Fog).color.copy(lighting.fog);
        ambient.intensity = lighting.ambI;
        sun.intensity = lighting.sunI;
        sun.color.copy(lighting.sunColor);
        hemi.intensity = lighting.hemiI;

        // Sun orbits across the sky
        const sunAngle = t * Math.PI * 2 - Math.PI * 0.5;
        const sunX = Math.cos(sunAngle);
        const sunY = Math.sin(sunAngle);
        sun.position.set(sunX * 200, sunY * 200, 50);

        // Update sky dome
        skyUniforms.uZenith.value.copy(lighting.zenith);
        skyUniforms.uHorizon.value.copy(lighting.horizon);
        skyUniforms.uSunDir.value.set(sunX, Math.max(sunY, -0.1), 0).normalize();
        skyUniforms.uSunColor.value.copy(lighting.sunColor);
        skyUniforms.uSunIntensity.value = lighting.sunGlow;
        skyDome.position.copy(camera.position);
      }

      renderer.render(scene, camera);
    };

    state.animId = requestAnimationFrame(loop);

    // Cleanup
    return () => {
      state.disposed = true;
      cancelAnimationFrame(state.animId);
      document.removeEventListener('mousemove', onMouseMove);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('resize', onResize);
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock();
      }
      Audio.disposeAudio();
      mobManager.dispose();
      itemManager.dispose();
      overworld.dispose();
      nether.dispose();
      atlas.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
      gameRef.current = null;
    };
  }, []);

  useEffect(() => {
    const cleanup = init();
    return cleanup;
  }, [init]);

  return (
    <div ref={containerRef} style={{ width: '100vw', height: '100vh', overflow: 'hidden', cursor: locked ? 'none' : 'default' }}>
      {/* Crosshair */}
      {locked && (
        <div style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          pointerEvents: 'none',
          zIndex: 10,
        }}>
          <div style={{
            width: 24,
            height: 24,
            position: 'relative',
          }}>
            <div style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: 2,
              height: 16,
              background: 'rgba(255,255,255,0.8)',
              mixBlendMode: 'difference',
            }} />
            <div style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: 16,
              height: 2,
              background: 'rgba(255,255,255,0.8)',
              mixBlendMode: 'difference',
            }} />
          </div>
        </div>
      )}

      {/* Debug info */}
      {locked && (
        <div style={{
          position: 'fixed',
          top: 12,
          left: 12,
          color: 'white',
          fontSize: 12,
          fontFamily: 'system-ui, sans-serif',
          lineHeight: 1.6,
          textShadow: '0 1px 3px rgba(0,0,0,0.8)',
          pointerEvents: 'none',
          zIndex: 10,
        }}>
          <div>{fps} fps</div>
          <div>{playerPos.x}, {playerPos.y}, {playerPos.z}</div>
          {dimension === 'nether' && <div style={{ color: '#ff6b6b' }}>The Nether</div>}
          {flyMode && <div style={{ color: '#7dd3fc' }}>flying</div>}
        </div>
      )}

      {/* Damage vignette */}
      {hurtFlash && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'radial-gradient(ellipse at center, transparent 40%, rgba(180,0,0,0.4) 100%)',
          pointerEvents: 'none',
          zIndex: 9,
        }} />
      )}

      {/* Health bar */}
      {locked && (
        <div style={{
          position: 'fixed',
          bottom: 76,
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          gap: 2,
          pointerEvents: 'none',
          zIndex: 10,
        }}>
          {Array.from({ length: 10 }, (_, i) => {
            const heartHP = (i + 1) * 2;
            const full = health >= heartHP;
            const half = !full && health >= heartHP - 1;
            return (
              <div key={i} style={{
                width: 14,
                height: 14,
                position: 'relative',
              }}>
                {/* Heart outline */}
                <svg viewBox="0 0 14 14" width="14" height="14" style={{ position: 'absolute' }}>
                  <path d="M7 12 L1.5 6.5 Q0 5 0 3.5 Q0 1 2.5 0.5 Q5 -0.5 7 2 Q9 -0.5 11.5 0.5 Q14 1 14 3.5 Q14 5 12.5 6.5 Z"
                    fill={full ? '#cc2222' : half ? '#cc2222' : '#333'}
                    stroke="#111" strokeWidth="0.8" />
                </svg>
                {half && (
                  <svg viewBox="0 0 14 14" width="14" height="14" style={{ position: 'absolute', clipPath: 'inset(0 50% 0 0)' }}>
                    <path d="M7 12 L1.5 6.5 Q0 5 0 3.5 Q0 1 2.5 0.5 Q5 -0.5 7 2 Q9 -0.5 11.5 0.5 Q14 1 14 3.5 Q14 5 12.5 6.5 Z"
                      fill="#cc2222" stroke="#111" strokeWidth="0.8" />
                  </svg>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Inventory overlay */}
      {inventoryOpen && locked && (
        <div style={{
          position: 'fixed', inset: 0,
          background: 'rgba(0,0,0,0.7)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 30, cursor: 'default',
        }}
        onClick={(e) => e.stopPropagation()}
        >
          <div style={{
            background: '#2a2a2e',
            borderRadius: 6,
            padding: 16,
            display: 'flex',
            gap: 24,
            border: '1px solid rgba(255,255,255,0.1)',
          }}>
            {/* Main inventory grid */}
            <div>
              <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11, marginBottom: 8 }}>Inventory</div>
              {/* Storage rows (slots 9-35) */}
              {[0, 1, 2].map(row => (
                <div key={row} style={{ display: 'flex', gap: 2, marginBottom: 2 }}>
                  {Array.from({ length: 9 }, (_, col) => {
                    const idx = 9 + row * 9 + col;
                    const slot = invSnapshot[idx];
                    return (
                      <div key={idx} onClick={() => {
                        const inv = gameRef.current?.player.inventory;
                        if (!inv) return;
                        const result = inv.clickSlot(heldItem, 'inv', idx);
                        if (result.changed) {
                          setHeldItem(result.newHeld);
                          setInvSnapshot([...inv.slots]);
                        }
                      }} style={{
                        width: 38, height: 38, borderRadius: 3,
                        border: '1px solid rgba(255,255,255,0.1)',
                        background: 'rgba(0,0,0,0.3)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        cursor: 'pointer', position: 'relative',
                      }}>
                        {slot && (
                          <>
                            <div style={{ width: 24, height: 24, borderRadius: 2, background: getBlockColor(slot.blockType),
                              boxShadow: 'inset -1px -1px 0 rgba(0,0,0,0.3), inset 1px 1px 0 rgba(255,255,255,0.1)' }} />
                            {slot.count > 1 && <div style={{ position: 'absolute', bottom: 1, right: 3, fontSize: 9, color: 'white', textShadow: '0 1px 2px #000', fontWeight: 600 }}>{slot.count}</div>}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
              {/* Hotbar row (slots 0-8) with separator */}
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.15)', marginTop: 6, paddingTop: 6, display: 'flex', gap: 2 }}>
                {Array.from({ length: 9 }, (_, i) => {
                  const slot = invSnapshot[i];
                  return (
                    <div key={i} onClick={() => {
                      const inv = gameRef.current?.player.inventory;
                      if (!inv) return;
                      const result = inv.clickSlot(heldItem, 'inv', i);
                      if (result.changed) {
                        setHeldItem(result.newHeld);
                        setInvSnapshot([...inv.slots]);
                      }
                    }} style={{
                      width: 38, height: 38, borderRadius: 3,
                      border: i === selectedSlot ? '2px solid white' : '1px solid rgba(255,255,255,0.15)',
                      background: i === selectedSlot ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.3)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      cursor: 'pointer', position: 'relative',
                    }}>
                      {slot && (
                        <>
                          <div style={{ width: 24, height: 24, borderRadius: 2, background: getBlockColor(slot.blockType),
                            boxShadow: 'inset -1px -1px 0 rgba(0,0,0,0.3), inset 1px 1px 0 rgba(255,255,255,0.1)' }} />
                          {slot.count > 1 && <div style={{ position: 'absolute', bottom: 1, right: 3, fontSize: 9, color: 'white', textShadow: '0 1px 2px #000', fontWeight: 600 }}>{slot.count}</div>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Crafting area */}
            <div>
              <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11, marginBottom: 8 }}>Crafting</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                {/* 2x2 grid */}
                <div>
                  {[0, 1].map(row => (
                    <div key={row} style={{ display: 'flex', gap: 2, marginBottom: 2 }}>
                      {[0, 1].map(col => {
                        const idx = row * 2 + col;
                        const slot = craftSnapshot[idx];
                        return (
                          <div key={idx} onClick={() => {
                            const inv = gameRef.current?.player.inventory;
                            if (!inv) return;
                            const result = inv.clickSlot(heldItem, 'craft', idx);
                            if (result.changed) {
                              setHeldItem(result.newHeld);
                              setCraftSnapshot([...inv.craftGrid]);
                              setCraftResult(inv.craftResult ? { ...inv.craftResult } : null);
                              setInvSnapshot([...inv.slots]);
                            }
                          }} style={{
                            width: 38, height: 38, borderRadius: 3,
                            border: '1px solid rgba(255,255,255,0.15)',
                            background: 'rgba(60,40,20,0.3)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            cursor: 'pointer', position: 'relative',
                          }}>
                            {slot && (
                              <>
                                <div style={{ width: 24, height: 24, borderRadius: 2, background: getBlockColor(slot.blockType),
                                  boxShadow: 'inset -1px -1px 0 rgba(0,0,0,0.3), inset 1px 1px 0 rgba(255,255,255,0.1)' }} />
                                {slot.count > 1 && <div style={{ position: 'absolute', bottom: 1, right: 3, fontSize: 9, color: 'white', textShadow: '0 1px 2px #000', fontWeight: 600 }}>{slot.count}</div>}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                {/* Arrow */}
                <div style={{ color: 'rgba(255,255,255,0.3)', fontSize: 20 }}>&#x2192;</div>
                {/* Result slot */}
                <div onClick={() => {
                  const inv = gameRef.current?.player.inventory;
                  if (!inv) return;
                  const result = inv.clickSlot(heldItem, 'result', 0);
                  if (result.changed) {
                    setHeldItem(result.newHeld);
                    setCraftSnapshot([...inv.craftGrid]);
                    setCraftResult(inv.craftResult ? { ...inv.craftResult } : null);
                    setInvSnapshot([...inv.slots]);
                    Audio.playClick();
                  }
                }} style={{
                  width: 44, height: 44, borderRadius: 4,
                  border: craftResult ? '2px solid rgba(255,200,50,0.5)' : '1px solid rgba(255,255,255,0.1)',
                  background: craftResult ? 'rgba(255,200,50,0.08)' : 'rgba(0,0,0,0.3)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  cursor: craftResult ? 'pointer' : 'default', position: 'relative',
                }}>
                  {craftResult && (
                    <>
                      <div style={{ width: 28, height: 28, borderRadius: 2, background: getBlockColor(craftResult.blockType),
                        boxShadow: 'inset -1px -1px 0 rgba(0,0,0,0.3), inset 1px 1px 0 rgba(255,255,255,0.1)' }} />
                      <div style={{ position: 'absolute', bottom: 1, right: 3, fontSize: 10, color: 'white', textShadow: '0 1px 2px #000', fontWeight: 600 }}>{craftResult.count}</div>
                    </>
                  )}
                </div>
              </div>
              {/* Held item indicator */}
              {heldItem && (
                <div style={{ marginTop: 16, color: 'rgba(255,255,255,0.5)', fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div style={{ width: 16, height: 16, borderRadius: 2, background: getBlockColor(heldItem.blockType) }} />
                  {BLOCK_NAMES[heldItem.blockType] || 'Block'} x{heldItem.count}
                </div>
              )}
              <div style={{ marginTop: 12, color: 'rgba(255,255,255,0.2)', fontSize: 10 }}>Press E to close</div>
            </div>
          </div>
        </div>
      )}

      {/* Hotbar */}
      {locked && !inventoryOpen && (
        <div style={{
          position: 'fixed',
          bottom: 20,
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          gap: 2,
          padding: 3,
          background: 'rgba(0,0,0,0.5)',
          borderRadius: 4,
          pointerEvents: 'none',
          zIndex: 10,
        }}>
          {Array.from({ length: 9 }, (_, i) => {
            const slot = invSnapshot[i];
            const block = slot?.blockType ?? BlockType.Air;
            return (
              <div key={i} style={{
                width: 44, height: 44,
                border: i === selectedSlot ? '2px solid white' : '2px solid rgba(255,255,255,0.15)',
                borderRadius: 3,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                position: 'relative',
                background: i === selectedSlot ? 'rgba(255,255,255,0.1)' : 'transparent',
              }}>
                {slot && (
                  <div style={{
                    width: 28, height: 28, borderRadius: 2,
                    background: getBlockColor(block),
                    boxShadow: 'inset -2px -2px 0 rgba(0,0,0,0.3), inset 2px 2px 0 rgba(255,255,255,0.15)',
                  }} />
                )}
                {slot && !flyMode && slot.count > 0 && (
                  <div style={{
                    position: 'absolute', top: 2, right: 4,
                    fontSize: 10, fontWeight: 600, color: 'white',
                    textShadow: '0 1px 2px rgba(0,0,0,0.9)', lineHeight: 1,
                  }}>{slot.count}</div>
                )}
                <div style={{
                  position: 'absolute', bottom: -16, fontSize: 9,
                  color: i === selectedSlot ? 'white' : 'rgba(255,255,255,0.4)',
                  whiteSpace: 'nowrap', textShadow: '0 1px 2px rgba(0,0,0,0.8)',
                }}>{slot ? (BLOCK_NAMES[block] || '') : ''}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Start screen */}
      {!locked && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0,0,0,0.6)',
            zIndex: 20,
            cursor: 'pointer',
          }}
          onClick={() => {
            containerRef.current?.querySelector('canvas')?.requestPointerLock();
          }}
        >
          <div style={{
            color: 'white',
            fontSize: 18,
            fontFamily: 'system-ui, sans-serif',
            fontWeight: 500,
            marginBottom: 16,
            letterSpacing: '-0.01em',
          }}>
            Click to play
          </div>
          <div style={{
            color: 'rgba(255,255,255,0.4)',
            fontSize: 13,
            fontFamily: 'system-ui, sans-serif',
            lineHeight: 2,
            textAlign: 'center',
          }}>
            WASD to move, Space to jump, Shift to sprint<br />
            Left click to break, Right click to place<br />
            Scroll or 1-9 to select block<br />
            Double-tap Space to fly
          </div>
        </div>
      )}
    </div>
  );
}
