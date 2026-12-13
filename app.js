const MIN_BPM = 20;
const MAX_BPM = 300;
const STORAGE_KEY = 'metro_config_v1';

const defaultState = {
  bpm: 120,
  beatsPerBar: 4,
  soundAccent: 'woodblock',
  pitchAccent: 1.3,
  soundBeat: 'mechanical',
  pitchBeat: 0.9,
  volume: 0.85,
  bgMode: 'both',
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...defaultState };
    const parsed = JSON.parse(raw);
    return {
      bpm: clampInt(parsed.bpm, MIN_BPM, MAX_BPM, defaultState.bpm),
      beatsPerBar: clampInt(parsed.beatsPerBar, 1, 8, defaultState.beatsPerBar),
      soundAccent: isValidSound(parsed.soundAccent) ? parsed.soundAccent : defaultState.soundAccent,
      pitchAccent: clampFloat(parsed.pitchAccent, 0.6, 1.6, defaultState.pitchAccent),
      soundBeat: isValidSound(parsed.soundBeat) ? parsed.soundBeat : defaultState.soundBeat,
      pitchBeat: clampFloat(parsed.pitchBeat, 0.6, 1.6, defaultState.pitchBeat),
      volume: clampFloat(parsed.volume, 0, 1, defaultState.volume),
      bgMode: ['metronome', 'lights', 'both', 'none'].includes(parsed.bgMode)
        ? parsed.bgMode
        : defaultState.bgMode,
    };
  } catch {
    return { ...defaultState };
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

function isValidSound(val) {
  return ['woodblock', 'bell', 'mechanical', 'digital', 'stick', 'drum'].includes(val);
}

function clampInt(val, min, max, fallback) {
  const n = Number.parseInt(val, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampFloat(val, min, max, fallback) {
  const n = Number.parseFloat(val);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const state = loadState();

// DOM references
const tempoInput = document.getElementById('tempo-input');
const stepButtons = document.querySelectorAll('[data-tempo-delta]');
const meterRadios = document.querySelectorAll('input[name="meter"]');
const meterPills = document.querySelectorAll('[data-beat-pill]');
const playBtn = document.getElementById('play-btn');
const configBtn = document.getElementById('config-btn');
const configDialog = document.getElementById('config-dialog');
const closeConfigBtn = document.getElementById('close-config-btn');

const soundAccentSelect = document.getElementById('sound-accent');
const pitchAccentInput = document.getElementById('pitch-accent');
const previewAccentBtn = document.getElementById('preview-accent');

const soundBeatSelect = document.getElementById('sound-beat');
const pitchBeatInput = document.getElementById('pitch-beat');
const previewBeatBtn = document.getElementById('preview-beat');

const volumeInput = document.getElementById('volume-range');
const bgModeRadios = document.querySelectorAll('input[name="bg_mode"]');

const lightArray = document.getElementById('light-array');
const pendulumArm = document.getElementById('pendulum-arm');
const pendulumWeight = document.getElementById('pendulum-weight');
const escapementFlash = document.getElementById('escapement-flash');

// Progressive enhancement & Modern Web Guidance fallbacks
if (!('commandForElement' in HTMLButtonElement.prototype)) {
  let polyfillReady = false;
  import('https://esm.run/invokers-polyfill')
    .then(() => {
      polyfillReady = true;
    })
    .catch(() => {});
  configBtn.addEventListener('click', () => {
    if (!polyfillReady && !configDialog.open) configDialog.showModal();
  });
  closeConfigBtn.addEventListener('click', () => {
    if (!polyfillReady && configDialog.open) configDialog.close();
  });
}

if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

// =========================
// Web Audio Synthesizer
// =========================
let audioCtx = null;
let noiseBuffer = null;

function ensureAudioContext() {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
    noiseBuffer = createNoiseBuffer(audioCtx);
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function createNoiseBuffer(ctx) {
  const length = Math.floor(ctx.sampleRate * 0.15);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function synthesizeVoice(type, time, pitch, gainAmount) {
  if (gainAmount <= 0.001) return;
  const ctx = ensureAudioContext();

  const master = ctx.createGain();
  master.gain.setValueAtTime(gainAmount, time);
  master.connect(ctx.destination);

  switch (type) {
    case 'woodblock': {
      // Resonant hardwood tone + short mallet click
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(920 * pitch, time);
      osc.frequency.exponentialRampToValueAtTime(590 * pitch, time + 0.032);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(760 * pitch, time);
      bp.Q.setValueAtTime(4.5, time);

      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(1.0, time + 0.002);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.075);

      osc.connect(bp);
      bp.connect(env);
      env.connect(master);
      osc.start(time);
      osc.stop(time + 0.08);

      // Subtle attack transient
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.setValueAtTime(1800 * pitch, time);
      nFilter.Q.setValueAtTime(2.5, time);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.35, time);
      nEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.012);
      noise.connect(nFilter);
      nFilter.connect(nEnv);
      nEnv.connect(master);
      noise.start(time);
      noise.stop(time + 0.015);
      break;
    }

    case 'mechanical': {
      // Crisp Wittner-style escapement snap + wooden case resonance
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1950 * pitch, time);
      filter.Q.setValueAtTime(3.8, time);

      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.001, time);
      nEnv.gain.linearRampToValueAtTime(1.1, time + 0.0012);
      nEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.022);

      noise.connect(filter);
      filter.connect(nEnv);
      nEnv.connect(master);
      noise.start(time);
      noise.stop(time + 0.026);

      const bodyOsc = ctx.createOscillator();
      const bodyEnv = ctx.createGain();
      bodyOsc.type = 'sine';
      bodyOsc.frequency.setValueAtTime(380 * pitch, time);
      bodyOsc.frequency.exponentialRampToValueAtTime(145 * pitch, time + 0.024);
      bodyEnv.gain.setValueAtTime(0.65, time);
      bodyEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.03);
      bodyOsc.connect(bodyEnv);
      bodyEnv.connect(master);
      bodyOsc.start(time);
      bodyOsc.stop(time + 0.035);
      break;
    }

    case 'digital': {
      // Pure studio quartz beep
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880 * pitch, time);

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(0.85, time + 0.0025);
      env.gain.exponentialRampToValueAtTime(0.0008, time + 0.062);

      osc.connect(env);
      env.connect(master);
      osc.start(time);
      osc.stop(time + 0.068);
      break;
    }

    case 'stick': {
      // Rimshot / drumstick click
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2100, time);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.85, time);
      nEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.018);
      noise.connect(hp);
      hp.connect(nEnv);
      nEnv.connect(master);
      noise.start(time);
      noise.stop(time + 0.022);

      for (const ratio of [1420, 2190]) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(ratio * pitch, time);
        env.gain.setValueAtTime(0.45, time);
        env.gain.exponentialRampToValueAtTime(0.001, time + 0.034);
        osc.connect(env);
        env.connect(master);
        osc.start(time);
        osc.stop(time + 0.038);
      }
      break;
    }

    case 'bell': {
      // Classic metallic measure accent bell
      const partials = [
        { freq: 1180, amp: 0.7, decay: 0.34 },
        { freq: 2490, amp: 0.38, decay: 0.2 },
        { freq: 3820, amp: 0.22, decay: 0.11 },
      ];
      for (const p of partials) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.freq * pitch, time);
        env.gain.setValueAtTime(0.001, time);
        env.gain.linearRampToValueAtTime(p.amp, time + 0.0018);
        env.gain.exponentialRampToValueAtTime(0.0008, time + p.decay);
        osc.connect(env);
        env.connect(master);
        osc.start(time);
        osc.stop(time + p.decay + 0.01);
      }
      break;
    }

    case 'drum': {
      // Punchy membrane pulse
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(250 * pitch, time);
      osc.frequency.exponentialRampToValueAtTime(64 * pitch, time + 0.055);

      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(1.0, time + 0.002);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.13);

      osc.connect(env);
      env.connect(master);
      osc.start(time);
      osc.stop(time + 0.14);
      break;
    }
  }
}

