// Interactive SVG controller for 《失落测绘局：镜湖之城》.

import {
  allocNodeId,
  circumcenterOf,
  collectAllIntersections,
  commitAction,
  computeIntersections,
  computeTouchTolerances,
  createGraph,
  dist,
  evaluateGraph,
  findNearestLine,
  findSnapTarget,
  footOfPerpendicular,
  getPlayerStepIds,
  getStepCount,
  isDuplicateObject,
  isPointNear,
  makeLineFromPoints,
  projectPointOnLine,
  redoStep,
  reflectPointAcrossLine,
  resetPlayerObjects,
  undoStep,
  verifyWithPerturbations,
} from './geometry-engine.js';

import {
  LEVEL_BY_ID,
  LEVELS,
  THEOREM_CODEX,
  TOOL_BY_ID,
  TOOLS,
  VIEWBOX,
  computeDrinkingHorseOptimal,
  computeStars,
  evaluateCoordinatePhaseClick,
} from './levels.js';

import {
  isMuted,
  playDrawCircle,
  playDrawLine,
  playGentleMiss,
  playHint,
  playPlacePoint,
  playSnap,
  playStarLit,
  playToolUnlock,
  playUndo,
  playVictory,
  setMuted,
} from './audio.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const STORAGE_KEY = 'lost_surveyor_mirror_lake_v1';

// -------------------- Inline SVG Tool Icons --------------------
const TOOL_ICONS = {
  drag: `<svg viewBox="0 0 24 24"><path d="M5 3l6 17 2.4-6.4L20 11 5 3z"/></svg>`,
  point: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg>`,
  line: `<svg viewBox="0 0 24 24"><line x1="4" y1="20" x2="20" y2="4"/><circle cx="7" cy="17" r="2.2"/><circle cx="17" cy="7" r="2.2"/></svg>`,
  circle: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="1.8"/><path d="M12 12l5.2-5.2"/></svg>`,
  perpBisector: `<svg viewBox="0 0 24 24"><line x1="4" y1="15" x2="20" y2="15" stroke-dasharray="3 2"/><line x1="12" y1="3" x2="12" y2="21"/><path d="M12 11h4v4"/><circle cx="5.5" cy="15" r="2"/><circle cx="18.5" cy="15" r="2"/></svg>`,
  perpLine: `<svg viewBox="0 0 24 24"><line x1="3" y1="18" x2="21" y2="18"/><line x1="12" y1="4" x2="12" y2="18"/><path d="M12 14h4v4"/><circle cx="12" cy="5.5" r="2"/></svg>`,
  reflect: `<svg viewBox="0 0 24 24"><line x1="12" y1="3" x2="12" y2="21" stroke-dasharray="3 2"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="12" r="2.6" fill="currentColor" fill-opacity="0.3"/><path d="M8.8 12h6.4"/></svg>`,
};

// -------------------- Persistent Progress --------------------
function loadProgress() {
  const defaults = {
    cleared: {},
    unlockedTools: [],
    seenGhost: {},
    muted: false,
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      cleared: parsed.cleared && typeof parsed.cleared === 'object' ? parsed.cleared : {},
      unlockedTools: Array.isArray(parsed.unlockedTools) ? parsed.unlockedTools : [],
      seenGhost: parsed.seenGhost && typeof parsed.seenGhost === 'object' ? parsed.seenGhost : {},
      muted: Boolean(parsed.muted),
    };
  } catch {
    return defaults;
  }
}

function saveProgress() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

// -------------------- App State --------------------
const state = {
  progress: loadProgress(),
  levelIdx: 0,
  level: LEVELS[0],
  graph: createGraph([]),
  evalMap: Object.create(null),
  activeTool: 'circle',
  pending: null, // in-progress 2-click tool anchor
  dragInfo: null, // { nodeId, startX, startY }
  downInfo: null, // { worldX, worldY, startedPending }
  hoverWorld: null,
  hoverSnap: null,
  touchAim: null, // { pointerId, mode, worldX, worldY, cancelled, snap, lineHit, role }
  lastPointerType: 'mouse',
  lastSnapKey: '',
  hintTier: 0, // 0 closed, 1..3 shown
  ghostVisible: false,
  solvedInAttempt: false,
  celebrationActive: false,
  victoryTimer: null,
  lastUnlockedTools: [],
  testEffect: null, // transient world feedback on 试测验证
  testEffectTimer: null,
  toastTimer: null,
  replayTimer: null,
  replayStepLimit: null, // null = full view, number = visible step cap
  replayActiveId: null,
  scoutActive: false,
  scoutT: 0.22,
  coord: {
    phaseIdx: 0,
    found: new Set(),
    wrongClicks: 0,
    missMark: null,
    phaseTimer: null,
  },
};

setMuted(state.progress.muted);

// -------------------- DOM References --------------------
const $ = (id) => document.getElementById(id);
const els = {
  levelStrip: $('levelStrip'),
  btnOpenCodex: $('btnOpenCodex'),
  btnToggleSound: $('btnToggleSound'),
  missionCodeBadge: $('missionCodeBadge'),
  missionGoal: $('missionGoal'),
  missionStory: $('missionStory'),
  stepCountVal: $('stepCountVal'),
  stepTargetVal: $('stepTargetVal'),
  btnGhostGuide: $('btnGhostGuide'),
  btnToggleScout: $('btnToggleScout'),
  btnHint: $('btnHint'),
  btnTestBuild: $('btnTestBuild'),
  draftingFrame: $('draftingFrame'),
  svg: $('draftSvg'),
  layerBackdrop: $('layerBackdrop'),
  layerFog: $('layerFog'),
  layerGhost: $('layerGhost'),
  layerConstructed: $('layerConstructed'),
  layerCelebration: $('layerCelebration'),
  layerVirtual: $('layerVirtual'),
  layerPoints: $('layerPoints'),
  layerPreview: $('layerPreview'),
  layerLabels: $('layerLabels'),
  layerFeedback: $('layerFeedback'),
  layerLoupe: $('layerLoupe'),
  loupeClipCircle: $('loupeClipCircle'),
  phaseChip: $('phaseChip'),
  toastBanner: $('toastBanner'),
  replayBanner: $('replayBanner'),
  hintCard: $('hintCard'),
  hintTitle: $('hintTitle'),
  hintBody: $('hintBody'),
  btnCloseHint: $('btnCloseHint'),
  btnHintEnableGhost: $('btnHintEnableGhost'),
  scoutHud: $('scoutHud'),
  scoutLenText: $('scoutLenText'),
  scoutBarCur: $('scoutBarCur'),
  scoutSlider: $('scoutSlider'),
  scoutBestText: $('scoutBestText'),
  scoutDiffText: $('scoutDiffText'),
  promptPill: $('promptPill'),
  promptText: $('promptText'),
  toolBar: $('toolBar'),
  btnUndo: $('btnUndo'),
  btnRedo: $('btnRedo'),
  btnReset: $('btnReset'),
  btnReplay: $('btnReplay'),
  btnNextLevelQuick: $('btnNextLevelQuick'),
  victoryModal: $('victoryModal'),
  victoryKicker: $('victoryKicker'),
  victoryTitle: $('victoryTitle'),
  victoryStars: $('victoryStars'),
  victoryMeta: $('victoryMeta'),
  victoryProof: $('victoryProof'),
  unlockCallout: $('unlockCallout'),
  unlockCalloutText: $('unlockCalloutText'),
  victoryExploreTip: $('victoryExploreTip'),
  btnCloseVictory: $('btnCloseVictory'),
  btnVictoryReplay: $('btnVictoryReplay'),
  btnVictoryExplore: $('btnVictoryExplore'),
  btnVictoryNext: $('btnVictoryNext'),
  codexModal: $('codexModal'),
  codexGrid: $('codexGrid'),
  btnCloseCodex: $('btnCloseCodex'),
};

// -------------------- SVG Helpers --------------------
function svgEl(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(node);
  return node;
}

function clearLayer(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

function clientToWorld(clientX, clientY) {
  const pt = els.svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const ctm = els.svg.getScreenCTM();
  if (!ctm) return { x: 0, y: 0 };
  const mapped = pt.matrixTransform(ctm.inverse());
  return { x: mapped.x, y: mapped.y };
}

function clipInfiniteLine(line, pad = 2) {
  if (!line) return null;
  const minX = -pad;
  const maxX = VIEWBOX.width + pad;
  const minY = -pad;
  const maxY = VIEWBOX.height + pad;
  const pts = [];
  if (Math.abs(line.dx) > 1e-6) {
    for (const bx of [minX, maxX]) {
      const t = (bx - line.x1) / line.dx;
      const y = line.y1 + t * line.dy;
      if (y >= minY - 1 && y <= maxY + 1) pts.push({ x: bx, y, t });
    }
  }
  if (Math.abs(line.dy) > 1e-6) {
    for (const by of [minY, maxY]) {
      const t = (by - line.y1) / line.dy;
      const x = line.x1 + t * line.dx;
      if (x >= minX - 1 && x <= maxX + 1) pts.push({ x, y: by, t });
    }
  }
  if (pts.length < 2) return null;
  pts.sort((a, b) => a.t - b.t);
  return { x1: pts[0].x, y1: pts[0].y, x2: pts[pts.length - 1].x, y2: pts[pts.length - 1].y };
}

function halfPlanePolygon(line, sampleSidePt) {
  // Returns a large clipped polygon covering the half-plane on the SAME side as sampleSidePt
  const proj = projectPointOnLine(sampleSidePt, line);
  const nx = -line.dy * (proj.signedDist >= 0 ? 1 : -1);
  const ny = line.dx * (proj.signedDist >= 0 ? 1 : -1);
  const big = 1400;
  const p1 = { x: line.x1 - line.dx * big, y: line.y1 - line.dy * big };
  const p2 = { x: line.x1 + line.dx * big, y: line.y1 + line.dy * big };
  const p3 = { x: p2.x + nx * big, y: p2.y + ny * big };
  const p4 = { x: p1.x + nx * big, y: p1.y + ny * big };
  return `${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y} ${p4.x},${p4.y}`;
}

function drawRightAngleMark(parent, vertex, u, v, size = 11, color = '#1d7c63') {
  const ul = Math.hypot(u.x, u.y);
  const vl = Math.hypot(v.x, v.y);
  if (ul < 1e-4 || vl < 1e-4) return;
  const ux = (u.x / ul) * size;
  const uy = (u.y / ul) * size;
  const vx = (v.x / vl) * size;
  const vy = (v.y / vl) * size;
  const p1 = `${vertex.x + ux},${vertex.y + uy}`;
  const p2 = `${vertex.x + ux + vx},${vertex.y + uy + vy}`;
  const p3 = `${vertex.x + vx},${vertex.y + vy}`;
  svgEl('polyline', {
    points: `${p1} ${p2} ${p3}`,
    fill: 'none',
    stroke: color,
    'stroke-width': 1.8,
    'stroke-linejoin': 'round',
  }, parent);
}

function drawTickMarks(parent, a, b, count = 1, color = '#c58628', len = 6) {
  const mx = (a.x + b.x) * 0.5;
  const my = (a.y + b.y) * 0.5;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (d < 8) return;
  const tx = dx / d;
  const ty = dy / d;
  const nx = -ty;
  const ny = tx;
  const spacing = 4.5;
  for (let i = 0; i < count; i += 1) {
    const offset = (i - (count - 1) * 0.5) * spacing;
    const cx = mx + tx * offset;
    const cy = my + ty * offset;
    svgEl('line', {
      x1: cx - nx * len,
      y1: cy - ny * len,
      x2: cx + nx * len,
      y2: cy + ny * len,
      stroke: color,
      'stroke-width': 2,
      'stroke-linecap': 'round',
    }, parent);
  }
}

function drawAngleArc(parent, vertex, pStart, pEnd, radius = 26, color = '#c58628') {
  let a1 = Math.atan2(pStart.y - vertex.y, pStart.x - vertex.x);
  let a2 = Math.atan2(pEnd.y - vertex.y, pEnd.x - vertex.x);
  let diff = a2 - a1;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const sweep = diff >= 0 ? 1 : 0;
  const sx = vertex.x + radius * Math.cos(a1);
  const sy = vertex.y + radius * Math.sin(a1);
  const ex = vertex.x + radius * Math.cos(a2);
  const ey = vertex.y + radius * Math.sin(a2);
  svgEl('path', {
    d: `M ${sx} ${sy} A ${radius} ${radius} 0 0 ${sweep} ${ex} ${ey}`,
    fill: 'none',
    stroke: color,
    'stroke-width': 1.8,
  }, parent);
  return { midAngle: a1 + diff * 0.5 };
}

function drawHaloText(parent, x, y, text, opts = {}) {
  const dark = Boolean(opts.dark);
  const el = svgEl('text', {
    x,
    y,
    'text-anchor': opts.anchor || 'middle',
    'dominant-baseline': opts.baseline || 'central',
    fill: opts.fill || (dark ? '#f6efe0' : '#1a334d'),
    stroke: opts.stroke || (dark ? '#111c29' : '#fbf6eb'),
    'stroke-width': opts.strokeWidth ?? 4,
    'paint-order': 'stroke',
    'font-size': opts.size ?? 14,
    'font-weight': opts.weight ?? 700,
    style: 'pointer-events: none; user-select: none;',
  }, parent);
  el.textContent = text;
  return el;
}

// -------------------- UI Notifications --------------------
function showToast(msg, kind = 'info', ms = 3200) {
  if (state.toastTimer) clearTimeout(state.toastTimer);
  els.toastBanner.textContent = msg;
  els.toastBanner.className = `toast-banner show${kind === 'warn' ? ' warn' : kind === 'success' ? ' success' : ''}`;
  state.toastTimer = setTimeout(() => {
    els.toastBanner.classList.remove('show');
  }, ms);
}

function clearTimers() {
  if (state.victoryTimer) {
    clearTimeout(state.victoryTimer);
    state.victoryTimer = null;
  }
  if (state.testEffectTimer) {
    clearTimeout(state.testEffectTimer);
    state.testEffectTimer = null;
  }
  if (state.coord.phaseTimer) {
    clearTimeout(state.coord.phaseTimer);
    state.coord.phaseTimer = null;
  }
  state.touchAim = null;
  renderLoupe();
  stopReplay(false);
}

// -------------------- Tool Availability --------------------
function isToolUnlockedForCurrentLevel(toolId) {
  const level = state.level;
  if (level.availableTools.includes(toolId)) return true;
  if (state.progress.unlockedTools.includes(toolId)) {
    // Keep coordinate level focused cleanly on point tool
    return !level.coordinateMode;
  }
  return false;
}

function chooseDefaultTool(level) {
  if (level.coordinateMode) return 'point';
  if (level.id === '3-1') return 'circle';
  if (level.id === '3-2') return 'perpBisector';
  if (level.id === '3-3') return 'circle';
  if (level.id === '3-5') return 'circle';
  if (level.id === '3-6') return 'reflect';
  return level.availableTools.includes('circle') ? 'circle' : 'line';
}

// -------------------- Level Loading --------------------
function loadLevel(indexOrId) {
  clearTimers();
  closeVictoryModal();
  const idx =
    typeof indexOrId === 'number'
      ? Math.max(0, Math.min(LEVELS.length - 1, indexOrId))
      : Math.max(0, LEVELS.findIndex((l) => l.id === indexOrId));
  state.levelIdx = idx;
  state.level = LEVELS[idx];
  state.graph = createGraph(state.level.initialNodes);
  state.evalMap = evaluateGraph(state.graph);
  state.activeTool = chooseDefaultTool(state.level);
  state.pending = null;
  state.dragInfo = null;
  state.downInfo = null;
  state.hoverSnap = null;
  state.touchAim = null;
  state.hintTier = 0;
  state.solvedInAttempt = false;
  state.celebrationActive = false;
  state.lastUnlockedTools = [];
  state.testEffect = null;
  state.scoutActive = false;
  state.scoutT = 0.22;
  state.coord = {
    phaseIdx: 0,
    found: new Set(),
    wrongClicks: 0,
    missMark: null,
    phaseTimer: null,
  };

  if (state.level.autoGhostOnFirstVisit && !state.progress.seenGhost[state.level.id]) {
    state.ghostVisible = true;
    state.progress.seenGhost[state.level.id] = true;
    saveProgress();
  } else {
    state.ghostVisible = false;
  }

  els.hintCard.classList.remove('show');
  els.draftingFrame.classList.toggle('star-theme', Boolean(state.level.coordinateMode));
  els.draftingFrame.classList.remove('solved-glow');
  els.scoutSlider.value = String(Math.round(state.scoutT * 100));

  updateHeaderUI();
  renderAll();
  updatePrompt();
}

// -------------------- Header / Dock Rendering --------------------
function updateHeaderUI() {
  // Level strip
  els.levelStrip.innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `levelBtn_${lv.id}`;
    const cleared = state.progress.cleared[lv.id];
    btn.className = `level-pill${i === state.levelIdx ? ' active' : ''}${cleared ? ' cleared' : ''}`;
    const starHtml = cleared
      ? `<span class="pill-stars">${'★'.repeat(cleared.stars)}${'☆'.repeat(3 - cleared.stars)}</span>`
      : '';
    btn.innerHTML = `<span>${lv.code} ${lv.title}</span>${starHtml}`;
    btn.addEventListener('click', () => loadLevel(i));
    els.levelStrip.appendChild(btn);
  });

  // Sound button
  els.btnToggleSound.textContent = isMuted() ? '音效：关' : '音效：开';
  els.btnToggleSound.classList.toggle('muted', isMuted());

  // Mission ribbon
  els.missionCodeBadge.textContent = state.level.code;
  els.missionGoal.textContent = state.level.goalTag;
  els.missionStory.textContent = state.level.commission;

  // Step counter
  if (state.level.coordinateMode) {
    const total = state.level.phases.reduce((acc, p) => acc + p.targets.length, 0);
    els.stepCountVal.textContent = `${state.coord.found.size}/${total}`;
    els.stepTargetVal.textContent = state.coord.wrongClicks === 0 ? '3★ 无失误' : `失误 ${state.coord.wrongClicks} 次`;
  } else {
    const steps = getStepCount(state.graph);
    els.stepCountVal.textContent = String(steps);
    const [s3] = state.level.starSteps || [3, 5];
    els.stepTargetVal.textContent = `3★ ≤ ${s3}步`;
  }

  // Contextual ribbon buttons
  const hasGhost = Boolean(state.level.ghostSteps && state.level.ghostSteps.length > 0);
  els.btnGhostGuide.classList.toggle('hidden', !hasGhost);
  els.btnGhostGuide.classList.toggle('active', state.ghostVisible);
  els.btnGhostGuide.textContent = state.ghostVisible ? '隐藏笔迹' : '影子笔迹';

  const hasScout = Boolean(state.level.hasScoutSlider);
  els.btnToggleScout.classList.toggle('hidden', !hasScout);
  els.btnToggleScout.classList.toggle('active', state.scoutActive);
  els.scoutHud.classList.toggle('show', hasScout && state.scoutActive);

  els.btnHint.textContent = state.hintTier > 0 ? `灵感提示 ${state.hintTier}/3` : '灵感提示';
  els.btnHint.classList.toggle('active', state.hintTier > 0);

  els.btnTestBuild.classList.toggle('hidden', Boolean(state.level.coordinateMode));

  // Toolbar
  els.toolBar.innerHTML = '';
  const visibleTools = state.level.coordinateMode
    ? [TOOL_BY_ID.point]
    : TOOLS;
  for (const tool of visibleTools) {
    const unlocked = isToolUnlockedForCurrentLevel(tool.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `toolBtn_${tool.id}`;
    btn.className = `tool-btn${state.activeTool === tool.id ? ' active' : ''}${unlocked ? '' : ' locked'}${state.lastUnlockedTools.includes(tool.id) ? ' newly-unlocked' : ''}`;
    btn.title = unlocked
      ? `${tool.name} (${tool.shortcut})：${tool.desc}`
      : `${tool.name}：通关 ${tool.unlockAfter} 后解锁`;
    btn.innerHTML = `
      <span class="hotkey">${tool.shortcut}</span>
      ${unlocked ? '' : '<span class="lock-mark">锁</span>'}
      ${TOOL_ICONS[tool.id]}
      <span>${tool.name}</span>
    `;
    btn.addEventListener('click', () => {
      if (!unlocked) {
        showToast(`完成关卡 ${tool.unlockAfter} 即可解锁【${tool.name}】！`, 'info', 2600);
        return;
      }
      selectTool(tool.id);
    });
    els.toolBar.appendChild(btn);
  }

  // Cursor class
  els.svg.className.baseVal = `tool-${state.activeTool}${state.dragInfo ? ' dragging' : ''}`;

  // Utility buttons
  const canUndo = !state.level.coordinateMode && state.graph.undoStack.length > 0;
  const canRedo = !state.level.coordinateMode && state.graph.redoStack.length > 0;
  const hasPlayerObjs = !state.level.coordinateMode && state.graph.nodes.some((n) => !n.given);
  els.btnUndo.disabled = !canUndo;
  els.btnRedo.disabled = !canRedo;
  els.btnReset.disabled = state.level.coordinateMode
    ? state.coord.found.size === 0 && state.coord.phaseIdx === 0
    : !hasPlayerObjs;
  els.btnReplay.disabled = state.level.coordinateMode || getStepCount(state.graph) === 0;
  els.btnNextLevelQuick.style.display =
    state.solvedInAttempt && state.levelIdx < LEVELS.length - 1 ? 'inline-flex' : 'none';

  // Phase chip for coordinate level
  if (state.level.coordinateMode) {
    const ph = state.level.phases[state.coord.phaseIdx];
    els.phaseChip.textContent = ph ? ph.prompt : '星图已全部点亮！';
    els.phaseChip.classList.add('show');
  } else {
    els.phaseChip.classList.remove('show');
  }
}

