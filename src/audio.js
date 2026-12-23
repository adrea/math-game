/* =========================================================
   音效合成器 & 程序化 Web Audio BGM 引擎（支持 Node 无 DOM 导入）
========================================================= */
const AUDIO_PREFS_KEY = "algebra_shield_audio_v1";

function loadAudioPrefs() {
  try {
    if (typeof localStorage === "undefined") return { sfx: true, bgm: true };
    const raw = localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return { sfx: true, bgm: true };
    const p = JSON.parse(raw);
    return {
      sfx: typeof p.sfx === "boolean" ? p.sfx : true,
      bgm: typeof p.bgm === "boolean" ? p.bgm : true
    };
  } catch {
    return { sfx: true, bgm: true };
  }
}

function saveAudioPrefs(prefs) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs));
    }
  } catch {}
}

const prefs = loadAudioPrefs();
let sharedCtx = null;

function getSharedAudioContext() {
  if (typeof window === "undefined") return null;
  if (!sharedCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === "suspended") {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

/* ---------- 音效 ---------- */
function playTone(freq, dur = 0.1, type = "sine", vol = 0.08, delay = 0) {
  if (!prefs.sfx) return;
  const ac = getSharedAudioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export const Sound = {
  isEnabled: () => prefs.sfx,
  toggle: () => {
    prefs.sfx = !prefs.sfx;
    saveAudioPrefs(prefs);
    return prefs.sfx;
  },
  select: () => playTone(520, 0.055, "triangle", 0.05),
  draw: () => playTone(440, 0.05, "sine", 0.04),
  shield: () => { playTone(360, 0.09, "triangle", 0.06, 0); playTone(540, 0.12, "sine", 0.06, 0.04); },
  hit: () => { playTone(240, 0.09, "sawtooth", 0.06, 0); playTone(180, 0.11, "triangle", 0.05, 0.03); },
  split: () => { playTone(523.25, 0.09, "triangle", 0.07, 0); playTone(659.25, 0.12, "triangle", 0.07, 0.06); },
  cancel: () => { playTone(659.25, 0.09, "sine", 0.08, 0); playTone(880, 0.14, "sine", 0.08, 0.06); },
  breakShield: () => {
    playTone(392, 0.12, "sawtooth", 0.06, 0);
    playTone(523.25, 0.12, "triangle", 0.08, 0.05);
    playTone(659.25, 0.14, "triangle", 0.08, 0.1);
    playTone(783.99, 0.25, "triangle", 0.09, 0.16);
  },
  backlash: () => { playTone(190, 0.16, "sawtooth", 0.07, 0); playTone(140, 0.22, "sawtooth", 0.06, 0.08); },
  victory: () => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.18, "triangle", 0.08, i * 0.08)); }
};

/* ---------- 程序化 Web Audio BGM（D 小调暗黑奥术风格） ---------- */
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// 三套动态曲风：battle / boss / calm
const BGM_TRACKS = {
  // 96 BPM：Dm -> Bb -> C -> Am 柔和 Pad + 水晶竖琴琶音 + 轻低音脉冲
  battle: {
    bpm: 96,
    filterHz: 1650,
    chords: [
      [50, 57, 62, 65], // Dm
      [46, 53, 58, 62], // Bb
      [48, 55, 60, 64], // C
      [45, 52, 57, 60]  // Am
    ],
    bass: [38, 34, 36, 33],
    arpPattern: [0, 1, 2, 3, 2, 1, 3, 2],
    arpVol: 0.16,
    padVol: 0.13,
    bassVol: 0.18,
    melody: [null, null, 74, null, 72, null, 69, null, null, null, 70, null, 72, null, 69, null],
    melodyVol: 0.14
  },
  // 118 BPM：高张力精英/首领战（八分低音驱动 + 紧迫和声 + 锐利主旋律）
  boss: {
    bpm: 118,
    filterHz: 2100,
    chords: [
      [50, 53, 57, 62], // Dm
      [48, 51, 55, 60], // Cm
      [46, 50, 53, 58], // Bb
      [45, 49, 52, 57]  // A7 感解决
    ],
    bass: [38, 36, 34, 33],
    arpPattern: [0, 2, 1, 3, 2, 3, 1, 2],
    arpVol: 0.2,
    padVol: 0.15,
    bassVol: 0.26,
    melody: [74, null, 77, 76, 74, null, 69, null, 72, null, 75, 74, 70, null, 69, 73],
    melodyVol: 0.17
  },
  // 72 BPM：营火/商店/奇遇/地图空灵和弦 + 稀疏钟琴
  calm: {
    bpm: 72,
    filterHz: 1250,
    chords: [
      [50, 57, 62, 69], // Dm(add9 感)
      [53, 57, 60, 64], // Fmaj7
      [48, 55, 60, 62], // C(add9)
      [46, 53, 58, 62]  // Bbmaj7
    ],
    bass: [38, 41, 36, 34],
    arpPattern: [0, null, 2, null, 1, null, 3, null],
    arpVol: 0.12,
    padVol: 0.16,
    bassVol: 0.11,
    melody: [null, null, 77, null, null, null, 76, null, null, null, 74, null, null, null, 69, null],
    melodyVol: 0.11
  }
};