// =========================
// Scheduler & Visual Engine
// =========================
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.1;

let isPlaying = false;
let schedulerTimerId = null;
let rafId = null;

let nextNoteTime = 0;
let nextBeatIndex = 0;
let swingCounter = 0;
let scheduledBeats = [];
let activeBeatRef = null;
let lastTriggeredSwing = -1;
let currentAngleDeg = 0;

function scheduleBeat(beatIndex, time, swingIndex) {
  const isAccent = beatIndex === 0;
  const sound = isAccent ? state.soundAccent : state.soundBeat;
  const pitch = isAccent ? state.pitchAccent : state.pitchBeat;
  const beatGain = state.volume * (isAccent ? 1.0 : 0.82);

  synthesizeVoice(sound, time, pitch, beatGain);

  const duration = 60 / state.bpm;
  scheduledBeats.push({
    beatIndex,
    isAccent,
    time,
    duration,
    swingDir: swingIndex % 2 === 0 ? 1 : -1,
    swingIndex,
  });
}

function runScheduler() {
  const ctx = ensureAudioContext();
  while (nextNoteTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
    const beatIdx = nextBeatIndex % state.beatsPerBar;
    scheduleBeat(beatIdx, nextNoteTime, swingCounter);
    nextNoteTime += 60 / state.bpm;
    nextBeatIndex = (beatIdx + 1) % state.beatsPerBar;
    swingCounter += 1;
  }
}