function selectTool(toolId) {
  if (!isToolUnlockedForCurrentLevel(toolId)) return;
  state.activeTool = toolId;
  state.pending = null;
  state.hoverSnap = null;
  updateHeaderUI();
  updatePrompt();
  renderPreview();
}

function updatePrompt() {
  if (state.replayActiveId !== null) {
    els.promptText.textContent = '正在回放你的作图思路…';
    return;
  }
  if (state.solvedInAttempt) {
    els.promptText.textContent = state.level.coordinateMode
      ? '星图全部点亮！可切换其他关卡继续复习'
      : '委托已完成！切换【拖拽检验】拖动地标验证几何规律不变';
    return;
  }
  if (state.level.coordinateMode) {
    const ph = state.level.phases[state.coord.phaseIdx];
    els.promptText.textContent = ph
      ? `${ph.prompt}（移动鼠标查看格点坐标，点击点亮）`
      : '星图已修复完成！';
    return;
  }

  // Prompt if unmarked target intersection already exists
  if (state.level.findUnmarkedTargetIntersection) {
    const unmarked = state.level.findUnmarkedTargetIntersection(state.graph, state.evalMap);
    if (unmarked) {
      els.promptText.textContent = '目标交点已现！选择【标桩】点击发光金圈即可落成地标';
      return;
    }
  }

  if (state.pending) {
    switch (state.activeTool) {
      case 'line':
        els.promptText.textContent = '第 2 步：点击第二个点确定直线（右键或 Esc 取消）';
        return;
      case 'circle':
        els.promptText.textContent = '第 2 步：拖动或点击一点确定半径（靠近上次半径可自动吸附等长）';
        return;
      case 'perpBisector':
        els.promptText.textContent = '第 2 步：点击另一个端点，一键作出中垂线';
        return;
      case 'perpLine':
        els.promptText.textContent =
          state.pending.role === 'line'
            ? '第 2 步：点击垂线经过的点'
            : '第 2 步：点击要垂直的基准直线';
        return;
      case 'reflect':
        els.promptText.textContent =
          state.pending.role === 'line'
            ? '第 2 步：点击要翻折对称的点'
            : '第 2 步：点击作为对称轴的直线';
        return;
      default:
        break;
    }
  }

  const msgs = {
    drag: '拖动带有铜环的村庄、浮标或石座，观察图形如何联动',
    point: '在交点、直线或空白处点击打下测绘桩',
    line: '直尺：点击第 1 个点（可按住拖向第 2 个点）',
    circle: '圆规：点击圆心（可按住拖到半径点）',
    perpBisector: '中垂规：点击线段第 1 个端点',
    perpLine: '垂线锤：点击基准直线或经过的点（顺序任意）',
    reflect: '镜像笔：点击对称轴直线或要对称的点（顺序任意）',
  };
  els.promptText.textContent = msgs[state.activeTool] || '';
}

// -------------------- Graph Materialization Helpers --------------------
function makeAnchorPointNode(graph, snap) {
  if (snap.snapKind === 'point') {
    return { pointId: snap.pointId, helperNodes: [] };
  }
  const id = allocNodeId(graph, 'p');
  if (snap.snapKind === 'intersect') {
    return {
      pointId: id,
      helperNodes: [{
        id,
        kind: 'point',
        helperOnly: true,
        def: { type: 'intersect', obj1Id: snap.obj1Id, obj2Id: snap.obj2Id, index: snap.index },
      }],
    };
  }
  if (snap.snapKind === 'onObject') {
    return {
      pointId: id,
      helperNodes: [{
        id,
        kind: 'point',
        helperOnly: true,
        def: { type: 'onObject', parentId: snap.parentId, param: snap.param },
      }],
    };
  }
  return {
    pointId: id,
    helperNodes: [{
      id,
      kind: 'point',
      helperOnly: true,
      def: { type: 'free', x: snap.x, y: snap.y },
    }],
  };
}

function snapEqual(a, b) {
  if (!a || !b) return false;
  if (a.snapKind === 'point' && b.snapKind === 'point') return a.pointId === b.pointId;
  return dist(a, b) < 3;
}

function placeExplicitPoint(snap) {
  if (snap.snapKind === 'point') {
    showToast('此处已有地标桩点，无需重复标记。', 'info', 1800);
    return;
  }
  const id = allocNodeId(state.graph, 'pt');
  let def;
  if (snap.snapKind === 'intersect') {
    def = { type: 'intersect', obj1Id: snap.obj1Id, obj2Id: snap.obj2Id, index: snap.index };
  } else if (snap.snapKind === 'onObject') {
    def = { type: 'onObject', parentId: snap.parentId, param: snap.param };
  } else {
    def = { type: 'free', x: snap.x, y: snap.y };
  }
  commitAction(state.graph, [{ id, kind: 'point', def }]);
  playPlacePoint();
  afterGraphMutated();
}

function completeTwoPointTool(tool, snap1, snap2) {
  if (snapEqual(snap1, snap2)) {
    showToast('两个点太近啦，请选择两个不同的位置。', 'warn', 2000);
    return;
  }

  const a1 = makeAnchorPointNode(state.graph, snap1);
  let lastRadiusRef;
  let primaryNode;
  const helperNodes = [...a1.helperNodes];

  if (tool === 'circle' && snap2.snapKind === 'sameRadius') {
    const cid = allocNodeId(state.graph, 'c');
    primaryNode = {
      id: cid,
      kind: 'circle',
      def: {
        type: 'compassTransfer',
        centerId: a1.pointId,
        refCenterId: snap2.refCenterId,
        refRadiusPointId: snap2.refRadiusPointId,
      },
    };
    lastRadiusRef = {
      refCenterId: snap2.refCenterId,
      refRadiusPointId: snap2.refRadiusPointId,
    };
  } else {
    // Avoid duplicating identical point id when snap2 is virtual intersect matching anchor
    const a2 = makeAnchorPointNode(state.graph, snap2);
    helperNodes.push(...a2.helperNodes);

    if (tool === 'line') {
      const candidate = makeLineFromPoints(snap1, snap2);
      if (isDuplicateObject(state.graph, state.evalMap, candidate, 2.5)) {
        showToast('这条直线已经存在啦。', 'info', 1800);
        return;
      }
      primaryNode = {
        id: allocNodeId(state.graph, 'l'),
        kind: 'line',
        def: { type: 'line', p1Id: a1.pointId, p2Id: a2.pointId },
      };
    } else if (tool === 'circle') {
      const r = dist(snap1, snap2);
      const candidate = { kind: 'circle', x: snap1.x, y: snap1.y, r };
      if (isDuplicateObject(state.graph, state.evalMap, candidate, 2.5)) {
        showToast('这个圆已经画好啦。', 'info', 1800);
        return;
      }
      primaryNode = {
        id: allocNodeId(state.graph, 'c'),
        kind: 'circle',
        def: { type: 'circle', centerId: a1.pointId, radiusPointId: a2.pointId },
      };
      lastRadiusRef = {
        refCenterId: a1.pointId,
        refRadiusPointId: a2.pointId,
      };
    } else if (tool === 'perpBisector') {
      primaryNode = {
        id: allocNodeId(state.graph, 'pb'),
        kind: 'line',
        def: { type: 'perpBisector', p1Id: a1.pointId, p2Id: a2.pointId },
      };
    }
  }

  // Test duplicate line for perpBisector
  const previewGraph = {
    nodes: [...state.graph.nodes, ...helperNodes, primaryNode],
  };
  const previewEval = evaluateGraph(previewGraph);
  const pVal = previewEval[primaryNode.id];
  if (!pVal) return;
  if (tool === 'perpBisector' && isDuplicateObject(state.graph, state.evalMap, pVal, 2.5)) {
    showToast('这条垂直平分线已经画过啦。', 'info', 1800);
    return;
  }

  commitAction(state.graph, [...helperNodes, primaryNode], { lastRadiusRef });
  if (tool === 'circle') playDrawCircle();
  else playDrawLine();
  afterGraphMutated();
}