const TARGET_MASTER_GAIN = 0.15;
const SCHEDULE_INTERVAL_MS = 100;
const LOOKAHEAD_SEC = 0.35;

let bgmMode = "battle";
let bgmMasterGain = null;
let bgmFilter = null;
let bgmTimer = null;
let bgmUnlocked = false;
let bgmRunning = false;
let bgmSuspendedByVisibility = false;
let bgmStep = 0;
let bgmNextTime = 0;

function ensureBgmBus(ac) {
  if (bgmMasterGain && bgmFilter) return;
  bgmFilter = ac.createBiquadFilter();
  bgmFilter.type = "lowpass";
  bgmFilter.frequency.value = BGM_TRACKS[bgmMode].filterHz;
  bgmFilter.Q.value = 0.7;

  bgmMasterGain = ac.createGain();
  bgmMasterGain.gain.value = 0.0001;
  bgmFilter.connect(bgmMasterGain);
  bgmMasterGain.connect(ac.destination);
}

function scheduleNote(ac, freq, startTime, dur, type, vol, attack = 0.02) {
  if (!bgmFilter) return;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(vol, startTime + Math.min(attack, dur * 0.4));
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
  osc.connect(gain);
  gain.connect(bgmFilter);
  osc.start(startTime);
  osc.stop(startTime + dur + 0.03);
}

function scheduleBgmStep(stepIdx, time) {
  const ac = getSharedAudioContext();
  if (!ac || !bgmFilter) return;
  const track = BGM_TRACKS[bgmMode] || BGM_TRACKS.battle;
  const stepDur = 60 / track.bpm / 2; // 八分音符步长
  const barIdx = Math.floor(stepIdx / 8) % track.chords.length;
  const inBar = stepIdx % 8;
  const chord = track.chords[barIdx];

  // 小节首拍：柔和 Pad 和弦
  if (inBar === 0) {
    const padDur = stepDur * 7.8;
    const padType = bgmMode === "boss" ? "triangle" : "sine";
    chord.forEach((m, idx) => {
      scheduleNote(ac, midiToFreq(m), time, padDur, padType, track.padVol / (idx === 0 ? 1 : 1.25), 0.18);
    });
  }

  // 低音脉冲
  const bassMidi = track.bass[barIdx];
  if (bgmMode === "boss") {
    // 驱动感八分低音
    const accent = inBar % 2 === 0 ? 1 : 0.65;
    scheduleNote(ac, midiToFreq(bassMidi + (inBar === 7 ? 7 : 0)), time, stepDur * 0.85, "sawtooth", track.bassVol * accent, 0.015);
  } else if (bgmMode === "battle") {
    if (inBar === 0 || inBar === 4 || inBar === 6) {
      scheduleNote(ac, midiToFreq(bassMidi), time, stepDur * (inBar === 4 ? 1.8 : 2.2), "triangle", track.bassVol, 0.03);
    }
  } else if (inBar === 0) {
    scheduleNote(ac, midiToFreq(bassMidi), time, stepDur * 6.5, "sine", track.bassVol, 0.25);
  }

  // 水晶竖琴琶音 / 稀疏钟琴
  const arpIdx = track.arpPattern[inBar];
  if (arpIdx !== null && arpIdx !== undefined) {
    const arpMidi = chord[arpIdx % chord.length] + 12;
    scheduleNote(ac, midiToFreq(arpMidi), time, stepDur * (bgmMode === "calm" ? 2.8 : 1.35), "triangle", track.arpVol, 0.012);
  }

  // 主旋律点缀（2 小节循环 = 16 步）
  const melMidi = track.melody[stepIdx % track.melody.length];
  if (melMidi !== null && melMidi !== undefined) {
    scheduleNote(
      ac,
      midiToFreq(melMidi),
      time,
      stepDur * (bgmMode === "boss" ? 1.15 : 2.2),
      bgmMode === "boss" ? "square" : "sine",
      track.melodyVol * (bgmMode === "boss" ? 0.55 : 1),
      0.02
    );
  }
}

