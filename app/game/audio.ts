// Audio system: loads real .ogg files from /sounds/ if available,
// falls back to procedural Web Audio API synthesis

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let musicGain: GainNode | null = null;
let sfxGain: GainNode | null = null;
let musicPlaying = false;
let musicTimeout: ReturnType<typeof setTimeout> | null = null;
let musicElement: HTMLAudioElement | null = null;

// Cache for loaded audio buffers
const bufferCache = new Map<string, AudioBuffer | null>();
const loadPromises = new Map<string, Promise<AudioBuffer | null>>();

// Sound file paths - place .ogg files in /public/sounds/
// Sounds with multiple variants use arrays for random selection
const SOUND_FILES: Record<string, string> = {
  break: '/sounds/break.ogg',
  break1: '/sounds/break1.ogg',
  break2: '/sounds/break2.ogg',
  break3: '/sounds/break3.ogg',
  break4: '/sounds/break4.ogg',
  place: '/sounds/place.ogg',
  place1: '/sounds/place1.ogg',
  place2: '/sounds/place2.ogg',
  place3: '/sounds/place3.ogg',
  step: '/sounds/step.ogg',
  step1: '/sounds/step1.ogg',
  step2: '/sounds/step2.ogg',
  step3: '/sounds/step3.ogg',
  step4: '/sounds/step4.ogg',
  jump: '/sounds/jump.ogg',
  hurt: '/sounds/hurt.ogg',
  hurt1: '/sounds/hurt1.ogg',
  hurt2: '/sounds/hurt2.ogg',
  hurt3: '/sounds/hurt3.ogg',
  hit: '/sounds/hit.ogg',
  pickup: '/sounds/pickup.ogg',
  explode: '/sounds/explode.ogg',
  explode1: '/sounds/explode1.ogg',
  explode2: '/sounds/explode2.ogg',
  explode3: '/sounds/explode3.ogg',
  portal: '/sounds/portal.ogg',
  zombie: '/sounds/zombie.ogg',
  zombie1: '/sounds/zombie1.ogg',
  zombie2: '/sounds/zombie2.ogg',
  zombie3: '/sounds/zombie3.ogg',
  zombiehurt: '/sounds/zombiehurt.ogg',
  zombiedeath: '/sounds/zombiedeath.ogg',
  creeper: '/sounds/creeper.ogg',
  creepersay: '/sounds/creepersay.ogg',
  creeperdeath: '/sounds/creeperdeath.ogg',
  pig: '/sounds/pig.ogg',
  pig1: '/sounds/pig1.ogg',
  pig2: '/sounds/pig2.ogg',
  pig3: '/sounds/pig3.ogg',
  pigdeath: '/sounds/pigdeath.ogg',
  glass: '/sounds/glass.ogg',
  fallbig: '/sounds/fallbig.ogg',
  fallsmall: '/sounds/fallsmall.ogg',
  orb: '/sounds/orb.ogg',
  levelup: '/sounds/levelup.ogg',
  click: '/sounds/click.ogg',
  splash: '/sounds/splash.ogg',
  lava: '/sounds/lava.ogg',
  lavapop: '/sounds/lavapop.ogg',
  fire: '/sounds/fire.ogg',
  fizz: '/sounds/fizz.ogg',
  ghast: '/sounds/ghast.ogg',
  skeleton: '/sounds/skeleton.ogg',
  spider: '/sounds/spider.ogg',
  enderman: '/sounds/enderman.ogg',
};

// Pick a random variant from available keys
function pickVariant(base: string, maxVariants: number): string {
  const idx = Math.floor(Math.random() * maxVariants) + 1;
  const key = `${base}${idx}`;
  if (bufferCache.has(SOUND_FILES[key]) && bufferCache.get(SOUND_FILES[key])) return key;
  return base; // fallback to base
}