function completeLinePointTool(tool, lineId, pointSnap) {
  const anchor = makeAnchorPointNode(state.graph, pointSnap);
  let primaryNode;
  if (tool === 'perpLine') {
    primaryNode = {
      id: allocNodeId(state.graph, 'pl'),
      kind: 'line',
      def: { type: 'perpLine', pointId: anchor.pointId, lineId },
    };
  } else {
    primaryNode = {
      id: allocNodeId(state.graph, 'rf'),
      kind: 'point',
      def: { type: 'reflectPoint', pointId: anchor.pointId, lineId },
    };
  }

  const previewEval = evaluateGraph({ nodes: [...state.graph.nodes, ...anchor.helperNodes, primaryNode] });
  const pVal = previewEval[primaryNode.id];
  if (!pVal) return;
  if (tool === 'reflect' && isPointNear(pVal, pointSnap, 1.5)) {
    showToast('点就在对称轴上，它的对称点就是它自己！', 'info', 2200);
    return;
  }
  if (isDuplicateObject(state.graph, state.evalMap, pVal, 2.5)) {
    showToast(tool === 'reflect' ? '这个对称点已经标出来啦。' : '这条垂线已经画好啦。', 'info', 1800);
    return;
  }

  commitAction(state.graph, [...anchor.helperNodes, primaryNode]);
  if (tool === 'reflect') playPlacePoint();
  else playDrawLine();
  afterGraphMutated();
}

// -------------------- Verification & Victory --------------------
function afterGraphMutated() {
  state.pending = null;
  state.testEffect = null;
  state.evalMap = evaluateGraph(state.graph);

  const check = verifyWithPerturbations(state.graph, state.level);
  if (check.solved && !state.solvedInAttempt) {
    handleLevelSolved();
  } else if (check.eyeballed && !state.solvedInAttempt) {
    playGentleMiss();
    showToast(check.feedback || '目测落点会随地形偏移，请用尺规交点把它锁定！', 'warn', 4200);
    triggerWobbleFeedback();
  } else if (check.feedback && !state.solvedInAttempt) {
    showToast(check.feedback, 'info', 3000);
  }

  updateHeaderUI();
  renderAll();
  updatePrompt();
}

function triggerWobbleFeedback() {
  const firstGiven = state.level.initialNodes.find((n) => n.draggable);
  if (!firstGiven) return;
  state.testEffect = { kind: 'wobble', nodeId: firstGiven.id };
  if (state.testEffectTimer) clearTimeout(state.testEffectTimer);
  state.testEffectTimer = setTimeout(() => {
    state.testEffect = null;
    renderFeedback();
  }, 900);
}

function handleLevelSolved() {
  state.solvedInAttempt = true;
  state.celebrationActive = true;
  state.ghostVisible = false;
  els.draftingFrame.classList.add('solved-glow');

  const steps = state.level.coordinateMode ? 0 : getStepCount(state.graph);
  const stars = computeStars(state.level, steps, state.coord.wrongClicks);
  const prev = state.progress.cleared[state.level.id];
  state.progress.cleared[state.level.id] = {
    stars: prev ? Math.max(prev.stars, stars) : stars,
    bestSteps:
      prev && prev.bestSteps !== undefined
        ? Math.min(prev.bestSteps, steps)
        : steps,
  };

  const newlyUnlocked = [];
  for (const toolId of state.level.unlocks || []) {
    if (!state.progress.unlockedTools.includes(toolId)) {
      state.progress.unlockedTools.push(toolId);
      if (TOOL_BY_ID[toolId]) newlyUnlocked.push(toolId);
    }
  }
  state.lastUnlockedTools = newlyUnlocked;
  saveProgress();

  if (newlyUnlocked.length > 0) {
    playToolUnlock();
  } else {
    playVictory();
  }

  updateHeaderUI();
  renderAll();
  updatePrompt();

  // Pause briefly so player admires the fog dissipation & world animation
  state.victoryTimer = setTimeout(() => {
    openVictoryModal(stars, steps, newlyUnlocked);
  }, 1050);
}

function openVictoryModal(stars, steps, newlyUnlocked) {
  els.victoryKicker.textContent =
    state.levelIdx === LEVELS.length - 1 ? '第三区 · 镜湖之城全部修复！' : `关卡 ${state.level.code} 修复完成`;
  els.victoryTitle.textContent = state.level.title;
  els.victoryStars.innerHTML = `${'★'.repeat(stars)}<span class="dim">${'★'.repeat(3 - stars)}</span>`;
  els.victoryMeta.textContent = state.level.coordinateMode
    ? state.coord.wrongClicks === 0
      ? '一次全中，零失误！'
      : `失误 ${state.coord.wrongClicks} 次完成`
    : `共 ${steps} 步（3★ 目标 ≤ ${state.level.starSteps[0]} 步）`;
  els.victoryProof.textContent = state.level.proofSummary;
  els.victoryExploreTip.textContent = state.level.exploreTip || '';

  if (newlyUnlocked.length > 0) {
    const names = newlyUnlocked.map((id) => `【${TOOL_BY_ID[id].name}】`).join('、');
    els.unlockCalloutText.textContent = `定理已压缩为新工具：解锁 ${names}！`;
    els.unlockCallout.classList.add('show');
  } else if (state.level.unlocks && state.level.unlocks.includes('coordCompass')) {
    els.unlockCalloutText.textContent = '已收录【轴对称与坐标规律】到定理图鉴！';
    els.unlockCallout.classList.add('show');
  } else {
    els.unlockCallout.classList.remove('show');
  }

  els.btnVictoryReplay.style.display = state.level.coordinateMode ? 'none' : 'inline-flex';
  els.btnVictoryNext.textContent =
    state.levelIdx < LEVELS.length - 1 ? '下一关 →' : '查看定理图鉴';

  els.victoryModal.classList.add('open');
}

function closeVictoryModal() {
  els.victoryModal.classList.remove('open');
}

// -------------------- World Test Failure Feedback --------------------
function runWorldTest() {
  if (state.level.coordinateMode) return;
  const check = verifyWithPerturbations(state.graph, state.level);
  if (check.solved) {
    if (!state.solvedInAttempt) {
      handleLevelSolved();
    } else {
      showToast('检验通过！试试拖动地标看看几何关系是否一直稳固。', 'success', 2600);
    }
    return;
  }
  if (check.eyeballed) {
    playGentleMiss();
    showToast(check.feedback, 'warn', 4200);
    triggerWobbleFeedback();
    return;
  }
  if (state.level.testCandidate) {
    const res = state.level.testCandidate(state.graph, state.evalMap);
    playGentleMiss();
    showToast(res.message, 'warn', 4000);
    if (res.sample) {
      state.testEffect = { kind: 'candidateFail', levelId: state.level.id, ...res };
      if (state.testEffectTimer) clearTimeout(state.testEffectTimer);
      state.testEffectTimer = setTimeout(() => {
        state.testEffect = null;
        renderFeedback();
      }, 3600);
      renderFeedback();
    }
  }
}

// -------------------- Coordinate Level Click Handling --------------------
function handleCoordinateClick(snap) {
  if (state.solvedInAttempt) return;
  if (!snap || snap.snapKind !== 'grid') return;
  const phase = state.level.phases[state.coord.phaseIdx];
  if (!phase) return;

  const res = evaluateCoordinatePhaseClick(phase, snap.gx, snap.gy, state.coord.found);
  if (res.hit) {
    if (res.already) {
      showToast('这颗星辰已经点亮啦。', 'info', 1400);
      return;
    }
    state.coord.found.add(res.key);
    playStarLit(state.coord.found.size - 1);
    state.coord.missMark = null;
    updateHeaderUI();
    renderAll();

    const phaseDone = phase.targets.every((_, i) => state.coord.found.has(`${phase.id}:${i}`));
    if (phaseDone) {
      if (state.coord.phaseIdx < state.level.phases.length - 1) {
        showToast('第一阶段星象归位！接下来关于 x 轴对称点亮南天星辰。', 'success', 2400);
        state.coord.phaseTimer = setTimeout(() => {
          state.coord.phaseIdx += 1;
          updateHeaderUI();
          renderAll();
          updatePrompt();
        }, 700);
      } else {
        handleLevelSolved();
      }
    }
  } else {
    state.coord.wrongClicks += 1;
    playGentleMiss();
    const axisTip =
      phase.axis === 'y'
        ? '提示：关于 y 轴对称，横坐标变号、纵坐标不变！'
        : '提示：关于 x 轴对称，纵坐标变号、横坐标不变！';
    showToast(`(${snap.gx}, ${snap.gy}) 不是对称星位。${axisTip}`, 'warn', 2800);
    state.coord.missMark = { gx: snap.gx, gy: snap.gy };
    updateHeaderUI();
    renderFeedback();
    if (state.testEffectTimer) clearTimeout(state.testEffectTimer);
    state.testEffectTimer = setTimeout(() => {
      state.coord.missMark = null;
      renderFeedback();
    }, 1100);
  }
}

// -------------------- Proof Replay --------------------
function stopReplay(rerender = true) {
  if (state.replayTimer) {
    clearTimeout(state.replayTimer);
    state.replayTimer = null;
  }
  state.replayStepLimit = null;
  state.replayActiveId = null;
  els.replayBanner.classList.remove('show');
  if (rerender) {
    renderAll();
    updatePrompt();
  }
}

function playProofReplay() {
  if (state.level.coordinateMode) return;
  const stepIds = getPlayerStepIds(state.graph);
  if (stepIds.length === 0) {
    showToast('当前还没有可回放的作图步骤。', 'info', 1800);
    return;
  }
  closeVictoryModal();
  stopReplay(false);

  let cursor = 0;
  const tick = () => {
    if (cursor >= stepIds.length) {
      els.replayBanner.textContent = '回放完毕 · 可继续拖动地标探索规律';
      state.replayTimer = setTimeout(() => stopReplay(true), 1200);
      state.replayStepLimit = null;
      state.replayActiveId = null;
      renderAll();
      return;
    }
    const sid = stepIds[cursor];
    state.replayStepLimit = sid;
    state.replayActiveId = sid;
    const primaryNode = state.graph.nodes.find(
      (n) => !n.given && !n.helperOnly && n.stepId === sid
    );
    const note =
      primaryNode && state.level.describeStep
        ? state.level.describeStep(primaryNode)
        : '执行尺规作图步骤。';
    els.replayBanner.textContent = `回放 ${cursor + 1}/${stepIds.length}：${note}`;
    els.replayBanner.classList.add('show');
    renderAll();
    updatePrompt();
    cursor += 1;
    state.replayTimer = setTimeout(tick, 950);
  };
  tick();
}

// -------------------- Pointer Interactions --------------------
function getCssPerWorld() {
  const rect = els.svg.getBoundingClientRect();
  return (rect.width || VIEWBOX.width) / VIEWBOX.width;
}

function tryVibrate(ms = 10) {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate(ms);
  } catch {
    // ignore unsupported vibration API
  }
}

function isOutsideBoard(w) {
  return w.x < -14 || w.x > VIEWBOX.width + 14 || w.y < -14 || w.y > VIEWBOX.height + 14;
}

function describeSnapBadge(aim) {
  if (!aim) return '';
  if (aim.cancelled) return '松手取消';
  if (aim.mode === 'coord') {
    return aim.snap && aim.snap.snapKind === 'grid'
      ? `(${aim.snap.gx}, ${aim.snap.gy})`
      : '滑动选星位';
  }
  if (aim.role === 'line' && aim.lineHit) {
    return aim.lineHit.node && aim.lineHit.node.label
      ? `直线 ${aim.lineHit.node.label}`
      : '已选直线';
  }
  const s = aim.snap;
  if (!s) return '自由落点';
  if (s.snapKind === 'point') {
    if (s.node && s.node.sublabel) return `${s.node.label} ${s.node.sublabel}`;
    return (s.node && s.node.label) || '已有桩点';
  }
  if (s.snapKind === 'intersect') return '精准交点';
  if (s.snapKind === 'sameRadius') return '等距锁扣';
  if (s.snapKind === 'onObject') {
    return s.node && s.node.label ? `在线 ${s.node.label} 上` : '吸附线上';
  }
  return '自由落点';
}

function getSnapKey(snap, lineHit = null) {
  if (lineHit) return `ln:${lineHit.lineId}`;
  if (!snap) return '';
  if (snap.snapKind === 'point') return `pt:${snap.pointId}`;
  if (snap.snapKind === 'intersect') return `in:${snap.obj1Id}:${snap.obj2Id}:${snap.index}`;
  if (snap.snapKind === 'grid') return `gr:${snap.gx},${snap.gy}`;
  if (snap.snapKind === 'sameRadius') return 'sr';
  if (snap.snapKind === 'onObject') return `on:${snap.parentId}`;
  return '';
}

function getSmartLineOrPointTarget(worldX, worldY, isTouch = false) {
  const tol = computeTouchTolerances(getCssPerWorld(), isTouch);
  const ptSnap = findSnapTarget(state.graph, state.evalMap, worldX, worldY, {
    pointTol: isTouch ? tol.pointTol : 15,
    skipIntersections: false,
    intersectTol: isTouch ? tol.intersectTol : 14,
    skipOnObject: true,
  });
  const lineHit = findNearestLine(state.graph, state.evalMap, worldX, worldY, isTouch ? tol.lineTol : 13);

  if (ptSnap.snapKind === 'point' || ptSnap.snapKind === 'intersect') {
    if (!lineHit || ptSnap.d <= (isTouch ? tol.pointTol * 0.75 : 12)) {
      return { role: 'point', snap: ptSnap };
    }
  }
  if (lineHit) {
    return { role: 'line', lineId: lineHit.lineId, lineHit };
  }
  return { role: 'point', snap: ptSnap };
}

function computeTouchAimTarget(mode, w) {
  const tol = computeTouchTolerances(getCssPerWorld(), true);
  if (mode === 'coord') {
    const snap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, {
      grid: state.level.grid,
      gridTol: tol.gridTol,
      skipIntersections: true,
      skipOnObject: true,
    });
    return {
      role: 'point',
      snap: snap.snapKind === 'grid' ? snap : null,
      lineHit: null,
    };
  }
  if (mode === 'linePointFirst') {
    const target = getSmartLineOrPointTarget(w.x, w.y, true);
    if (target.role === 'line') {
      return { role: 'line', snap: null, lineHit: target.lineHit };
    }
    return { role: 'point', snap: target.snap, lineHit: null };
  }
  if (mode === 'linePointSecond' && state.pending) {
    if (state.pending.role === 'line') {
      const ptSnap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, {
        pointTol: tol.pointTol,
        intersectTol: tol.intersectTol,
        onObjectTol: tol.onObjectTol,
      });
      if (ptSnap.snapKind === 'point' || ptSnap.snapKind === 'intersect' || ptSnap.snapKind === 'onObject') {
        return { role: 'point', snap: ptSnap, lineHit: null };
      }
      const lineHit = findNearestLine(state.graph, state.evalMap, w.x, w.y, tol.lineTol);
      if (lineHit) {
        return { role: 'line', snap: null, lineHit };
      }
      return { role: 'point', snap: ptSnap, lineHit: null };
    }
    const lineHit = findNearestLine(state.graph, state.evalMap, w.x, w.y, tol.lineTol);
    return { role: lineHit ? 'line' : 'point', snap: null, lineHit };
  }

  const snapOpts = {
    tool: state.activeTool,
    pointTol: tol.pointTol,
    intersectTol: tol.intersectTol,
    onObjectTol: tol.onObjectTol,
    sameRadiusTol: tol.sameRadiusTol,
  };
  if (mode === 'twoPointSecond' && state.activeTool === 'circle' && state.pending && state.pending.snap) {
    snapOpts.centerPos = state.pending.snap;
  }
  return {
    role: 'point',
    snap: findSnapTarget(state.graph, state.evalMap, w.x, w.y, snapOpts),
    lineHit: null,
  };
}