function setPendulumAngle(deg) {
  currentAngleDeg = deg;
  document.documentElement.style.setProperty('--pendulum-angle', `${deg.toFixed(2)}deg`);
  pendulumArm.setAttribute('transform', `rotate(${deg.toFixed(2)} 200 445)`);
}

function updateWeightPosition() {
  // Real mechanical metronome: slower BPM = weight near top (y=96), faster BPM = weight near bottom (y=390)
  const t = (state.bpm - MIN_BPM) / (MAX_BPM - MIN_BPM);
  const y = 96 + t * 294;
  pendulumWeight.setAttribute('transform', `translate(0, ${y.toFixed(1)})`);
}

let beatFlashTimeoutId = null;

function triggerBeatVisuals(beatIndex, isAccent) {
  // 1. Compás pill highlight
  for (const pill of meterPills) {
    pill.classList.remove('is-beat-accent', 'is-beat-normal');
  }
  const activePill = meterPills[beatIndex];
  if (activePill) {
    activePill.classList.add(isAccent ? 'is-beat-accent' : 'is-beat-normal');
  }

  // 2. Background stage lights
  const lights = lightArray.children;
  for (let i = 0; i < lights.length; i++) {
    lights[i].classList.toggle('is-lit', i === beatIndex);
  }

  // 3. Ambient bloom & mechanical escapement flash
  const rgb = isAccent ? '245, 158, 11' : '56, 189, 248';
  document.documentElement.style.setProperty('--bloom-color', rgb);
  document.documentElement.style.setProperty('--bloom-opacity', isAccent ? '0.32' : '0.2');
  escapementFlash.setAttribute('fill', `rgba(${rgb}, 0.55)`);

  clearTimeout(beatFlashTimeoutId);
  const flashMs = Math.min(220, Math.max(70, (60 / state.bpm) * 420));
  beatFlashTimeoutId = setTimeout(() => {
    for (const pill of meterPills) {
      pill.classList.remove('is-beat-accent', 'is-beat-normal');
    }
    for (const light of lights) {
      light.classList.remove('is-lit');
    }
    document.documentElement.style.setProperty('--bloom-opacity', '0.07');
    escapementFlash.setAttribute('fill', 'rgba(245, 158, 11, 0)');
  }, flashMs);
}

function clearVisualHighlights() {
  clearTimeout(beatFlashTimeoutId);
  for (const pill of meterPills) {
    pill.classList.remove('is-beat-accent', 'is-beat-normal');
  }
  for (const light of lightArray.children) {
    light.classList.remove('is-lit');
  }
  document.documentElement.style.setProperty('--bloom-opacity', '0.06');
  escapementFlash.setAttribute('fill', 'rgba(245, 158, 11, 0)');
}