function getCtx(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(ctx.destination);

    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.6;
    sfxGain.connect(masterGain);

    musicGain = ctx.createGain();
    musicGain.gain.value = 0.25;
    musicGain.connect(masterGain);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Try to load a sound file, returns null if not found
async function loadSound(path: string): Promise<AudioBuffer | null> {
  if (bufferCache.has(path)) return bufferCache.get(path) ?? null;
  if (loadPromises.has(path)) return loadPromises.get(path)!;

  const promise = (async () => {
    try {
      const ac = getCtx();
      const resp = await fetch(path);
      if (!resp.ok) throw new Error('not found');
      const arrayBuf = await resp.arrayBuffer();
      const audioBuf = await ac.decodeAudioData(arrayBuf);
      bufferCache.set(path, audioBuf);
      return audioBuf;
    } catch {
      bufferCache.set(path, null);
      return null;
    }
  })();

  loadPromises.set(path, promise);
  return promise;
}

// Play a loaded buffer with optional pitch randomization
function playBuffer(buffer: AudioBuffer, volume = 1, pitchVariance = 0): void {
  const ac = getCtx();
  const src = ac.createBufferSource();
  src.buffer = buffer;
  if (pitchVariance > 0) {
    src.playbackRate.value = 1 + (Math.random() - 0.5) * pitchVariance;
  }
  const g = ac.createGain();
  g.gain.value = volume;
  src.connect(g);
  g.connect(sfxGain!);
  src.start();
}

// Try to play a real sound, return true if it played
function tryPlayReal(key: string, volume = 1, pitchVariance = 0.1): boolean {
  const path = SOUND_FILES[key];
  if (!path) return false;
  const buffer = bufferCache.get(path);
  if (buffer) {
    playBuffer(buffer, volume, pitchVariance);
    return true;
  }
  loadSound(path);
  return false;
}

// ---- Procedural fallbacks ----
function noise(ac: AudioContext, duration: number, gain: number, filterFreq: number, filterQ: number, dest: AudioNode): void {
  const bufferSize = Math.floor(ac.sampleRate * duration);
  const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = filterFreq;
  filter.Q.value = filterQ;
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
  src.connect(filter);
  filter.connect(g);
  g.connect(dest);
  src.start();
}

function tone(ac: AudioContext, freq: number, duration: number, gain: number, type: OscillatorType, dest: AudioNode, attack = 0.01): void {
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(0, ac.currentTime);
  g.gain.linearRampToValueAtTime(gain, ac.currentTime + attack);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
  osc.connect(g);
  g.connect(dest);
  osc.start();
  osc.stop(ac.currentTime + duration);
}

// ---- Public API: each tries real file first, then procedural ----

export function playBlockBreak(): void {
  if (tryPlayReal(pickVariant('break', 4), 0.7, 0.15)) return;
  const ac = getCtx();
  noise(ac, 0.15, 0.4, 800, 1.5, sfxGain!);
  noise(ac, 0.08, 0.3, 2000, 2, sfxGain!);
  tone(ac, 150, 0.1, 0.15, 'square', sfxGain!, 0.005);
}

export function playBlockPlace(): void {
  if (tryPlayReal(pickVariant('place', 3), 0.7, 0.15)) return;
  const ac = getCtx();
  tone(ac, 200, 0.12, 0.25, 'sine', sfxGain!, 0.005);
  tone(ac, 400, 0.06, 0.1, 'triangle', sfxGain!, 0.005);
  noise(ac, 0.06, 0.15, 600, 2, sfxGain!);
}

export function playFootstep(): void {
  if (tryPlayReal(pickVariant('step', 4), 0.4, 0.2)) return;
  const ac = getCtx();
  noise(ac, 0.04, 0.08, 300 + Math.random() * 200, 3, sfxGain!);
  tone(ac, 100 + Math.random() * 40, 0.05, 0.05, 'sine', sfxGain!, 0.003);
}

export function playJump(): void {
  if (tryPlayReal('jump', 0.4, 0.1)) return;
  // Subtle soft thud - like a footstep but slightly different
  const ac = getCtx();
  noise(ac, 0.05, 0.06, 200, 2, sfxGain!);
}

export function playHurt(): void {
  if (tryPlayReal('hurt', 0.8, 0.1)) return;
  const ac = getCtx();
  const osc = ac.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(400, ac.currentTime);
  osc.frequency.exponentialRampToValueAtTime(100, ac.currentTime + 0.2);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.2, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.25);
  osc.connect(g);
  g.connect(sfxGain!);
  osc.start();
  osc.stop(ac.currentTime + 0.25);
  noise(ac, 0.15, 0.15, 1200, 1, sfxGain!);
}