function updateTouchAim(pointerId, mode, w, isStart = false) {
  const cancelled = isOutsideBoard(w);
  const res = computeTouchAimTarget(mode, w);
  state.touchAim = {
    pointerId,
    mode,
    worldX: w.x,
    worldY: w.y,
    cancelled,
    snap: cancelled ? null : res.snap,
    lineHit: cancelled ? null : res.lineHit,
    role: res.role,
  };
  state.hoverSnap = cancelled ? null : res.snap;
  const key = cancelled ? '' : getSnapKey(res.snap, res.lineHit);
  if (key && key !== state.lastSnapKey) {
    playSnap();
    if (!isStart) tryVibrate(10);
  }
  state.lastSnapKey = key;
  renderPreview();
}

function handlePointerDown(e) {
  state.lastPointerType = e.pointerType || 'mouse';
  const isTouch = state.lastPointerType === 'touch';

  if (!isTouch && e.button === 2) {
    state.pending = null;
    updatePrompt();
    renderPreview();
    return;
  }
  if (isTouch) e.preventDefault();
  if (state.replayActiveId !== null) stopReplay(true);

  const w = clientToWorld(e.clientX, e.clientY);
  state.hoverWorld = w;

  // Touch drag tool uses enlarged hit radius; no loupe needed while dragging landmarks
  if (state.activeTool === 'drag' && !state.level.coordinateMode) {
    const tol = computeTouchTolerances(getCssPerWorld(), isTouch);
    const hit = findSnapTarget(state.graph, state.evalMap, w.x, w.y, {
      pointTol: tol.dragTol,
      skipIntersections: true,
      skipOnObject: true,
      filterPoint: (node) => node.draggable || (!node.given && node.def.type === 'free'),
    });
    if (hit.snapKind === 'point') {
      state.dragInfo = { nodeId: hit.pointId };
      els.svg.setPointerCapture?.(e.pointerId);
      updateHeaderUI();
    }
    return;
  }

  // Touchscreen: slide-to-aim with brass loupe, commit on pointerup
  if (isTouch) {
    let mode;
    if (state.level.coordinateMode) mode = 'coord';
    else if (state.activeTool === 'point') mode = 'point';
    else if (state.activeTool === 'perpLine' || state.activeTool === 'reflect') {
      mode = state.pending ? 'linePointSecond' : 'linePointFirst';
    } else {
      mode = state.pending ? 'twoPointSecond' : 'twoPointFirst';
    }
    els.svg.setPointerCapture?.(e.pointerId);
    updateTouchAim(e.pointerId, mode, w, true);
    return;
  }

  // Desktop mouse behavior (preserved verbatim)
  if (state.level.coordinateMode) {
    const snap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, {
      grid: state.level.grid,
      gridTol: 26,
      skipIntersections: true,
      skipOnObject: true,
    });
    handleCoordinateClick(snap);
    return;
  }

  // Single-click Point tool
  if (state.activeTool === 'point') {
    const snap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, { tool: 'point' });
    placeExplicitPoint(snap);
    return;
  }

  // Order-independent Line + Point tools (perpLine, reflect)
  if (state.activeTool === 'perpLine' || state.activeTool === 'reflect') {
    if (!state.pending) {
      const target = getSmartLineOrPointTarget(w.x, w.y, false);
      if (target.role === 'line') {
        state.pending = { role: 'line', lineId: target.lineId };
        state.downInfo = { worldX: w.x, worldY: w.y, startedPending: true };
        els.svg.setPointerCapture?.(e.pointerId);
      } else if (target.snap.snapKind === 'point' || target.snap.snapKind === 'intersect') {
        state.pending = { role: 'point', snap: target.snap };
        state.downInfo = { worldX: w.x, worldY: w.y, startedPending: true };
        els.svg.setPointerCapture?.(e.pointerId);
      } else {
        showToast('请先点击一条直线或一个点（如村庄、浮标、营地）！', 'info', 2000);
      }
      updatePrompt();
      renderPreview();
      return;
    }

    if (state.pending.role === 'line') {
      const ptSnap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, {
        pointTol: 18,
        intersectTol: 16,
      });
      if (ptSnap.snapKind === 'point' || ptSnap.snapKind === 'intersect' || ptSnap.snapKind === 'onObject') {
        completeLinePointTool(state.activeTool, state.pending.lineId, ptSnap);
      } else {
        // Also allow switching selected line if player clicks another line directly
        const lineHit = findNearestLine(state.graph, state.evalMap, w.x, w.y, 13);
        if (lineHit) {
          state.pending = { role: 'line', lineId: lineHit.lineId };
          updatePrompt();
          renderPreview();
        } else {
          completeLinePointTool(state.activeTool, state.pending.lineId, ptSnap);
        }
      }
    } else {
      const lineHit = findNearestLine(state.graph, state.evalMap, w.x, w.y, 18);
      if (lineHit) {
        completeLinePointTool(state.activeTool, lineHit.lineId, state.pending.snap);
      } else {
        showToast('请点击作为基准/对称轴的直线（例如岸线 l）。', 'info', 2200);
      }
    }
    return;
  }

  // Two-point tools: line, circle, perpBisector
  const snapOptions = { tool: state.activeTool };
  if (state.activeTool === 'circle' && state.pending && state.pending.snap) {
    snapOptions.centerPos = state.pending.snap;
  }
  const snap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, snapOptions);

  if (!state.pending) {
    state.pending = { role: 'anchor', snap };
    state.downInfo = { worldX: w.x, worldY: w.y, startedPending: true };
    els.svg.setPointerCapture?.(e.pointerId);
    updatePrompt();
    renderPreview();
  } else {
    completeTwoPointTool(state.activeTool, state.pending.snap, snap);
  }
}

function handlePointerMove(e) {
  const w = clientToWorld(e.clientX, e.clientY);
  state.hoverWorld = w;

  if (state.dragInfo) {
    const node = state.graph.nodes.find((n) => n.id === state.dragInfo.nodeId);
    if (node && node.def.type === 'free') {
      node.def.x = Math.max(36, Math.min(VIEWBOX.width - 36, w.x));
      node.def.y = Math.max(36, Math.min(VIEWBOX.height - 36, w.y));
      state.evalMap = evaluateGraph(state.graph);
      renderAll();
    }
    return;
  }

  if (state.touchAim && e.pointerId === state.touchAim.pointerId) {
    updateTouchAim(e.pointerId, state.touchAim.mode, w, false);
    return;
  }

  if (state.level.coordinateMode) {
    const snap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, {
      grid: state.level.grid,
      gridTol: 26,
      skipIntersections: true,
      skipOnObject: true,
    });
    state.hoverSnap = snap.snapKind === 'grid' ? snap : null;
    renderPreview();
    return;
  }

  const snapOpts = { tool: state.activeTool };
  if (state.activeTool === 'circle' && state.pending && state.pending.snap) {
    snapOpts.centerPos = state.pending.snap;
  }
  const snap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, snapOpts);
  state.hoverSnap = snap;

  const snapKey = getSnapKey(snap);
  if (snapKey && snapKey !== state.lastSnapKey && state.activeTool !== 'drag') {
    playSnap();
  }
  state.lastSnapKey = snapKey;

  renderPreview();
}

function handlePointerUp(e) {
  if (state.dragInfo) {
    state.dragInfo = null;
    els.svg.releasePointerCapture?.(e.pointerId);
    updateHeaderUI();
    return;
  }

  if (state.touchAim && e.pointerId === state.touchAim.pointerId) {
    const aim = state.touchAim;
    state.touchAim = null;
    state.hoverSnap = null;
    state.lastSnapKey = '';
    els.svg.releasePointerCapture?.(e.pointerId);

    if (aim.cancelled) {
      updatePrompt();
      renderPreview();
      return;
    }

    if (aim.mode === 'coord') {
      if (aim.snap && aim.snap.snapKind === 'grid') {
        handleCoordinateClick(aim.snap);
      }
      renderPreview();
      return;
    }

    if (aim.mode === 'point') {
      if (aim.snap) placeExplicitPoint(aim.snap);
      renderPreview();
      return;
    }

    if (aim.mode === 'twoPointFirst') {
      if (aim.snap) {
        state.pending = { role: 'anchor', snap: aim.snap };
      }
      updatePrompt();
      renderPreview();
      return;
    }

    if (aim.mode === 'twoPointSecond') {
      if (state.pending && aim.snap) {
        completeTwoPointTool(state.activeTool, state.pending.snap, aim.snap);
      }
      updatePrompt();
      renderPreview();
      return;
    }

    if (aim.mode === 'linePointFirst') {
      if (aim.role === 'line' && aim.lineHit) {
        state.pending = { role: 'line', lineId: aim.lineHit.lineId };
      } else if (aim.snap && (aim.snap.snapKind === 'point' || aim.snap.snapKind === 'intersect')) {
        state.pending = { role: 'point', snap: aim.snap };
      } else {
        showToast('请先按住并滑动到一条直线或一个点（如村庄、浮标、营地）！', 'info', 2200);
      }
      updatePrompt();
      renderPreview();
      return;
    }

    if (aim.mode === 'linePointSecond' && state.pending) {
      if (state.pending.role === 'line') {
        if (aim.role === 'line' && aim.lineHit) {
          state.pending = { role: 'line', lineId: aim.lineHit.lineId };
        } else if (aim.snap) {
          completeLinePointTool(state.activeTool, state.pending.lineId, aim.snap);
        }
      } else if (aim.role === 'line' && aim.lineHit) {
        completeLinePointTool(state.activeTool, aim.lineHit.lineId, state.pending.snap);
      } else {
        showToast('请滑动到作为基准/对称轴的直线（例如岸线 l）。', 'info', 2200);
      }
      updatePrompt();
      renderPreview();
      return;
    }

    renderPreview();
    return;
  }

  if (state.downInfo && state.downInfo.startedPending && state.pending) {
    const w = clientToWorld(e.clientX, e.clientY);
    const moved = dist({ x: state.downInfo.worldX, y: state.downInfo.worldY }, w);
    els.svg.releasePointerCapture?.(e.pointerId);
    state.downInfo = null;

    // Support press-drag-release for crisp drafting feel
    if (moved >= 18) {
      if (state.activeTool === 'line' || state.activeTool === 'circle' || state.activeTool === 'perpBisector') {
        const snapOpts = { tool: state.activeTool };
        if (state.activeTool === 'circle') snapOpts.centerPos = state.pending.snap;
        const snap2 = findSnapTarget(state.graph, state.evalMap, w.x, w.y, snapOpts);
        completeTwoPointTool(state.activeTool, state.pending.snap, snap2);
      } else if (state.activeTool === 'perpLine' || state.activeTool === 'reflect') {
        if (state.pending.role === 'point') {
          const lineHit = findNearestLine(state.graph, state.evalMap, w.x, w.y, 18);
          if (lineHit) {
            completeLinePointTool(state.activeTool, lineHit.lineId, state.pending.snap);
          }
        } else if (state.pending.role === 'line') {
          const ptSnap = findSnapTarget(state.graph, state.evalMap, w.x, w.y, { pointTol: 18, intersectTol: 16 });
          if (ptSnap.snapKind === 'point' || ptSnap.snapKind === 'intersect') {
            completeLinePointTool(state.activeTool, state.pending.lineId, ptSnap);
          }
        }
      }
    }
  }
}

function handlePointerCancel(e) {
  state.touchAim = null;
  state.dragInfo = null;
  state.downInfo = null;
  state.hoverSnap = null;
  state.lastSnapKey = '';
  els.svg.releasePointerCapture?.(e.pointerId);
  updateHeaderUI();
  renderPreview();
}

// -------------------- World Backdrop & Renderers --------------------
function renderAll() {
  renderBackdrop();
  renderFog();
  renderGhost();
  renderConstructed();
  renderCelebration();
  renderVirtualIntersections();
  renderPoints();
  renderPreview();
  renderLabels();
  renderFeedback();
  updateScoutHud();
}