function tickBgmScheduler() {
  if (!bgmRunning || !prefs.bgm || bgmSuspendedByVisibility) return;
  const ac = getSharedAudioContext();
  if (!ac) return;
  const track = BGM_TRACKS[bgmMode] || BGM_TRACKS.battle;
  const stepDur = 60 / track.bpm / 2;
  if (bgmNextTime < ac.currentTime) {
    bgmNextTime = ac.currentTime + 0.04;
  }
  while (bgmNextTime < ac.currentTime + LOOKAHEAD_SEC) {
    scheduleBgmStep(bgmStep, bgmNextTime);
    bgmStep = (bgmStep + 1) % 32;
    bgmNextTime += stepDur;
  }
}

function startBgmPlayback() {
  if (typeof window === "undefined" || !prefs.bgm || bgmSuspendedByVisibility) return;
  const ac = getSharedAudioContext();
  if (!ac) return;
  ensureBgmBus(ac);
  const now = ac.currentTime;
  const track = BGM_TRACKS[bgmMode] || BGM_TRACKS.battle;
  bgmFilter.frequency.cancelScheduledValues(now);
  bgmFilter.frequency.setTargetAtTime(track.filterHz, now, 0.18);
  bgmMasterGain.gain.cancelScheduledValues(now);
  bgmMasterGain.gain.setTargetAtTime(TARGET_MASTER_GAIN, now, 0.25);

  if (!bgmRunning) {
    bgmRunning = true;
    bgmNextTime = now + 0.05;
    tickBgmScheduler();
    bgmTimer = setInterval(tickBgmScheduler, SCHEDULE_INTERVAL_MS);
  }
}

function stopBgmPlayback(immediate = false) {
  if (bgmTimer !== null) {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }
  bgmRunning = false;
  if (bgmMasterGain && sharedCtx) {
    const now = sharedCtx.currentTime;
    bgmMasterGain.gain.cancelScheduledValues(now);
    if (immediate) {
      bgmMasterGain.gain.setValueAtTime(0.0001, now);
    } else {
      bgmMasterGain.gain.setTargetAtTime(0.0001, now, 0.08);
    }
  }
}

export const BGM = {
  isEnabled: () => prefs.bgm,
  getMode: () => bgmMode,
  setMode: (mode) => {
    const next = BGM_TRACKS[mode] ? mode : "battle";
    if (next === bgmMode) return bgmMode;
    bgmMode = next;
    bgmStep = 0;
    if (bgmFilter && sharedCtx) {
      bgmFilter.frequency.setTargetAtTime(BGM_TRACKS[bgmMode].filterHz, sharedCtx.currentTime, 0.22);
    }
    if (bgmRunning && sharedCtx) {
      bgmNextTime = sharedCtx.currentTime + 0.08;
    }
    return bgmMode;
  },
  unlock: () => {
    bgmUnlocked = true;
    if (prefs.bgm) startBgmPlayback();
  },
  toggle: () => {
    prefs.bgm = !prefs.bgm;
    saveAudioPrefs(prefs);
    if (prefs.bgm) {
      bgmUnlocked = true;
      startBgmPlayback();
    } else {
      stopBgmPlayback(false);
    }
    return prefs.bgm;
  },
  stop: () => stopBgmPlayback(true)
};

// 浏览器环境：首次用户手势自动解锁播放，切后台自动暂停
if (typeof window !== "undefined" && typeof document !== "undefined") {
  const onFirstGesture = () => {
    window.removeEventListener("pointerdown", onFirstGesture);
    window.removeEventListener("keydown", onFirstGesture);
    if (!bgmUnlocked) BGM.unlock();
  };
  window.addEventListener("pointerdown", onFirstGesture, { passive: true });
  window.addEventListener("keydown", onFirstGesture, { passive: true });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      bgmSuspendedByVisibility = true;
      stopBgmPlayback(true);
    } else {
      bgmSuspendedByVisibility = false;
      if (bgmUnlocked && prefs.bgm) startBgmPlayback();
    }
  });
}