function animationLoop() {
  if (!isPlaying || !audioCtx) return;

  const now = audioCtx.currentTime;

  while (scheduledBeats.length > 0 && scheduledBeats[0].time <= now) {
    activeBeatRef = scheduledBeats.shift();
  }

  if (activeBeatRef) {
    if (activeBeatRef.swingIndex !== lastTriggeredSwing) {
      lastTriggeredSwing = activeBeatRef.swingIndex;
      triggerBeatVisuals(activeBeatRef.beatIndex, activeBeatRef.isAccent);
    }

    const progress = Math.min(1, Math.max(0, (now - activeBeatRef.time) / activeBeatRef.duration));
    // Authentic harmonic pendulum motion: clicks crossing 0° center, reaches ±maxAngle at half-beat
    const maxAngle = state.bpm > 200 ? 21 : 26;
    const angle = activeBeatRef.swingDir * maxAngle * Math.sin(progress * Math.PI);
    setPendulumAngle(angle);
  }

  rafId = requestAnimationFrame(animationLoop);
}

function returnPendulumToRest() {
  if (isPlaying) return;
  if (Math.abs(currentAngleDeg) < 0.15) {
    setPendulumAngle(0);
    return;
  }
  setPendulumAngle(currentAngleDeg * 0.84);
  rafId = requestAnimationFrame(returnPendulumToRest);
}

function startMetronome() {
  if (isPlaying) return;
  const ctx = ensureAudioContext();

  isPlaying = true;
  playBtn.setAttribute('aria-pressed', 'true');
  playBtn.setAttribute('aria-label', 'Detener metrónomo');

  scheduledBeats = [];
  activeBeatRef = null;
  lastTriggeredSwing = -1;
  nextBeatIndex = 0;
  swingCounter = 0;
  nextNoteTime = ctx.currentTime + 0.03;

  cancelAnimationFrame(rafId);
  runScheduler();
  schedulerTimerId = setInterval(runScheduler, LOOKAHEAD_MS);
  rafId = requestAnimationFrame(animationLoop);
}

function stopMetronome() {
  if (!isPlaying) return;
  isPlaying = false;
  playBtn.setAttribute('aria-pressed', 'false');
  playBtn.setAttribute('aria-label', 'Iniciar metrónomo');

  clearInterval(schedulerTimerId);
  schedulerTimerId = null;
  scheduledBeats = [];
  activeBeatRef = null;

  clearVisualHighlights();
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(returnPendulumToRest);
}

function toggleMetronome() {
  if (isPlaying) {
    stopMetronome();
  } else {
    startMetronome();
  }
}

// =========================
// UI State & Controls Sync
// =========================
function setTempo(newBpm, { syncInput = true } = {}) {
  const clamped = clampInt(newBpm, MIN_BPM, MAX_BPM, state.bpm);
  const changed = clamped !== state.bpm;
  state.bpm = clamped;

  if (syncInput) {
    tempoInput.value = String(state.bpm);
  }

  updateWeightPosition();

  // Smooth C0-continuous phase rescaling if playing when tempo changes
  if (changed && isPlaying && audioCtx && activeBeatRef) {
    const now = audioCtx.currentTime;
    const oldProgress = Math.min(0.98, Math.max(0, (now - activeBeatRef.time) / activeBeatRef.duration));
    const newDuration = 60 / state.bpm;
    activeBeatRef.time = now - oldProgress * newDuration;
    activeBeatRef.duration = newDuration;
    const candidateNext = activeBeatRef.time + newDuration;
    if (scheduledBeats.length === 0 && candidateNext > now + 0.015) {
      nextNoteTime = candidateNext;
    }
  }

  saveState();
}

function renderLightArray() {
  lightArray.innerHTML = '';
  for (let i = 0; i < state.beatsPerBar; i++) {
    const col = document.createElement('div');
    col.className = 'stage-light';
    col.dataset.accent = i === 0 ? 'true' : 'false';

    const orb = document.createElement('div');
    orb.className = 'stage-light-orb';
    col.appendChild(orb);

    lightArray.appendChild(col);
  }
}

function updateMeterUI() {
  for (const radio of meterRadios) {
    radio.checked = Number(radio.value) === state.beatsPerBar;
  }
  for (const pill of meterPills) {
    const n = Number(pill.dataset.beatPill);
    pill.classList.toggle('in-bar', n <= state.beatsPerBar);
  }
  renderLightArray();
}

function updateBgModeUI() {
  document.body.dataset.bgMode = state.bgMode;
  for (const radio of bgModeRadios) {
    radio.checked = radio.value === state.bgMode;
  }
}