function renderBackdrop() {
  const g = els.layerBackdrop;
  clearLayer(g);
  const lv = state.level;
  const em = state.evalMap;

  if (lv.coordinateMode) {
    renderCoordinateBackdrop(g, lv);
    return;
  }

  // Parchment base fill inside boardScene so rounded clip and loupe <use> stay opaque
  svgEl('rect', { x: 0, y: 0, width: 900, height: 540, fill: 'url(#parchmentBgGrad)' }, g);

  // Subtle parchment drafting grid + double frame
  svgEl('rect', { x: 0, y: 0, width: 900, height: 540, fill: 'url(#draftGrid)' }, g);
  svgEl('rect', { x: 10, y: 10, width: 880, height: 520, rx: 8, fill: 'none', stroke: 'rgba(197,134,40,0.28)', 'stroke-width': 1.2 }, g);
  svgEl('rect', { x: 15, y: 15, width: 870, height: 510, rx: 6, fill: 'none', stroke: 'rgba(26,51,77,0.14)', 'stroke-width': 0.8 }, g);

  // Subtle compass rose ornament in bottom-right corner
  if (!lv.hasScoutSlider) {
    const rose = svgEl('g', { transform: 'translate(842,482)', opacity: '0.26' }, g);
    svgEl('circle', { cx: 0, cy: 0, r: 28, fill: 'none', stroke: '#1a334d', 'stroke-width': 1 }, rose);
    svgEl('polygon', { points: '0,-24 5,0 0,24 -5,0', fill: '#1a334d' }, rose);
    svgEl('polygon', { points: '-24,0 0,-5 24,0 0,5', fill: '#c58628' }, rose);
    svgEl('text', { x: 0, y: -28, 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 700, fill: '#1a334d' }, rose).textContent = 'N';
  }

  // Level-specific terrain accents
  if (lv.id === '3-1' || lv.id === '3-2') {
    svgEl('path', {
      d: 'M -20 430 Q 190 365 380 420 T 920 390 L 920 560 L -20 560 Z',
      fill: 'rgba(29, 124, 99, 0.08)',
    }, g);
    svgEl('path', {
      d: 'M -20 110 Q 220 155 460 95 T 920 130',
      fill: 'none',
      stroke: 'rgba(29, 111, 127, 0.14)',
      'stroke-width': 2.5,
      'stroke-dasharray': '10 6',
    }, g);
  }

  if (lv.id === '3-3' && em.axis_l && em.A) {
    // Mirror lake half-plane opposite lighthouse A
    const oppositePt = reflectPointAcrossLine(em.A, em.axis_l);
    svgEl('polygon', {
      points: halfPlanePolygon(em.axis_l, oppositePt),
      fill: state.celebrationActive ? 'url(#mirrorWorldGrad)' : 'url(#waterGrad)',
    }, g);
    // Subtle shimmer lines parallel to axis_l
    const n = {
      x: -em.axis_l.dy * (projectPointOnLine(oppositePt, em.axis_l).signedDist >= 0 ? 1 : -1),
      y: em.axis_l.dx * (projectPointOnLine(oppositePt, em.axis_l).signedDist >= 0 ? 1 : -1),
    };
    for (let k = 1; k <= 5; k += 1) {
      const off = k * 42;
      const sx = em.axis_l.x1 + n.x * off - em.axis_l.dx * 360 + (k % 2 ? 40 : -30);
      const sy = em.axis_l.y1 + n.y * off - em.axis_l.dy * 360;
      svgEl('line', {
        x1: sx,
        y1: sy,
        x2: sx + em.axis_l.dx * 140,
        y2: sy + em.axis_l.dy * 140,
        stroke: 'rgba(255,255,255,0.34)',
        'stroke-width': 2,
        'stroke-linecap': 'round',
      }, g);
    }
  }

  if (lv.id === '3-5' && em.A && em.B) {
    const midY = (em.A.y + em.B.y) * 0.5;
    svgEl('path', {
      d: `M -10 ${midY + 6} L ${em.A.x - 16} ${em.A.y} L ${em.B.x + 16} ${em.B.y} L 910 ${midY + 12} L 910 550 L -10 550 Z`,
      fill: 'url(#cliffGrad)',
      opacity: '0.32',
    }, g);
    svgEl('path', {
      d: `M -10 ${midY + 6} L ${em.A.x - 16} ${em.A.y} L ${em.B.x + 16} ${em.B.y} L 910 ${midY + 12}`,
      fill: 'none',
      stroke: 'rgba(92, 68, 39, 0.38)',
      'stroke-width': 2,
    }, g);
    // Subtle sun halo behind upper lighthouse spot
    const info = lv.getEquilateralVertices(em);
    if (info) {
      svgEl('circle', {
        cx: info.upper.x,
        cy: info.upper.y,
        r: 92,
        fill: 'url(#starGlow)',
        opacity: state.celebrationActive ? '0.68' : '0.16',
      }, g);
    }
  }

  if (lv.id === '3-6' && em.river_l && em.A) {
    const opt = computeDrinkingHorseOptimal(em);
    const clipRiver = clipInfiniteLine(em.river_l, 20);
    if (opt && state.celebrationActive) {
      // Translucent Mirror World on the opposite bank
      svgEl('polygon', {
        points: halfPlanePolygon(em.river_l, opt.APrime),
        fill: 'url(#mirrorWorldGrad)',
      }, g);
      drawHaloText(g, 130, 488, '镜像世界', {
        size: 13,
        fill: '#1d6f7f',
        stroke: 'rgba(251,246,235,0.65)',
        anchor: 'start',
      });
    }
    if (clipRiver) {
      svgEl('line', {
        x1: clipRiver.x1,
        y1: clipRiver.y1,
        x2: clipRiver.x2,
        y2: clipRiver.y2,
        stroke: 'rgba(52, 160, 178, 0.34)',
        'stroke-width': 28,
        'stroke-linecap': 'round',
      }, g);
      svgEl('line', {
        x1: clipRiver.x1,
        y1: clipRiver.y1,
        x2: clipRiver.x2,
        y2: clipRiver.y2,
        stroke: 'rgba(255, 255, 255, 0.42)',
        'stroke-width': 2,
        'stroke-dasharray': '14 18',
      }, g);
    }
  }
}

function renderCoordinateBackdrop(g, lv) {
  const { originX, originY, unit, minGx, maxGx, minGy, maxGy } = lv.grid;
  const phase = lv.phases[state.coord.phaseIdx];

  // Night sky base fill inside boardScene so rounded clip and loupe <use> stay opaque
  svgEl('rect', { x: 0, y: 0, width: 900, height: 540, fill: 'url(#starSkyGrad)' }, g);

  // Subtle decorative background stars
  const deco = [
    [70, 58, 1.3], [140, 110, 1.0], [210, 46, 1.5], [760, 72, 1.4],
    [820, 140, 1.1], [95, 430, 1.3], [810, 470, 1.5], [715, 415, 1.0],
    [330, 52, 1.0], [600, 48, 1.3], [160, 490, 1.2], [680, 498, 1.0],
  ];
  for (const [x, y, r] of deco) {
    svgEl('circle', { cx: x, cy: y, r, fill: 'rgba(247,230,191,0.35)' }, g);
  }

  // Grid lines
  for (let gx = minGx; gx <= maxGx; gx += 1) {
    const x = originX + gx * unit;
    svgEl('line', {
      x1: x,
      y1: originY - maxGy * unit - 18,
      x2: x,
      y2: originY - minGy * unit + 18,
      stroke: gx === 0 ? 'transparent' : 'rgba(182, 206, 232, 0.16)',
      'stroke-width': 1,
    }, g);
    if (gx !== 0) {
      svgEl('text', {
        x,
        y: originY + 18,
        'text-anchor': 'middle',
        fill: 'rgba(218, 229, 242, 0.65)',
        'font-size': 11,
        'font-weight': 600,
      }, g).textContent = String(gx);
    }
  }
  for (let gy = minGy; gy <= maxGy; gy += 1) {
    const y = originY - gy * unit;
    svgEl('line', {
      x1: originX + minGx * unit - 18,
      y1: y,
      x2: originX + maxGx * unit + 18,
      y2: y,
      stroke: gy === 0 ? 'transparent' : 'rgba(182, 206, 232, 0.16)',
      'stroke-width': 1,
    }, g);
    if (gy !== 0) {
      svgEl('text', {
        x: originX - 16,
        y: y + 4,
        'text-anchor': 'end',
        fill: 'rgba(218, 229, 242, 0.65)',
        'font-size': 11,
        'font-weight': 600,
      }, g).textContent = String(gy);
    }
  }

  // X and Y axes
  const xHighlight = phase && phase.axis === 'x';
  const yHighlight = phase && phase.axis === 'y';

  svgEl('line', {
    x1: originX + minGx * unit - 26,
    y1: originY,
    x2: originX + maxGx * unit + 28,
    y2: originY,
    stroke: xHighlight ? '#47d1c1' : 'rgba(247, 230, 191, 0.72)',
    'stroke-width': xHighlight ? 3.2 : 1.8,
  }, g);
  svgEl('text', {
    x: originX + maxGx * unit + 34,
    y: originY + 5,
    fill: xHighlight ? '#63e8d8' : '#f7e6bf',
    'font-size': 14,
    'font-weight': 700,
  }, g).textContent = 'x';

  svgEl('line', {
    x1: originX,
    y1: originY - minGy * unit + 24,
    x2: originX,
    y2: originY - maxGy * unit - 26,
    stroke: yHighlight ? '#47d1c1' : 'rgba(247, 230, 191, 0.72)',
    'stroke-width': yHighlight ? 3.2 : 1.8,
  }, g);
  svgEl('text', {
    x: originX + 10,
    y: originY - maxGy * unit - 22,
    fill: yHighlight ? '#63e8d8' : '#f7e6bf',
    'font-size': 14,
    'font-weight': 700,
  }, g).textContent = 'y';

  svgEl('text', {
    x: originX - 11,
    y: originY + 18,
    'text-anchor': 'end',
    fill: 'rgba(247, 230, 191, 0.75)',
    'font-size': 11,
    'font-weight': 700,
  }, g).textContent = 'O';

  // Draw all phases' completed & current stars
  const toScreen = (gx, gy) => ({ x: originX + gx * unit, y: originY - gy * unit });
  const drawnCoordLabels = new Set();
  lv.phases.forEach((ph, pIdx) => {
    if (pIdx > state.coord.phaseIdx && !state.solvedInAttempt) return;
    const isCurrent = pIdx === state.coord.phaseIdx;

    // Constellation triangle edges for phase 1
    for (const [id1, id2] of ph.edges || []) {
      const a = ph.givens.find((s) => s.id === id1);
      const b = ph.givens.find((s) => s.id === id2);
      if (a && b) {
        const p1 = toScreen(a.gx, a.gy);
        const p2 = toScreen(b.gx, b.gy);
        svgEl('line', {
          x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
          stroke: 'rgba(247,230,191,0.34)', 'stroke-width': 1.5, 'stroke-dasharray': '5 4',
        }, g);
      }
    }

    // Mirror polygon lines once all targets in phase 1 are lit
    const allPhaseLit = ph.targets.every((_, i) => state.coord.found.has(`${ph.id}:${i}`));
    if (allPhaseLit && (ph.edges || []).length > 0) {
      const mirrorPts = ph.targets.map((t) => toScreen(t.gx, t.gy));
      svgEl('polygon', {
        points: mirrorPts.map((p) => `${p.x},${p.y}`).join(' '),
        fill: 'rgba(231,182,84,0.12)',
        stroke: 'rgba(231,182,84,0.65)',
        'stroke-width': 1.8,
      }, g);
    }

    // Symmetric bridges for lit targets
    ph.targets.forEach((t, tIdx) => {
      const key = `${ph.id}:${tIdx}`;
      if (!state.coord.found.has(key)) return;
      const src = ph.givens.find((s) => s.id === t.pairId);
      const sp = toScreen(t.gx, t.gy);
      if (src) {
        const gp = toScreen(src.gx, src.gy);
        svgEl('line', {
          x1: gp.x, y1: gp.y, x2: sp.x, y2: sp.y,
          stroke: ph.axis === 'y' ? 'rgba(71,209,193,0.48)' : 'rgba(231,182,84,0.48)',
          'stroke-width': 1.4,
          'stroke-dasharray': '5 4',
        }, g);
      }
      svgEl('circle', { cx: sp.x, cy: sp.y, r: 18, fill: 'url(#starGlow)', opacity: 0.72 }, g);
      svgEl('circle', { cx: sp.x, cy: sp.y, r: 6.5, fill: '#fff4c4', stroke: '#e7b654', 'stroke-width': 2 }, g);
      const lKey = `${t.gx},${t.gy}`;
      if (!drawnCoordLabels.has(lKey)) {
        drawnCoordLabels.add(lKey);
        drawHaloText(g, sp.x, sp.y - 19, t.label, { dark: true, size: 12, fill: '#ffe79e' });
      }
    });

    // Given stars
    for (const s of ph.givens) {
      const sp = toScreen(s.gx, s.gy);
      svgEl('circle', {
        cx: sp.x, cy: sp.y, r: isCurrent ? 14 : 10,
        fill: 'rgba(71,209,193,0.2)',
      }, g);
      svgEl('circle', {
        cx: sp.x, cy: sp.y, r: 6,
        fill: isCurrent ? '#7cf0e2' : '#c6dce6',
        stroke: '#0f1826',
        'stroke-width': 1.5,
      }, g);
      const lKey = `${s.gx},${s.gy}`;
      if (!drawnCoordLabels.has(lKey)) {
        drawnCoordLabels.add(lKey);
        drawHaloText(g, sp.x, sp.y - 18, s.label, { dark: true, size: 12, fill: '#e6f6f9' });
      }
    }
  });
}

function renderFog() {
  const g = els.layerFog;
  clearLayer(g);
  if (state.level.coordinateMode) return;
  g.classList.toggle('cleared', state.solvedInAttempt);
  const clouds = [
    [110, 82, 110, 44], [240, 62, 95, 36], [770, 74, 120, 46],
    [820, 155, 95, 38], [88, 456, 125, 48], [760, 470, 130, 46],
  ];
  for (const [cx, cy, rx, ry] of clouds) {
    svgEl('ellipse', { cx, cy, rx, ry, fill: 'url(#fogGrad)' }, g);
  }
}

function renderGhost() {
  const g = els.layerGhost;
  clearLayer(g);
  if (!state.ghostVisible || !state.level.ghostSteps || state.solvedInAttempt) return;
  const em = state.evalMap;

  for (const gs of state.level.ghostSteps) {
    if (gs.type === 'circle') {
      const c = em[gs.centerId];
      const rp = em[gs.radiusPointId];
      if (!c || !rp) continue;
      svgEl('circle', {
        cx: c.x, cy: c.y, r: dist(c, rp),
        fill: 'none',
        stroke: 'rgba(29, 111, 127, 0.36)',
        'stroke-width': 2.2,
        'stroke-dasharray': '7 6',
      }, g);
    } else if (gs.type === 'lineThroughCircleIntersects') {
      const c1p = em[gs.c1.centerId];
      const r1p = em[gs.c1.radiusPointId];
      const c2p = em[gs.c2.centerId];
      const r2p = em[gs.c2.radiusPointId];
      if (!c1p || !r1p || !c2p || !r2p) continue;
      const hits = computeIntersections(
        { kind: 'circle', x: c1p.x, y: c1p.y, r: dist(c1p, r1p) },
        { kind: 'circle', x: c2p.x, y: c2p.y, r: dist(c2p, r2p) }
      );
      if (hits.length === 2) {
        const line = clipInfiniteLine(makeLineFromPoints(hits[0], hits[1]));
        if (line) {
          svgEl('line', {
            x1: line.x1, y1: line.y1, x2: line.x2, y2: line.y2,
            stroke: 'rgba(197, 134, 40, 0.45)',
            'stroke-width': 2.4,
            'stroke-dasharray': '8 6',
          }, g);
        }
        for (const h of hits) {
          svgEl('circle', {
            cx: h.x, cy: h.y, r: 8,
            fill: 'rgba(197, 134, 40, 0.14)',
            stroke: 'rgba(197, 134, 40, 0.6)',
            'stroke-width': 1.5,
            'stroke-dasharray': '3 2',
          }, g);
        }
      }
    }
  }
}

function renderConstructed() {
  const g = els.layerConstructed;
  clearLayer(g);
  if (state.level.coordinateMode) return;

  for (const node of state.graph.nodes) {
    if (node.kind === 'point') continue;
    if (state.replayStepLimit !== null && !node.given && node.stepId > state.replayStepLimit) {
      continue;
    }
    const val = state.evalMap[node.id];
    if (!val) continue;
    const isHighlight = state.replayActiveId !== null && node.stepId === state.replayActiveId;

    if (val.kind === 'segment') {
      svgEl('line', {
        x1: val.x1, y1: val.y1, x2: val.x2, y2: val.y2,
        stroke: node.style === 'given-solid' ? '#3f5161' : 'rgba(26,51,77,0.42)',
        'stroke-width': node.style === 'given-solid' ? 3.2 : 2,
        'stroke-dasharray': node.style === 'given-dashed' ? '6 5' : null,
      }, g);
    } else if (val.kind === 'line') {
      const seg = clipInfiniteLine(val);
      if (!seg) continue;
      let stroke = '#1a334d';
      let width = 2.2;
      let dash = null;
      if (node.style === 'mirror-axis' || node.style === 'river-axis') {
        stroke = '#1d6f7f';
        width = 3.2;
        dash = node.style === 'river-axis' ? null : '10 6';
      } else if (isHighlight) {
        stroke = '#c58628';
        width = 3.6;
      } else if (node.def.type === 'perpBisector' || node.def.type === 'perpLine') {
        stroke = '#1d7c63';
        width = 2.4;
      }
      svgEl('line', {
        x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2,
        stroke,
        'stroke-width': width,
        'stroke-dasharray': dash,
        opacity: node.given ? 0.95 : 0.88,
      }, g);
    } else if (val.kind === 'circle') {
      svgEl('circle', {
        cx: val.x, cy: val.y, r: val.r,
        fill: 'none',
        stroke: isHighlight ? '#c58628' : 'rgba(29, 111, 127, 0.72)',
        'stroke-width': isHighlight ? 3.2 : 1.9,
      }, g);
    }
  }
}