export function playItemPickup(): void {
  if (tryPlayReal('pickup', 0.6, 0.15)) return;
  const ac = getCtx();
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(500, ac.currentTime);
  osc.frequency.exponentialRampToValueAtTime(1200, ac.currentTime + 0.08);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.15, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.12);
  osc.connect(g);
  g.connect(sfxGain!);
  osc.start();
  osc.stop(ac.currentTime + 0.12);
}

export function playExplosion(): void {
  if (tryPlayReal(pickVariant('explode', 3), 0.9)) return;
  const ac = getCtx();
  noise(ac, 0.5, 0.5, 200, 0.5, sfxGain!);
  noise(ac, 0.3, 0.4, 80, 1, sfxGain!);
  tone(ac, 60, 0.4, 0.3, 'sine', sfxGain!, 0.01);
}

export function playZombieGroan(): void {
  if (tryPlayReal(pickVariant('zombie', 3), 0.5, 0.15)) return;
  const ac = getCtx();
  const osc = ac.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(80 + Math.random() * 30, ac.currentTime);
  const lfo = ac.createOscillator();
  lfo.frequency.value = 5 + Math.random() * 3;
  const lfoGain = ac.createGain();
  lfoGain.gain.value = 15;
  lfo.connect(lfoGain);
  lfoGain.connect(osc.frequency);
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 400;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.08, ac.currentTime);
  g.gain.linearRampToValueAtTime(0.12, ac.currentTime + 0.2);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.6);
  osc.connect(filter);
  filter.connect(g);
  g.connect(sfxGain!);
  osc.start();
  lfo.start();
  osc.stop(ac.currentTime + 0.6);
  lfo.stop(ac.currentTime + 0.6);
}

export function playCreeperHiss(): void {
  if (tryPlayReal('creeper', 0.6)) return;
  const ac = getCtx();
  const bufferSize = Math.floor(ac.sampleRate * 1.5);
  const buf = ac.createBuffer(1, bufferSize, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(4000, ac.currentTime);
  filter.frequency.linearRampToValueAtTime(8000, ac.currentTime + 1.5);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.05, ac.currentTime);
  g.gain.linearRampToValueAtTime(0.3, ac.currentTime + 1.2);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 1.5);
  src.connect(filter);
  filter.connect(g);
  g.connect(sfxGain!);
  src.start();
}

export function playPigOink(): void {
  if (tryPlayReal(pickVariant('pig', 3), 0.5, 0.2)) return;
  const ac = getCtx();
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  const baseFreq = 300 + Math.random() * 100;
  osc.frequency.setValueAtTime(baseFreq, ac.currentTime);
  osc.frequency.setValueAtTime(baseFreq * 1.3, ac.currentTime + 0.05);
  osc.frequency.setValueAtTime(baseFreq * 0.8, ac.currentTime + 0.1);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.1, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.15);
  osc.connect(g);
  g.connect(sfxGain!);
  osc.start();
  osc.stop(ac.currentTime + 0.15);
}

export function playPortal(): void {
  if (tryPlayReal('portal', 0.6)) return;
  const ac = getCtx();
  noise(ac, 0.8, 0.2, 500, 0.5, sfxGain!);
  tone(ac, 200, 0.6, 0.1, 'sine', sfxGain!, 0.05);
  tone(ac, 300, 0.5, 0.08, 'sine', sfxGain!, 0.1);
  tone(ac, 450, 0.4, 0.06, 'sine', sfxGain!, 0.15);
}

// Additional sound effects
export function playMobDeath(mobType: string): void {
  tryPlayReal(`${mobType}death`, 0.6) || tryPlayReal(mobType, 0.6, 0.3);
}

export function playMobHurt(mobType: string): void {
  tryPlayReal(`${mobType}hurt`, 0.5) || tryPlayReal(mobType, 0.5, 0.2);
}

export function playHitEntity(): void {
  tryPlayReal('hit', 0.5);
}

export function playFallDamage(big: boolean): void {
  tryPlayReal(big ? 'fallbig' : 'fallsmall', 0.7);
}

export function playOrb(): void {
  tryPlayReal('orb', 0.4, 0.15);
}

export function playLevelUp(): void {
  tryPlayReal('levelup', 0.6);
}

export function playClick(): void {
  tryPlayReal('click', 0.5);
}