function initUIFromState() {
  tempoInput.value = String(state.bpm);
  updateWeightPosition();
  updateMeterUI();
  updateBgModeUI();

  soundAccentSelect.value = state.soundAccent;
  pitchAccentInput.value = String(state.pitchAccent);
  soundBeatSelect.value = state.soundBeat;
  pitchBeatInput.value = String(state.pitchBeat);
  volumeInput.value = String(state.volume);
}

// =========================
// Event Listeners
// =========================
playBtn.addEventListener('click', toggleMetronome);

for (const btn of stepButtons) {
  btn.addEventListener('click', () => {
    const delta = Number.parseInt(btn.dataset.tempoDelta, 10);
    setTempo(state.bpm + delta, { syncInput: true });
  });
}

// Live non-intrusive typing + commit on blur / Enter
tempoInput.addEventListener('input', () => {
  const digitsOnly = tempoInput.value.replace(/[^\d]/g, '');
  if (digitsOnly !== tempoInput.value) {
    tempoInput.value = digitsOnly;
  }
  const parsed = Number.parseInt(digitsOnly, 10);
  if (!Number.isNaN(parsed) && parsed >= MIN_BPM && parsed <= MAX_BPM) {
    setTempo(parsed, { syncInput: false });
  }
});

tempoInput.addEventListener('blur', () => {
  setTempo(tempoInput.value, { syncInput: true });
});

tempoInput.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    setTempo(tempoInput.value, { syncInput: true });
    tempoInput.blur();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    setTempo(state.bpm + (e.shiftKey ? 5 : 1), { syncInput: true });
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    setTempo(state.bpm - (e.shiftKey ? 5 : 1), { syncInput: true });
  }
});

for (const radio of meterRadios) {
  radio.addEventListener('change', () => {
    if (!radio.checked) return;
    state.beatsPerBar = clampInt(radio.value, 1, 8, 4);
    if (nextBeatIndex >= state.beatsPerBar) {
      nextBeatIndex = 0;
    }
    updateMeterUI();
    saveState();
  });
}

// Sound & Background Config Listeners
function previewAccentSound() {
  const ctx = ensureAudioContext();
  synthesizeVoice(state.soundAccent, ctx.currentTime + 0.01, state.pitchAccent, Math.max(0.2, state.volume));
}

function previewBeatSound() {
  const ctx = ensureAudioContext();
  synthesizeVoice(state.soundBeat, ctx.currentTime + 0.01, state.pitchBeat, Math.max(0.2, state.volume * 0.85));
}

soundAccentSelect.addEventListener('change', () => {
  state.soundAccent = soundAccentSelect.value;
  saveState();
  if (!isPlaying) previewAccentSound();
});

pitchAccentInput.addEventListener('input', () => {
  state.pitchAccent = clampFloat(pitchAccentInput.value, 0.6, 1.6, 1.3);
  saveState();
});

pitchAccentInput.addEventListener('change', () => {
  if (!isPlaying) previewAccentSound();
});

previewAccentBtn.addEventListener('click', previewAccentSound);

soundBeatSelect.addEventListener('change', () => {
  state.soundBeat = soundBeatSelect.value;
  saveState();
  if (!isPlaying) previewBeatSound();
});

pitchBeatInput.addEventListener('input', () => {
  state.pitchBeat = clampFloat(pitchBeatInput.value, 0.6, 1.6, 0.9);
  saveState();
});

pitchBeatInput.addEventListener('change', () => {
  if (!isPlaying) previewBeatSound();
});

previewBeatBtn.addEventListener('click', previewBeatSound);

volumeInput.addEventListener('input', () => {
  state.volume = clampFloat(volumeInput.value, 0, 1, 0.85);
  saveState();
});

for (const radio of bgModeRadios) {
  radio.addEventListener('change', () => {
    if (!radio.checked) return;
    state.bgMode = radio.value;
    updateBgModeUI();
    saveState();
  });
}

// Spacebar shortcut when no interactive control or dialog captures focus
document.addEventListener('keydown', (e) => {
  if (e.isComposing || configDialog.open) return;
  if (e.code === 'Space' && document.activeElement === document.body) {
    e.preventDefault();
    toggleMetronome();
  }
});

initUIFromState();