function renderCelebration() {
  const g = els.layerCelebration;
  clearLayer(g);
  if (state.level.coordinateMode) return;
  const em = state.evalMap;

  // Interactive scout path preview on Level 6 (even before solving!)
  if (state.level.id === '3-6' && state.scoutActive) {
    const opt = computeDrinkingHorseOptimal(em);
    if (opt) {
      const m = em.R1;
      const n = em.R2;
      const q = {
        x: m.x + (n.x - m.x) * (0.1 + 0.8 * state.scoutT),
        y: m.y + (n.y - m.y) * (0.1 + 0.8 * state.scoutT),
      };
      // Faint mirror A' & straight dashed target line
      svgEl('line', {
        x1: opt.A.x, y1: opt.A.y, x2: opt.APrime.x, y2: opt.APrime.y,
        stroke: 'rgba(29,111,127,0.38)', 'stroke-width': 1.4, 'stroke-dasharray': '4 4',
      }, g);
      svgEl('line', {
        x1: opt.APrime.x, y1: opt.APrime.y, x2: opt.B.x, y2: opt.B.y,
        stroke: 'rgba(29,124,99,0.52)', 'stroke-width': 1.8, 'stroke-dasharray': '6 5',
      }, g);
      // Scout current bent path
      svgEl('line', {
        x1: opt.A.x, y1: opt.A.y, x2: q.x, y2: q.y,
        stroke: '#c58628', 'stroke-width': 2.6,
      }, g);
      svgEl('line', {
        x1: q.x, y1: q.y, x2: opt.B.x, y2: opt.B.y,
        stroke: '#c58628', 'stroke-width': 2.6,
      }, g);
      svgEl('line', {
        x1: opt.APrime.x, y1: opt.APrime.y, x2: q.x, y2: q.y,
        stroke: '#c58628', 'stroke-width': 1.6, 'stroke-dasharray': '4 3', opacity: 0.72,
      }, g);
      svgEl('circle', { cx: opt.APrime.x, cy: opt.APrime.y, r: 5.5, fill: 'rgba(29,111,127,0.75)', stroke: '#fbf6eb', 'stroke-width': 1.5 }, g);
      svgEl('circle', { cx: q.x, cy: q.y, r: 7, fill: '#e7b654', stroke: '#1a334d', 'stroke-width': 1.8 }, g);
    }
  }

  if (!state.celebrationActive) return;

  if (state.level.id === '3-1' && em.A && em.B) {
    const mid = { x: (em.A.x + em.B.x) * 0.5, y: (em.A.y + em.B.y) * 0.5 };
    const pb = makeLineFromPoints(em.A, em.B);
    const axis = { dx: -pb.dy, dy: pb.dx };
    const seg = clipInfiniteLine({ x1: mid.x, y1: mid.y, dx: axis.dx, dy: axis.dy });
    if (seg) {
      svgEl('line', {
        x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2,
        stroke: '#d3932e', 'stroke-width': 4.5, opacity: 0.85,
      }, g);
    }
    drawRightAngleMark(g, mid, { x: em.B.x - em.A.x, y: em.B.y - em.A.y }, { x: axis.dx, y: axis.dy }, 13, '#1d7c63');
    drawTickMarks(g, em.A, mid, 2, '#c58628');
    drawTickMarks(g, mid, em.B, 2, '#c58628');
    svgEl('circle', { cx: mid.x, cy: mid.y, r: 8, fill: '#e7b654', stroke: '#1a334d', 'stroke-width': 2 }, g);
    drawHaloText(g, mid.x + 38, mid.y - 22, '等距大道', { size: 12, fill: '#1d7c63' });
  }

  if (state.level.id === '3-2' && em.A && em.B && em.C) {
    const O = circumcenterOf(em.A, em.B, em.C);
    if (O) {
      const r = dist(O, em.A);
      svgEl('circle', {
        cx: O.x, cy: O.y, r,
        fill: 'rgba(29, 124, 99, 0.08)',
        stroke: '#1d7c63',
        'stroke-width': 2.4,
        'stroke-dasharray': '7 5',
      }, g);
      for (const v of [em.A, em.B, em.C]) {
        svgEl('line', {
          x1: O.x, y1: O.y, x2: v.x, y2: v.y,
          stroke: '#c58628', 'stroke-width': 1.8, 'stroke-dasharray': '4 3',
        }, g);
        drawTickMarks(g, O, v, 1, '#c58628');
      }
      svgEl('circle', { cx: O.x, cy: O.y, r: 16, fill: 'none', stroke: '#e7b654', 'stroke-width': 2, class: 'svg-pulse' }, g);
      svgEl('circle', { cx: O.x, cy: O.y, r: 8, fill: '#1d7c63', stroke: '#fbf6eb', 'stroke-width': 2 }, g);
      drawHaloText(g, O.x, O.y - 20, '钟楼 O（三村等距）', { size: 12, fill: '#1d7c63' });
    }
  }

  if (state.level.id === '3-3' && em.A && em.axis_l) {
    const Ap = reflectPointAcrossLine(em.A, em.axis_l);
    const foot = footOfPerpendicular(em.A, em.axis_l);
    svgEl('line', {
      x1: em.A.x, y1: em.A.y, x2: Ap.x, y2: Ap.y,
      stroke: '#c58628', 'stroke-width': 2.2, 'stroke-dasharray': '6 4',
    }, g);
    drawRightAngleMark(g, foot, { x: em.axis_l.dx, y: em.axis_l.dy }, { x: em.A.x - foot.x, y: em.A.y - foot.y }, 12, '#1d7c63');
    drawTickMarks(g, em.A, foot, 2, '#c58628');
    drawTickMarks(g, foot, Ap, 2, '#c58628');
    svgEl('circle', { cx: Ap.x, cy: Ap.y, r: 16, fill: 'url(#starGlow)' }, g);
    svgEl('circle', { cx: Ap.x, cy: Ap.y, r: 7.5, fill: '#e7b654', stroke: '#1a334d', 'stroke-width': 2 }, g);
    drawHaloText(g, Ap.x + 22, Ap.y + 16, "倒影 A'", { size: 13, fill: '#1d6f7f' });
  }

  if (state.level.id === '3-5' && em.A && em.B) {
    const info = state.level.getEquilateralVertices(em);
    if (info) {
      const C = info.upper;
      const mid = { x: (em.A.x + em.B.x) * 0.5, y: (em.A.y + em.B.y) * 0.5 };
      svgEl('polygon', {
        points: `${em.A.x},${em.A.y} ${em.B.x},${em.B.y} ${C.x},${C.y}`,
        fill: 'rgba(231, 182, 84, 0.22)',
        stroke: '#c58628',
        'stroke-width': 3.2,
      }, g);
      drawTickMarks(g, em.A, em.B, 1, '#c58628');
      drawTickMarks(g, em.B, C, 1, '#c58628');
      drawTickMarks(g, C, em.A, 1, '#c58628');
      const arcA = drawAngleArc(g, em.A, em.B, C, 28, '#1d7c63');
      drawHaloText(g, em.A.x + 40 * Math.cos(arcA.midAngle), em.A.y + 40 * Math.sin(arcA.midAngle), '60°', { size: 11, fill: '#1d7c63' });
      const arcB = drawAngleArc(g, em.B, C, em.A, 28, '#1d7c63');
      drawHaloText(g, em.B.x + 40 * Math.cos(arcB.midAngle), em.B.y + 40 * Math.sin(arcB.midAngle), '60°', { size: 11, fill: '#1d7c63' });
      const arcC = drawAngleArc(g, C, em.A, em.B, 28, '#1d7c63');
      drawHaloText(g, C.x + 44 * Math.cos(arcC.midAngle), C.y + 44 * Math.sin(arcC.midAngle), '60°', { size: 11, fill: '#1d7c63' });
      drawRightAngleMark(g, mid, { x: em.B.x - em.A.x, y: em.B.y - em.A.y }, { x: C.x - mid.x, y: C.y - mid.y }, 11, '#1d7c63');
      drawHaloText(g, mid.x, mid.y + 20, '三线合一中点 H', { size: 11.5, fill: '#5b3808' });
    }
  }

  if (state.level.id === '3-6') {
    const opt = computeDrinkingHorseOptimal(em);
    if (opt) {
      svgEl('line', {
        x1: opt.A.x, y1: opt.A.y, x2: opt.APrime.x, y2: opt.APrime.y,
        stroke: 'rgba(29,111,127,0.55)', 'stroke-width': 1.8, 'stroke-dasharray': '5 4',
      }, g);
      svgEl('line', {
        x1: opt.APrime.x, y1: opt.APrime.y, x2: opt.B.x, y2: opt.B.y,
        stroke: '#1d7c63', 'stroke-width': 2.6, 'stroke-dasharray': '7 4',
      }, g);
      svgEl('polyline', {
        points: `${opt.A.x},${opt.A.y} ${opt.P.x},${opt.P.y} ${opt.B.x},${opt.B.y}`,
        fill: 'none', stroke: '#d3932e', 'stroke-width': 4.2, 'stroke-linejoin': 'round',
      }, g);
      // Equal reflection angles
      drawAngleArc(g, opt.P, { x: opt.P.x - opt.river.dx * 40, y: opt.P.y - opt.river.dy * 40 }, opt.A, 28, '#1d7c63');
      drawAngleArc(g, opt.P, opt.B, { x: opt.P.x + opt.river.dx * 40, y: opt.P.y + opt.river.dy * 40 }, 28, '#1d7c63');
      svgEl('circle', { cx: opt.APrime.x, cy: opt.APrime.y, r: 7, fill: '#1d6f7f', stroke: '#fbf6eb', 'stroke-width': 2 }, g);
      drawHaloText(g, opt.APrime.x + 22, opt.APrime.y + 14, "镜像营地 A'", { size: 12, fill: '#1d6f7f' });
      svgEl('circle', { cx: opt.P.x, cy: opt.P.y, r: 16, fill: 'none', stroke: '#e7b654', 'stroke-width': 2.2, class: 'svg-pulse' }, g);
      svgEl('circle', { cx: opt.P.x, cy: opt.P.y, r: 8, fill: '#e7b654', stroke: '#1a334d', 'stroke-width': 2 }, g);
      drawHaloText(g, opt.P.x, opt.P.y - 22, '最短渡口 P', { size: 13, fill: '#1d7c63' });
    }
  }
}

function renderVirtualIntersections() {
  const g = els.layerVirtual;
  clearLayer(g);
  if (state.level.coordinateMode || state.replayActiveId !== null) return;

  const virtuals = collectAllIntersections(state.graph, state.evalMap);
  const targetHint =
    !state.solvedInAttempt && state.level.findUnmarkedTargetIntersection
      ? state.level.findUnmarkedTargetIntersection(state.graph, state.evalMap)
      : null;

  for (const v of virtuals) {
    const isTarget = targetHint && isPointNear(v, targetHint, 4);
    if (isTarget) {
      svgEl('circle', {
        cx: v.x, cy: v.y, r: 15,
        fill: 'rgba(231, 182, 84, 0.24)',
        stroke: '#c58628',
        'stroke-width': 2.2,
        class: 'svg-pulse',
      }, g);
    }
    svgEl('circle', {
      cx: v.x, cy: v.y, r: isTarget ? 5.5 : 4,
      fill: isTarget ? '#e7b654' : 'rgba(26, 51, 77, 0.28)',
      stroke: isTarget ? '#1a334d' : 'rgba(251, 246, 235, 0.85)',
      'stroke-width': 1.4,
    }, g);
  }
}