export function playSplash(): void {
  tryPlayReal('splash', 0.6);
}

export function playGlassBreak(): void {
  tryPlayReal('glass', 0.7, 0.1);
}

export function playFizz(): void {
  tryPlayReal('fizz', 0.4);
}

// ---- Music ----
// Tries to play /sounds/music.ogg first, then falls back to generative piano

const SCALE = [0, 2, 4, 7, 9];
const BASE_NOTE = 60;

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function playPianoNote(ac: AudioContext, midi: number, time: number, duration: number, velocity: number): void {
  const freq = midiToFreq(midi);
  const harmonics = [1, 2, 3, 4, 5];
  const amps = [1, 0.5, 0.25, 0.1, 0.05];
  for (let h = 0; h < harmonics.length; h++) {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq * harmonics[h];
    const g = ac.createGain();
    const amp = velocity * amps[h] * 0.08;
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(amp, time + 0.01);
    g.gain.exponentialRampToValueAtTime(amp * 0.3, time + duration * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(g);
    g.connect(musicGain!);
    osc.start(time);
    osc.stop(time + duration);
  }
}

function scheduleMusicalPhrase(ac: AudioContext): void {
  if (!musicPlaying) return;
  const now = ac.currentTime;
  const phraseLength = 8 + Math.floor(Math.random() * 8);
  let time = now + 0.5;
  const octaveOffset = (Math.floor(Math.random() * 3) - 1) * 12;
  for (let i = 0; i < phraseLength; i++) {
    const scaleIdx = Math.floor(Math.random() * SCALE.length);
    const octave = Math.floor(Math.random() * 2) * 12;
    const midi = BASE_NOTE + SCALE[scaleIdx] + octave + octaveOffset;
    const noteGap = 0.4 + Math.random() * 1.2;
    const duration = 2 + Math.random() * 4;
    const velocity = 0.3 + Math.random() * 0.5;
    playPianoNote(ac, midi, time, duration, velocity);
    if (Math.random() > 0.7) {
      const chord2 = SCALE[(scaleIdx + 2) % SCALE.length];
      playPianoNote(ac, BASE_NOTE + chord2 + octave + octaveOffset, time + 0.02, duration * 0.8, velocity * 0.6);
    }
    if (Math.random() > 0.85) {
      const bassNote = BASE_NOTE - 12 + SCALE[Math.floor(Math.random() * SCALE.length)];
      playPianoNote(ac, bassNote, time, duration * 1.5, velocity * 0.4);
    }
    time += noteGap;
  }
  const pause = 3 + Math.random() * 6;
  const totalDuration = (time - now) + pause;
  musicTimeout = setTimeout(() => {
    if (musicPlaying) scheduleMusicalPhrase(ac);
  }, totalDuration * 1000);
}

export function startMusic(): void {
  if (musicPlaying) return;
  musicPlaying = true;

  const audio = new Audio('/sounds/music.ogg');
  audio.volume = 0.3;
  audio.loop = true;

  const tryPlay = () => {
    if (!musicPlaying) return;
    audio.play().then(() => {
      musicElement = audio;
    }).catch(() => {
      const ac = getCtx();
      scheduleMusicalPhrase(ac);
    });
  };

  audio.addEventListener('error', () => {
    if (!musicPlaying) return;
    const ac = getCtx();
    scheduleMusicalPhrase(ac);
  }, { once: true });

  // If already loaded (cached), play immediately
  if (audio.readyState >= 3) {
    tryPlay();
  } else {
    audio.addEventListener('canplaythrough', tryPlay, { once: true });
    audio.load();
  }
}

export function stopMusic(): void {
  musicPlaying = false;
  if (musicElement) {
    musicElement.pause();
    musicElement = null;
  }
  if (musicTimeout) {
    clearTimeout(musicTimeout);
    musicTimeout = null;
  }
}

export function initAudio(): void {
  getCtx();
  // Pre-load all sound files in background
  for (const path of Object.values(SOUND_FILES)) {
    loadSound(path);
  }
}

export function disposeAudio(): void {
  stopMusic();
  if (ctx) {
    ctx.close();
    ctx = null;
    masterGain = null;
    musicGain = null;
    sfxGain = null;
  }
  bufferCache.clear();
  loadPromises.clear();
}