function renderPointIcon(g, node, val) {
  if (node.role === 'village') {
    const box = svgEl('g', { transform: `translate(${val.x},${val.y})` }, g);
    svgEl('circle', { r: 16, fill: 'rgba(231,182,84,0.18)', stroke: '#c58628', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' }, box);
    svgEl('path', { d: 'M -8 1 L 0 -7 L 8 1 V 7 H -8 Z', fill: '#fbf6eb', stroke: '#1a334d', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }, box);
    svgEl('rect', { x: -2.2, y: 2.5, width: 4.4, height: 4.5, fill: '#c58628' }, box);
    return;
  }
  if (node.role === 'tower') {
    const box = svgEl('g', { transform: `translate(${val.x},${val.y})` }, g);
    svgEl('circle', { r: 16, fill: 'rgba(29,111,127,0.18)', stroke: '#1d6f7f', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' }, box);
    svgEl('polygon', { points: '0,-10 7,8 -7,8', fill: '#1d6f7f', stroke: '#fbf6eb', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, box);
    svgEl('circle', { cx: 0, cy: -10, r: 2.6, fill: '#e7b654' }, box);
    return;
  }
  if (node.role === 'camp') {
    const box = svgEl('g', { transform: `translate(${val.x},${val.y})` }, g);
    svgEl('circle', { r: 16, fill: 'rgba(191,78,58,0.16)', stroke: '#bf4e3a', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' }, box);
    svgEl('polygon', { points: '0,-8 9,7 -9,7', fill: '#bf4e3a', stroke: '#fbf6eb', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, box);
    return;
  }
  if (node.role === 'castle') {
    const box = svgEl('g', { transform: `translate(${val.x},${val.y})` }, g);
    svgEl('circle', { r: 16, fill: 'rgba(26,51,77,0.14)', stroke: '#1a334d', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' }, box);
    svgEl('path', { d: 'M -8 7 V -4 H -5 V -7 H -2 V -4 H 2 V -7 H 5 V -4 H 8 V 7 Z', fill: '#1a334d', stroke: '#fbf6eb', 'stroke-width': 1.2 }, box);
    return;
  }
  if (node.role === 'pedestal') {
    const box = svgEl('g', { transform: `translate(${val.x},${val.y})` }, g);
    svgEl('circle', { r: 14, fill: 'rgba(197,134,40,0.18)', stroke: '#c58628', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' }, box);
    svgEl('rect', { x: -7, y: -5, width: 14, height: 10, rx: 2, fill: '#6c5840', stroke: '#fbf6eb', 'stroke-width': 1.5 }, box);
    return;
  }
  if (node.role === 'buoy') {
    svgEl('circle', { cx: val.x, cy: val.y, r: 9, fill: 'rgba(29,111,127,0.2)', stroke: '#1d6f7f', 'stroke-width': 1.2 }, g);
    svgEl('circle', { cx: val.x, cy: val.y, r: 4.8, fill: '#fbf6eb', stroke: '#1d6f7f', 'stroke-width': 2.2 }, g);
    return;
  }

  // Player constructed point
  const isStake = !node.given && !node.helperOnly;
  svgEl('circle', {
    cx: val.x, cy: val.y,
    r: isStake ? 6.2 : 3.8,
    fill: isStake ? '#c58628' : '#1a334d',
    stroke: '#fbf6eb',
    'stroke-width': isStake ? 2 : 1.2,
  }, g);
}

function renderPoints() {
  const g = els.layerPoints;
  clearLayer(g);
  if (state.level.coordinateMode) return;

  for (const node of state.graph.nodes) {
    if (node.kind !== 'point') continue;
    if (state.replayStepLimit !== null && !node.given && node.stepId > state.replayStepLimit) {
      continue;
    }
    const val = state.evalMap[node.id];
    if (!val) continue;
    const isWobble = state.testEffect && state.testEffect.kind === 'wobble' && state.testEffect.nodeId === node.id;
    const holder = isWobble ? svgEl('g', { class: 'svg-wobble' }, g) : g;
    renderPointIcon(holder, node, val);
  }
}

function renderPreview() {
  const g = els.layerPreview;
  clearLayer(g);

  const cssPerWorld = getCssPerWorld();
  const aim = state.touchAim;

  // Coordinate hover / touch-aim preview
  if (state.level.coordinateMode) {
    if (!state.hoverSnap || state.hoverSnap.snapKind !== 'grid') {
      renderLoupe();
      return;
    }
    const { originX, originY } = state.level.grid;
    const s = state.hoverSnap;
    svgEl('line', { x1: s.x, y1: s.y, x2: s.x, y2: originY, stroke: 'rgba(231,182,84,0.45)', 'stroke-width': 1.2, 'stroke-dasharray': '4 3' }, g);
    svgEl('line', { x1: s.x, y1: s.y, x2: originX, y2: s.y, stroke: 'rgba(231,182,84,0.45)', 'stroke-width': 1.2, 'stroke-dasharray': '4 3' }, g);
    if (aim && !aim.cancelled) {
      const haloR = Math.max(38, Math.min(84, 38 / cssPerWorld));
      svgEl('circle', {
        cx: s.x, cy: s.y, r: haloR,
        fill: 'rgba(231, 182, 84, 0.12)',
        stroke: '#e7b654',
        'stroke-width': 2.6,
      }, g);
    }
    svgEl('circle', { cx: s.x, cy: s.y, r: 9, fill: 'rgba(231,182,84,0.2)', stroke: '#e7b654', 'stroke-width': 1.8 }, g);

    const isOccupied = state.level.phases.some((ph, pIdx) => {
      if (pIdx > state.coord.phaseIdx && !state.solvedInAttempt) return false;
      if (ph.givens.some((gv) => gv.gx === s.gx && gv.gy === s.gy)) return true;
      return ph.targets.some((t, i) => t.gx === s.gx && t.gy === s.gy && state.coord.found.has(`${ph.id}:${i}`));
    });
    if (!isOccupied && !aim) {
      const lx = s.gx > 5 ? s.x - 36 : s.x + 28;
      const ly = s.gy >= 3 ? s.y + 20 : s.y - 18;
      drawHaloText(g, lx, ly, `(${s.gx}, ${s.gy})`, { dark: true, size: 12, fill: '#ffe79e' });
    }
    renderLoupe();
    return;
  }

  // Highlight selected anchor for pending 2-step tool
  if (state.pending) {
    if (state.pending.role === 'line') {
      const lv = state.evalMap[state.pending.lineId];
      const seg = clipInfiniteLine(lv);
      if (seg) {
        svgEl('line', {
          x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2,
          stroke: '#e7b654', 'stroke-width': 4.5, opacity: 0.72,
        }, g);
      }
      if (state.hoverSnap && (state.hoverSnap.snapKind === 'point' || state.hoverSnap.snapKind === 'intersect')) {
        if (state.activeTool === 'reflect' && lv) {
          const rp = reflectPointAcrossLine(state.hoverSnap, lv);
          if (rp) {
            svgEl('line', { x1: state.hoverSnap.x, y1: state.hoverSnap.y, x2: rp.x, y2: rp.y, stroke: '#1d7c63', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }, g);
            svgEl('circle', { cx: rp.x, cy: rp.y, r: 6.5, fill: 'rgba(29,124,99,0.45)', stroke: '#fbf6eb', 'stroke-width': 1.5 }, g);
          }
        }
      }
    } else if (state.pending.snap) {
      const p1 = state.pending.snap;
      svgEl('circle', { cx: p1.x, cy: p1.y, r: 10, fill: 'rgba(231,182,84,0.28)', stroke: '#c58628', 'stroke-width': 2 }, g);

      if (state.hoverSnap) {
        const p2 = state.hoverSnap;
        if (state.activeTool === 'line' && dist(p1, p2) > 3) {
          const seg = clipInfiniteLine(makeLineFromPoints(p1, p2));
          if (seg) {
            svgEl('line', { x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2, stroke: '#c58628', 'stroke-width': 2, 'stroke-dasharray': '6 4' }, g);
          }
        } else if (state.activeTool === 'circle' && dist(p1, p2) > 3) {
          const r = p2.snapKind === 'sameRadius' ? p2.r : dist(p1, p2);
          svgEl('circle', {
            cx: p1.x, cy: p1.y, r,
            fill: 'none',
            stroke: p2.snapKind === 'sameRadius' ? '#1d7c63' : '#c58628',
            'stroke-width': p2.snapKind === 'sameRadius' ? 2.4 : 1.9,
            'stroke-dasharray': '6 4',
          }, g);
          if (p2.snapKind === 'sameRadius' && !aim) {
            drawHaloText(g, p2.x, p2.y - 16, '等距锁扣', { size: 11, fill: '#1d7c63' });
          }
        } else if (state.activeTool === 'perpBisector' && dist(p1, p2) > 3) {
          const mid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
          const dir = makeLineFromPoints(p1, p2);
          if (dir) {
            const seg = clipInfiniteLine({ x1: mid.x, y1: mid.y, dx: -dir.dy, dy: dir.dx });
            if (seg) {
              svgEl('line', { x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2, stroke: '#1d7c63', 'stroke-width': 2.2, 'stroke-dasharray': '6 4' }, g);
            }
          }
        }
      }
    }
  }

  // Live reflection / perpendicular preview when touching a line while a point is pending
  if (aim && !aim.cancelled && state.pending && state.pending.role === 'point' && aim.role === 'line' && aim.lineHit) {
    const lv = aim.lineHit.val;
    if (state.activeTool === 'reflect' && lv) {
      const rp = reflectPointAcrossLine(state.pending.snap, lv);
      if (rp) {
        svgEl('line', { x1: state.pending.snap.x, y1: state.pending.snap.y, x2: rp.x, y2: rp.y, stroke: '#1d7c63', 'stroke-width': 1.8, 'stroke-dasharray': '4 3' }, g);
        svgEl('circle', { cx: rp.x, cy: rp.y, r: 7, fill: 'rgba(29,124,99,0.5)', stroke: '#fbf6eb', 'stroke-width': 1.6 }, g);
      }
    } else if (state.activeTool === 'perpLine' && lv) {
      const dir = { x1: state.pending.snap.x, y1: state.pending.snap.y, dx: -lv.dy, dy: lv.dx };
      const seg = clipInfiniteLine(dir);
      if (seg) {
        svgEl('line', { x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2, stroke: '#1d7c63', 'stroke-width': 2.2, 'stroke-dasharray': '6 4' }, g);
      }
    }
  }

  // Touch finger-overflow halo & line target highlight
  if (aim && !aim.cancelled) {
    if (aim.role === 'line' && aim.lineHit && aim.lineHit.val) {
      const seg = clipInfiniteLine(aim.lineHit.val);
      if (seg) {
        svgEl('line', {
          x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2,
          stroke: '#e7b654', 'stroke-width': 5, opacity: 0.55,
        }, g);
      }
    } else if (aim.snap && ['point', 'intersect', 'sameRadius', 'onObject'].includes(aim.snap.snapKind)) {
      const s = aim.snap;
      const haloR = Math.max(38, Math.min(84, 38 / cssPerWorld));
      const isGold = s.snapKind === 'intersect';
      svgEl('circle', {
        cx: s.x, cy: s.y, r: haloR,
        fill: isGold ? 'rgba(231, 182, 84, 0.14)' : 'rgba(29, 124, 99, 0.12)',
        stroke: isGold ? '#e7b654' : '#1d7c63',
        'stroke-width': 2.6,
      }, g);
    }
  }

  // Hover snap reticle
  if (state.hoverSnap && state.activeTool !== 'drag') {
    const s = state.hoverSnap;
    if (s.snapKind === 'point' || s.snapKind === 'intersect' || s.snapKind === 'onObject') {
      svgEl('circle', {
        cx: s.x, cy: s.y,
        r: s.snapKind === 'onObject' ? 6.5 : 11,
        fill: 'none',
        stroke: s.snapKind === 'intersect' ? '#c58628' : '#1d7c63',
        'stroke-width': 2,
      }, g);
    }
  }

  renderLoupe();
}

function estimateBadgeWidth(text, fontSize) {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 127 ? 1.05 : 0.62;
  }
  return Math.max(fontSize * 4.2, units * fontSize + fontSize * 1.4);
}

function renderLoupe() {
  const g = els.layerLoupe;
  if (!g) return;
  clearLayer(g);

  const aim = state.touchAim;
  if (els.promptPill) {
    els.promptPill.classList.toggle('touch-hidden', Boolean(aim));
  }
  if (els.phaseChip) {
    els.phaseChip.classList.toggle('touch-hidden', Boolean(aim));
  }
  if (!aim) return;

  const cssPerWorld = getCssPerWorld();
  const Z = 2.15;
  const R = Math.max(72, Math.min(138, 56 / cssPerWorld));
  const fx = Math.max(0, Math.min(VIEWBOX.width, aim.worldX));
  const fy = Math.max(0, Math.min(VIEWBOX.height, aim.worldY));

  // Smart vertical / horizontal dodge so loupe never hides under the finger or clips off-screen
  const svgRect = els.svg.getBoundingClientRect();
  const topHeadroomWorld = Math.max(0, (svgRect.top - 10) / cssPerWorld);
  const minLy = R - Math.min(topHeadroomWorld, 95);
  const offsetY = R + Math.max(46, Math.min(105, 52 / cssPerWorld));

  let lx;
  let ly;
  if (fy - offsetY >= minLy) {
    lx = Math.max(R + 8, Math.min(VIEWBOX.width - R - 8, fx));
    ly = fy - offsetY;
  } else {
    const sideOffset = R + Math.max(58, Math.min(130, 62 / cssPerWorld));
    lx = fx < VIEWBOX.width * 0.5
      ? Math.min(VIEWBOX.width - R - 8, fx + sideOffset)
      : Math.max(R + 8, fx - sideOffset);
    ly = Math.max(minLy, Math.min(VIEWBOX.height - R - 10, fy + 16));
  }

  if (els.loupeClipCircle) {
    els.loupeClipCircle.setAttribute('cx', String(lx));
    els.loupeClipCircle.setAttribute('cy', String(ly));
    els.loupeClipCircle.setAttribute('r', String(R));
  }

  const locked = !aim.cancelled && (
    (aim.role === 'line' && Boolean(aim.lineHit)) ||
    (aim.snap && aim.snap.snapKind !== 'free')
  );
  const accentColor = aim.cancelled ? '#df6c5a' : locked ? '#e7b654' : '#34a0b2';
  const crossColor = aim.cancelled
    ? '#bf4e3a'
    : locked
      ? (aim.snap && aim.snap.snapKind === 'intersect' ? '#c58628' : '#1d7c63')
      : (state.level.coordinateMode ? '#e7b654' : '#1a334d');

  // Drop shadow base + outer dark rim
  const rimWidth = Math.max(3, Math.min(8, 3 / cssPerWorld));
  svgEl('circle', {
    cx: lx, cy: ly, r: R + rimWidth * 0.65,
    fill: state.level.coordinateMode ? '#142233' : '#1b2936',
    filter: 'url(#loupeShadow)',
  }, g);

  // Clipped 2.15× magnified scene mirror
  const clipped = svgEl('g', { 'clip-path': 'url(#loupeClip)' }, g);
  svgEl('circle', {
    cx: lx, cy: ly, r: R,
    fill: state.level.coordinateMode ? '#162333' : '#f4ead7',
  }, clipped);

  const useEl = svgEl('use', {
    transform: `translate(${lx}, ${ly}) scale(${Z}) translate(${-fx}, ${-fy})`,
  }, clipped);
  useEl.setAttribute('href', '#boardScene');
  useEl.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#boardScene');

  // Precision crosshair inside loupe projected onto locked target (clamped inside rim)
  let lockX = fx;
  let lockY = fy;
  if (!aim.cancelled) {
    if (aim.role === 'line' && aim.lineHit) {
      lockX = aim.lineHit.x;
      lockY = aim.lineHit.y;
    } else if (aim.snap) {
      lockX = aim.snap.x;
      lockY = aim.snap.y;
    }
  }
  let cx = lx + Z * (lockX - fx);
  let cy = ly + Z * (lockY - fy);
  const dx = cx - lx;
  const dy = cy - ly;
  const distC = Math.hypot(dx, dy);
  const maxCrossR = R - 18;
  if (distC > maxCrossR) {
    cx = lx + (dx / distC) * maxCrossR;
    cy = ly + (dy / distC) * maxCrossR;
  }

  const arm = Math.max(12, Math.min(26, 10 / cssPerWorld));
  const gap = Math.max(4, Math.min(8, 3.2 / cssPerWorld));
  const strokeW = Math.max(1.8, Math.min(4.2, 1.7 / cssPerWorld));
  svgEl('line', { x1: cx - arm, y1: cy, x2: cx - gap, y2: cy, stroke: crossColor, 'stroke-width': strokeW, 'stroke-linecap': 'round' }, clipped);
  svgEl('line', { x1: cx + gap, y1: cy, x2: cx + arm, y2: cy, stroke: crossColor, 'stroke-width': strokeW, 'stroke-linecap': 'round' }, clipped);
  svgEl('line', { x1: cx, y1: cy - arm, x2: cx, y2: cy - gap, stroke: crossColor, 'stroke-width': strokeW, 'stroke-linecap': 'round' }, clipped);
  svgEl('line', { x1: cx, y1: cy + gap, x2: cx, y2: cy + arm, stroke: crossColor, 'stroke-width': strokeW, 'stroke-linecap': 'round' }, clipped);
  svgEl('circle', { cx, cy, r: Math.max(2.5, strokeW * 0.9), fill: crossColor }, clipped);

  // Subtle brass bezel double ring
  svgEl('circle', {
    cx: lx, cy: ly, r: R + rimWidth * 0.45,
    fill: 'none', stroke: '#1b2936', 'stroke-width': rimWidth * 1.1,
  }, g);
  svgEl('circle', {
    cx: lx, cy: ly, r: R,
    fill: 'none', stroke: accentColor, 'stroke-width': rimWidth,
  }, g);

  // Crisp snap status pill anchored to bottom rim of loupe
  const badgeText = describeSnapBadge(aim);
  const badgeFont = Math.max(12.5, Math.min(26, 11.5 / cssPerWorld));
  const badgeW = estimateBadgeWidth(badgeText, badgeFont);
  const badgeH = badgeFont * 1.72;
  const bx = Math.max(6, Math.min(VIEWBOX.width - badgeW - 6, lx - badgeW * 0.5));
  const by = ly + R - badgeH * 0.36;

  svgEl('rect', {
    x: bx, y: by, width: badgeW, height: badgeH, rx: badgeH * 0.5,
    fill: aim.cancelled ? 'rgba(84, 30, 24, 0.95)' : 'rgba(18, 29, 41, 0.94)',
    stroke: accentColor,
    'stroke-width': Math.max(1.5, rimWidth * 0.5),
  }, g);
  const labelEl = svgEl('text', {
    x: bx + badgeW * 0.5,
    y: by + badgeH * 0.5,
    'text-anchor': 'middle',
    'dominant-baseline': 'central',
    fill: aim.cancelled ? '#ffd8d2' : '#f8f0df',
    'font-size': badgeFont,
    'font-weight': 700,
  }, g);
  labelEl.textContent = badgeText;
}

function renderLabels() {
  const g = els.layerLabels;
  clearLayer(g);
  if (state.level.coordinateMode) return;

  for (const node of state.graph.nodes) {
    if (!node.label) continue;
    const val = state.evalMap[node.id];
    if (!val) continue;

    if (node.kind === 'point') {
      const below = node.labelPos
        ? node.labelPos === 'below'
        : (node.role === 'village' || node.role === 'pedestal' || node.role === 'buoy');
      const dy = below ? 26 : -24;
      const text = node.sublabel ? `${node.label} ${node.sublabel}` : node.label;
      drawHaloText(g, val.x, val.y + dy, text, { size: 12.5, fill: '#1a334d' });
    } else if (node.kind === 'line' && node.given) {
      const seg = clipInfiniteLine(val, 0);
      if (seg) {
        const lx = Math.max(42, Math.min(VIEWBOX.width - 34, seg.x2 - 34));
        const ly = Math.max(30, Math.min(VIEWBOX.height - 28, seg.y2 - 18));
        drawHaloText(g, lx, ly, node.label, { size: 14, fill: '#1d6f7f' });
      }
    }
  }
}

function renderFeedback() {
  const g = els.layerFeedback;
  clearLayer(g);

  // Coordinate level miss X
  if (state.level.coordinateMode && state.coord.missMark) {
    const { originX, originY, unit } = state.level.grid;
    const x = originX + state.coord.missMark.gx * unit;
    const y = originY - state.coord.missMark.gy * unit;
    svgEl('path', {
      d: `M ${x - 7} ${y - 7} L ${x + 7} ${y + 7} M ${x + 7} ${y - 7} L ${x - 7} ${y + 7}`,
      stroke: '#df6c5a', 'stroke-width': 2.6, 'stroke-linecap': 'round',
    }, g);
    return;
  }

  const eff = state.testEffect;
  if (!eff || eff.kind !== 'candidateFail') return;
  const em = state.evalMap;

  if (eff.levelId === '3-1' && eff.sample) {
    svgEl('line', { x1: eff.sample.x, y1: eff.sample.y, x2: em.A.x, y2: em.A.y, stroke: '#bf4e3a', 'stroke-width': 2.2, 'stroke-dasharray': '5 3' }, g);
    svgEl('line', { x1: eff.sample.x, y1: eff.sample.y, x2: em.B.x, y2: em.B.y, stroke: '#bf4e3a', 'stroke-width': 2.2, 'stroke-dasharray': '5 3' }, g);
    svgEl('circle', { cx: eff.sample.x, cy: eff.sample.y, r: 6.5, fill: '#bf4e3a', stroke: '#fbf6eb', 'stroke-width': 1.5 }, g);
    drawHaloText(g, (eff.sample.x + em.A.x) * 0.5, (eff.sample.y + em.A.y) * 0.5 - 12, `${eff.dA}`, { size: 12, fill: '#a33928' });
    drawHaloText(g, (eff.sample.x + em.B.x) * 0.5, (eff.sample.y + em.B.y) * 0.5 - 12, `${eff.dB}`, { size: 12, fill: '#a33928' });
  } else if (eff.levelId === '3-2' && eff.sample && eff.radii) {
    for (const r of eff.radii) {
      svgEl('circle', { cx: eff.sample.x, cy: eff.sample.y, r, fill: 'none', stroke: 'rgba(191,78,58,0.42)', 'stroke-width': 1.6, 'stroke-dasharray': '5 4' }, g);
    }
    svgEl('circle', { cx: eff.sample.x, cy: eff.sample.y, r: 6.5, fill: '#bf4e3a', stroke: '#fbf6eb', 'stroke-width': 1.5 }, g);
  } else if (eff.levelId === '3-3' && eff.sample && eff.target) {
    svgEl('line', { x1: eff.sample.x, y1: eff.sample.y, x2: eff.target.x, y2: eff.target.y, stroke: '#bf4e3a', 'stroke-width': 2, 'stroke-dasharray': '4 3' }, g);
    svgEl('circle', { cx: eff.sample.x, cy: eff.sample.y, r: 6.5, fill: '#bf4e3a', stroke: '#fbf6eb', 'stroke-width': 1.5 }, g);
  } else if (eff.levelId === '3-6' && eff.sample) {
    svgEl('polyline', {
      points: `${em.A.x},${em.A.y} ${eff.sample.x},${eff.sample.y} ${em.B.x},${em.B.y}`,
      fill: 'none', stroke: '#bf4e3a', 'stroke-width': 2.6, 'stroke-dasharray': '6 4',
    }, g);
  }
}

function updateScoutHud() {
  if (!state.level.hasScoutSlider || !state.scoutActive) return;
  const opt = computeDrinkingHorseOptimal(state.evalMap);
  if (!opt) return;
  const m = state.evalMap.R1;
  const n = state.evalMap.R2;
  const q = {
    x: m.x + (n.x - m.x) * (0.1 + 0.8 * state.scoutT),
    y: m.y + (n.y - m.y) * (0.1 + 0.8 * state.scoutT),
  };
  const curLen = dist(opt.A, q) + dist(q, opt.B);
  const bestLen = dist(opt.A, opt.P) + dist(opt.P, opt.B);
  const ratio = Math.min(100, Math.max(20, (curLen / (bestLen * 1.45)) * 100));
  const diff = Math.round(curLen - bestLen);

  els.scoutLenText.textContent = `当前路程 ${Math.round(curLen)} 步`;
  els.scoutBestText.textContent = `理论最短 ${Math.round(bestLen)} 步`;
  els.scoutBarCur.style.width = `${ratio}%`;
  els.scoutBarCur.style.background = diff <= 2 ? '#2fb38f' : '#e7b654';
  els.scoutDiffText.textContent = diff <= 2 ? '几乎就是最短渡口！' : `多绕 ${diff} 步`;
}

// -------------------- Hint & Codex --------------------
function cycleHint() {
  const hints = state.level.hints || [];
  if (hints.length === 0) return;
  state.hintTier = state.hintTier >= hints.length ? 1 : state.hintTier + 1;
  playHint();
  els.hintTitle.textContent = `灵感提示 ${state.hintTier}/${hints.length}`;
  els.hintBody.textContent = hints[state.hintTier - 1];
  els.btnHintEnableGhost.style.display =
    state.level.ghostSteps && state.hintTier >= 2 && !state.ghostVisible ? 'block' : 'none';
  els.hintCard.classList.add('show');
  updateHeaderUI();
}

function openCodexModal() {
  els.codexGrid.innerHTML = '';
  for (const card of THEOREM_CODEX) {
    const unlocked =
      Boolean(state.progress.cleared[card.levelId]) ||
      (card.id === 'axial-symmetry' && Boolean(state.progress.cleared['3-3'])) ||
      (card.id === 'equilateral-horse' && Boolean(state.progress.cleared['3-5']));
    const el = document.createElement('article');
    el.className = `codex-card${unlocked ? '' : ' locked'}`;
    el.innerHTML = `
      <div class="codex-card-top">
        <h3>${card.title}</h3>
        <span class="codex-status">${unlocked ? '已掌握' : card.unlockHint}</span>
      </div>
      <div class="codex-diagram">${card.svg}</div>
      <p>${card.statement}</p>
      <p class="codex-intuition">${card.intuition}</p>
      <button class="codex-jump" type="button">前往关卡 ${card.levelId} →</button>
    `;
    el.querySelector('.codex-jump').addEventListener('click', () => {
      els.codexModal.classList.remove('open');
      loadLevel(card.levelId);
    });
    els.codexGrid.appendChild(el);
  }
  els.codexModal.classList.add('open');
}

// -------------------- Event Binding --------------------
function bindEvents() {
  els.svg.addEventListener('pointerdown', handlePointerDown);
  els.svg.addEventListener('pointermove', handlePointerMove);
  els.svg.addEventListener('pointerup', handlePointerUp);
  els.svg.addEventListener('pointercancel', handlePointerCancel);
  els.svg.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (state.pending) {
      state.pending = null;
      updatePrompt();
      renderPreview();
    }
  });
  els.svg.addEventListener('pointerleave', () => {
    if (state.touchAim) return;
    state.hoverSnap = null;
    renderPreview();
  });

  els.btnToggleSound.addEventListener('click', () => {
    const next = !isMuted();
    setMuted(next);
    state.progress.muted = next;
    saveProgress();
    updateHeaderUI();
  });

  els.btnOpenCodex.addEventListener('click', openCodexModal);
  els.btnCloseCodex.addEventListener('click', () => els.codexModal.classList.remove('open'));
  els.codexModal.addEventListener('click', (e) => {
    if (e.target === els.codexModal) els.codexModal.classList.remove('open');
  });

  els.btnGhostGuide.addEventListener('click', () => {
    state.ghostVisible = !state.ghostVisible;
    updateHeaderUI();
    renderGhost();
  });

  els.btnHintEnableGhost.addEventListener('click', () => {
    state.ghostVisible = true;
    els.btnHintEnableGhost.style.display = 'none';
    updateHeaderUI();
    renderGhost();
  });

  els.btnToggleScout.addEventListener('click', () => {
    state.scoutActive = !state.scoutActive;
    updateHeaderUI();
    renderCelebration();
    updateScoutHud();
  });

  els.scoutSlider.addEventListener('input', () => {
    state.scoutT = Number(els.scoutSlider.value) / 100;
    renderCelebration();
    updateScoutHud();
  });

  els.btnHint.addEventListener('click', cycleHint);
  els.btnCloseHint.addEventListener('click', () => {
    els.hintCard.classList.remove('show');
  });

  els.btnTestBuild.addEventListener('click', runWorldTest);

  els.btnUndo.addEventListener('click', () => {
    if (state.level.coordinateMode) return;
    stopReplay(false);
    if (undoStep(state.graph)) {
      playUndo();
      state.evalMap = evaluateGraph(state.graph);
      state.pending = null;
      const check = verifyWithPerturbations(state.graph, state.level);
      if (!check.solved) {
        state.solvedInAttempt = false;
        state.celebrationActive = false;
        els.draftingFrame.classList.remove('solved-glow');
      }
      updateHeaderUI();
      renderAll();
      updatePrompt();
    }
  });

  els.btnRedo.addEventListener('click', () => {
    if (state.level.coordinateMode) return;
    if (redoStep(state.graph)) {
      playPlacePoint();
      afterGraphMutated();
    }
  });

  els.btnReset.addEventListener('click', () => {
    clearTimers();
    if (state.level.coordinateMode) {
      state.coord.phaseIdx = 0;
      state.coord.found = new Set();
      state.coord.wrongClicks = 0;
      state.coord.missMark = null;
      state.solvedInAttempt = false;
      state.celebrationActive = false;
      els.draftingFrame.classList.remove('solved-glow');
    } else {
      resetPlayerObjects(state.graph);
      state.evalMap = evaluateGraph(state.graph);
      state.pending = null;
      state.solvedInAttempt = false;
      state.celebrationActive = false;
      state.testEffect = null;
      els.draftingFrame.classList.remove('solved-glow');
    }
    playUndo();
    updateHeaderUI();
    renderAll();
    updatePrompt();
  });

  els.btnReplay.addEventListener('click', playProofReplay);
  els.btnNextLevelQuick.addEventListener('click', () => {
    if (state.levelIdx < LEVELS.length - 1) loadLevel(state.levelIdx + 1);
  });

  // Victory Modal
  els.btnCloseVictory.addEventListener('click', closeVictoryModal);
  els.victoryModal.addEventListener('click', (e) => {
    if (e.target === els.victoryModal) closeVictoryModal();
  });
  els.btnVictoryReplay.addEventListener('click', playProofReplay);
  els.btnVictoryExplore.addEventListener('click', () => {
    closeVictoryModal();
    if (!state.level.coordinateMode) {
      selectTool('drag');
      showToast('已切换为【拖拽检验】，试着拖动任意地标观察图形联动！', 'info', 2800);
    }
  });
  els.btnVictoryNext.addEventListener('click', () => {
    closeVictoryModal();
    if (state.levelIdx < LEVELS.length - 1) {
      loadLevel(state.levelIdx + 1);
    } else {
      openCodexModal();
    }
  });

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'Escape') {
      state.pending = null;
      els.victoryModal.classList.remove('open');
      els.codexModal.classList.remove('open');
      updatePrompt();
      renderPreview();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) els.btnRedo.click();
      else els.btnUndo.click();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      els.btnRedo.click();
      return;
    }
    if (e.key.toLowerCase() === 'h') {
      cycleHint();
      return;
    }
    const toolMatch = TOOLS.find((t) => t.shortcut === e.key);
    if (toolMatch && isToolUnlockedForCurrentLevel(toolMatch.id)) {
      selectTool(toolMatch.id);
    }
  });
}

// -------------------- Boot --------------------
bindEvents();
loadLevel(0);

// Expose safe read-only handle for diagnostics / automated QA inspection
window.__SURVEYOR_DEBUG__ = {
  getState: () => ({
    levelId: state.level.id,
    activeTool: state.activeTool,
    steps: getStepCount(state.graph),
    solvedInAttempt: state.solvedInAttempt,
    unlockedTools: [...state.progress.unlockedTools],
    coordPhase: state.coord.phaseIdx,
    coordFound: state.coord.found.size,
    loupeVisible: Boolean(state.touchAim),
  }),
};
