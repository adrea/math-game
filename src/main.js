import {
  randPick,
  shuffle,
  normalizeTerms,
  formatBlockHTML,
  formatShieldHTML,
  FORMULA_FNS,
  cancelCommonFactorsInShield,
  getTierForWave,
  generateShieldForWave,
  buildCrossChallengeOptions
} from "./math-engine.js";
import {
  HAND_DRAW,
  MAX_HAND,
  MONSTERS,
  CARD_SIGILS,
  CARD_CATALOG,
  STARTER_DECK,
  REWARD_POOL,
  RELIC_CATALOG,
  RELIC_POOL,
  BOSS_RELIC_POOL,
  KIND_LABELS,
  RARITY_LABELS,
  CARD_PRICES,
  MAP_NODE_META,
  makeCardInst,
  getCardDef,
  calcEffectiveCardCost,
  calcEffectiveDmgPerFactor,
  calcEffectiveMonsterAtk,
  calcDamageToMonster as calcDamageToMonsterPure
} from "./catalog.js";
import {
  generateActMap,
  findMapNode as findMapNodeInMap,
  getAvailableNextNodeIds as getAvailableNextNodeIdsInMap
} from "./map.js";
import { Sound, BGM } from "./audio.js";

/* =========================================================
   游戏状态、存储、遗物与战斗结算封装
========================================================= */
const STORAGE_KEY = "algebra_shield_stats_v2";

function loadSavedStats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bestWave: 1, totalBroken: 0, totalBacklashes: 0 };
    const p = JSON.parse(raw);
    return {
      bestWave: Number(p.bestWave) || 1,
      totalBroken: Number(p.totalBroken) || 0,
      totalBacklashes: Number(p.totalBacklashes) || 0
    };
  } catch {
    return { bestWave: 1, totalBroken: 0, totalBacklashes: 0 };
  }
}

function saveStats() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      bestWave: state.bestWave,
      totalBroken: state.totalBroken,
      totalBacklashes: state.totalBacklashes
    }));
  } catch {}
}

function hasRelic(id) {
  return state.relics.includes(id);
}

function grantRelic(id) {
  if (!RELIC_CATALOG[id] || hasRelic(id)) return false;
  state.relics.push(id);
  if (id === "manaCore") state.maxEnergy += 1;
  return true;
}

function pickRandomRelics(count, pool = RELIC_POOL) {
  const avail = pool.filter((id) => !hasRelic(id));
  if (avail.length >= count) return shuffle(avail).slice(0, count);
  const fallback = RELIC_POOL.filter((id) => !hasRelic(id) && !avail.includes(id));
  return [...shuffle(avail), ...shuffle(fallback)].slice(0, count);
}

function getEffectiveCardCost(inst) {
  return calcEffectiveCardCost(inst, {
    hasZeroCatalyst: hasRelic("zeroCatalyst"),
    freeFormulaUsedThisTurn: state.freeFormulaUsedThisTurn
  });
}

function getEffectiveDmgPerFactor() {
  return calcEffectiveDmgPerFactor(state.dmgPerFactor, hasRelic("factorPrism"));
}

function findMapNode(nodeId) {
  return findMapNodeInMap(state.map, nodeId);
}

function getAvailableNextNodeIds() {
  return getAvailableNextNodeIdsInMap(state.map);
}

const saved = loadSavedStats();

const state = {
  wave: 1,
  act: 1,
  floor: 1,
  gold: 50,
  relics: [],
  freeFormulaUsedThisTurn: false,
  isEliteFight: false,
  isBossFight: false,
  map: null,
  mapRequireChoice: false,
  usedEvents: [],

  playerHp: 40,
  playerMaxHp: 40,
  playerBlock: 0,
  energy: 4,
  maxEnergy: 4,
  dmgPerFactor: 10,
  backlashDmg: 2,
  powers: { splitBlock: 0, splitDmg: 0 },
  turnSplits: 0,
  tutorUsedThisTurn: false,

  monster: MONSTERS[0],
  monsterName: "",
  monsterHp: 42,
  monsterMaxHp: 42,
  monsterBlock: 0,
  monsterVuln: 0,
  monsterWeak: 0,
  monsterStr: 0,
  monsterTurnIdx: 0,
  monsterStunned: false,

  shield: { numerator: [], denominator: [] },
  selectedBlockId: null,
  shieldBroken: false,
  gameOver: false,
  challengeMode: false,
  scrollOpen: false,
  history: [],
  cancelledBonus: 0,

  // 牌库构筑状态
  masterDeck: [],
  drawPile: [],
  hand: [],
  discardPile: [],
  exhaustPile: [],

  runShieldsBroken: 0,
  runBacklashes: 0,
  streak: 0,
  bestWave: saved.bestWave,
  totalBroken: saved.totalBroken,
  totalBacklashes: saved.totalBacklashes,
  restartConfirmTimer: null
};

let renderedBlockIds = new Set();

// Pointer 拖拽瞄准状态
const aim = {
  active: false, dragging: false, pointerId: null,
  cardUid: null, cardKind: null, cardEl: null, color: "#38bdf8",
  startX: 0, startY: 0, originX: 0, originY: 0,
  targetBlockId: null, targetEl: null, lockedMonster: false, lockedSelf: false
};

function getElCenter(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function getPlayerStaffPoint() {
  const r = document.getElementById("playerSpriteStage").getBoundingClientRect();
  return { x: r.left + r.width * 0.72, y: r.top + r.height * 0.36 };
}

function fireSpellBeam(fromPt, toPt, color = "#38bdf8") {
  const svg = document.getElementById("vfxLayer");
  const ns = "http://www.w3.org/2000/svg";
  const midX = (fromPt.x + toPt.x) / 2;
  const midY = Math.min(fromPt.y, toPt.y) - 36;
  const glow = document.createElementNS(ns, "path");
  glow.setAttribute("d", `M ${fromPt.x} ${fromPt.y} Q ${midX} ${midY} ${toPt.x} ${toPt.y}`);
  glow.setAttribute("stroke", color);
  glow.setAttribute("class", "beam-line");
  glow.style.filter = `drop-shadow(0 0 10px ${color})`;
  const core = document.createElementNS(ns, "path");
  core.setAttribute("d", `M ${fromPt.x} ${fromPt.y} Q ${midX} ${midY} ${toPt.x} ${toPt.y}`);
  core.setAttribute("stroke", "#ffffff");
  core.setAttribute("class", "beam-line");
  const ring = document.createElementNS(ns, "circle");
  ring.setAttribute("cx", String(toPt.x));
  ring.setAttribute("cy", String(toPt.y));
  ring.setAttribute("r", "12");
  ring.setAttribute("stroke", color);
  ring.setAttribute("class", "beam-impact");
  svg.appendChild(glow); svg.appendChild(core); svg.appendChild(ring);
  setTimeout(() => { glow.remove(); core.remove(); ring.remove(); }, 480);
}

function triggerShockwave() {
  const ring = document.getElementById("shockwaveRing");
  if (!ring) return;
  ring.classList.remove("burst"); void ring.offsetWidth; ring.classList.add("burst");
}

function playStageAnim(stageId, cls) {
  const el = document.getElementById(stageId);
  if (!el) return;
  el.classList.remove("lunge-right", "lunge-left", "hit-flash", "hurt-shake", "guard-flash");
  void el.offsetWidth; el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 460);
}

function spawnFloatingText(text, cls = "crit") {
  const arena = document.getElementById("arena");
  const el = document.createElement("div");
  el.className = `floating-text ${cls}`;
  el.textContent = text;
  arena.appendChild(el);
  el.addEventListener("animationend", () => el.remove());
}

function triggerBlockShake(blockId) {
  const domBlock = document.querySelector(`[data-block-id="${blockId}"]`);
  if (!domBlock) return;
  domBlock.classList.remove("shake"); void domBlock.offsetWidth; domBlock.classList.add("shake");
}

function setFeedback(type, text) {
  const el = document.getElementById("feedback");
  el.className = `feedback-toast ${type}`;
  el.textContent = text;
}

/* 数学结算辅助函数 */
function getCurrentIntent() {
  const intents = state.monster.intents;
  return intents[state.monsterTurnIdx % intents.length];
}

function getEffectiveMonsterAtk(baseDmg) {
  return calcEffectiveMonsterAtk(baseDmg, {
    wave: state.wave,
    monsterStr: state.monsterStr,
    monsterWeak: state.monsterWeak
  });
}

function calcDamageToMonster(rawDmg, { ignoreShield = false, isPiercing = false } = {}) {
  return calcDamageToMonsterPure(rawDmg, {
    shieldBroken: state.shieldBroken,
    monsterVuln: state.monsterVuln,
    ignoreShield,
    isPiercing
  });
}

function dealDamageToMonster(rawDmg, { ignoreShield = false, isPiercing = false, labelPrefix = "" } = {}) {
  const finalDmg = calcDamageToMonster(rawDmg, { ignoreShield, isPiercing });
  let remain = finalDmg;
  let blocked = 0;
  if (state.monsterBlock > 0) {
    blocked = Math.min(state.monsterBlock, remain);
    state.monsterBlock -= blocked;
    remain -= blocked;
  }
  state.monsterHp = Math.max(0, state.monsterHp - remain);
  if (remain > 0) {
    playStageAnim("monsterSpriteStage", "hit-flash");
    spawnFloatingText(`${labelPrefix}-${remain}`, "crit");
  } else {
    spawnFloatingText(`格挡 ${blocked}`, "enemyBlock");
  }
  return { finalDmg, hpLost: remain, blocked };
}

function dealDamageToPlayer(rawDmg, { bypassBlock = false } = {}) {
  let remain = rawDmg;
  let blocked = 0;
  if (!bypassBlock && state.playerBlock > 0) {
    blocked = Math.min(state.playerBlock, remain);
    state.playerBlock -= blocked;
    remain -= blocked;
  }
  state.playerHp = Math.max(0, state.playerHp - remain);
  if (remain > 0) {
    playStageAnim("playerSpriteStage", "hurt-shake");
    spawnFloatingText(`-${remain} HP`, "hurt");
  } else {
    Sound.shield();
    playStageAnim("playerSpriteStage", "guard-flash");
    spawnFloatingText(`格挡 ${blocked}`, "block");
  }
  return { hpLost: remain, blocked };
}

function gainPlayerBlock(amount) {
  if (amount <= 0) return;
  state.playerBlock += amount;
  Sound.shield();
  playStageAnim("playerSpriteStage", "guard-flash");
  spawnFloatingText(`+${amount} 🛡️`, "block");
}

/* =========================================================
   6. 牌库循环、抽牌与防卡关检索
========================================================= */
function initMasterDeck() {
  state.masterDeck = STARTER_DECK.map((id) => makeCardInst(id));
}

function drawOneCard() {
  if (state.hand.length >= MAX_HAND) return null;
  if (state.drawPile.length === 0) {
    if (state.discardPile.length === 0) return null;
    state.drawPile = shuffle(state.discardPile);
    state.discardPile = [];
  }
  const card = state.drawPile.pop();
  state.hand.push(card);
  return card;
}

function drawCards(count) {
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (drawOneCard()) drawn++;
  }
  if (drawn > 0) Sound.draw();
  return drawn;
}

function countCurrentFactors() {
  return state.shield.numerator.reduce((s, b) => s + b.power, 0) +
    state.shield.denominator.reduce((s, b) => s + b.power, 0) +
    state.cancelledBonus;
}

function findUsableFormulaKeys() {
  const blocks = [...state.shield.numerator, ...state.shield.denominator].filter((b) => !b.isIrreducible);
  const keys = [];
  for (const k of ["common", "diffSq", "perfSq", "cross"]) {
    if (blocks.some((b) => FORMULA_FNS[k](b).ok)) keys.push(k);
  }
  return keys;
}

function tutorUsableFormula(upgraded = false) {
  if (state.shieldBroken) {
    const d = drawCards(upgraded ? 2 : 1);
    return d > 0 ? `结界已碎，改为抽取 ${d} 张牌！` : "手牌已满或无牌可抽。";
  }
  const usableKeys = findUsableFormulaKeys();
  if (usableKeys.length === 0) {
    const d = drawCards(upgraded ? 2 : 1);
    return `未找到可用公式，抽取 ${d} 张牌。`;
  }
  const isMatch = (inst) => {
    const def = getCardDef(inst);
    return def && def.kind === "formula" && (def.formulaKey === "omni" || usableKeys.includes(def.formulaKey));
  };
  // 优先从抽牌堆、再从弃牌堆检索
  for (const [pile, label] of [[state.drawPile, "抽牌堆"], [state.discardPile, "弃牌堆"]]) {
    const idx = pile.findIndex(isMatch);
    if (idx !== -1 && state.hand.length < MAX_HAND) {
      const [found] = pile.splice(idx, 1);
      state.hand.push(found);
      if (upgraded) state.energy += 1;
      Sound.draw();
      return `从${label}检索到「${getCardDef(found).name}」${upgraded ? "并回复 1 法力" : ""}！`;
    }
  }
  // 若手牌已持有可用卡，改为抽牌
  if (state.hand.some(isMatch)) {
    const d = drawCards(upgraded ? 2 : 1);
    if (upgraded) state.energy += 1;
    return d > 0 ? `手牌已有可用公式，改为抽 ${d} 张牌${upgraded ? "并回复 1 法力" : ""}。` : "手牌已有可用公式。";
  }
  // 极端保底：玩家若删光了所需公式卡，临时构筑一张（消耗）防止死局
  if (state.hand.length < MAX_HAND) {
    const tempId = usableKeys[0];
    state.hand.push(makeCardInst(tempId, true));
    if (upgraded) state.energy += 1;
    Sound.draw();
    return `牌库缺少对应公式，已临时构筑「${CARD_CATALOG[tempId].name}」${upgraded ? "并回复 1 法力" : ""}！`;
  }
  return "手牌已满，无法继续检索。";
}

function consumeCardFromHand(inst) {
  const idx = state.hand.findIndex((c) => c.uid === inst.uid);
  if (idx === -1) return;
  state.hand.splice(idx, 1);
  const def = CARD_CATALOG[inst.id];
  if (def.exhaust || inst.temp) state.exhaustPile.push(inst);
  else state.discardPile.push(inst);
}

function resetShieldHistory() {
  state.cancelledBonus = 0;
  state.history = [{ html: formatShieldHTML(state.shield), cancelled: false }];
}

function getAllReducibleRefs() {
  const refs = [];
  for (const b of state.shield.numerator) if (!b.isIrreducible) refs.push(b.id);
  for (const b of state.shield.denominator) if (!b.isIrreducible) refs.push(b.id);
  return refs;
}

function autoSelectFirstReducible() {
  const refs = getAllReducibleRefs();
  state.selectedBlockId = refs.length > 0 ? refs[0] : null;
}

function cycleSelectedBlock() {
  if (state.gameOver || state.shieldBroken) return;
  const refs = getAllReducibleRefs();
  if (refs.length === 0) return;
  state.selectedBlockId = refs[(refs.indexOf(state.selectedBlockId) + 1) % refs.length];
  Sound.select(); render();
}

function findBlockRef(blockId) {
  let idx = state.shield.numerator.findIndex((b) => b.id === blockId);
  if (idx !== -1) return { list: state.shield.numerator, idx };
  idx = state.shield.denominator.findIndex((b) => b.id === blockId);
  if (idx !== -1) return { list: state.shield.denominator, idx };
  return null;
}

function cancelCommonFactors() {
  const cancelledCount = cancelCommonFactorsInShield(state.shield);
  if (cancelledCount > 0) state.cancelledBonus += cancelledCount;
  return cancelledCount;
}

/* =========================================================
   7. 战斗流程：开战 / 出牌 / 破盾 / 敌方行动
========================================================= */
function spawnEnemy(wave, opts = {}) {
  cancelAim();
  const nodeType = opts.nodeType || "battle";
  const act = opts.act || state.act || 1;
  state.wave = wave;
  state.isEliteFight = nodeType === "elite";
  state.isBossFight = nodeType === "boss";
  BGM.setMode(nodeType === "boss" || nodeType === "elite" ? "boss" : "battle");
  const progressRank = Math.max(wave, (act - 1) * 7 + state.floor);
  if (progressRank > state.bestWave) { state.bestWave = progressRank; saveStats(); }

  let m;
  if (nodeType === "boss") {
    m = MONSTERS[4];
  } else {
    m = MONSTERS[(wave - 1) % MONSTERS.length];
  }
  state.monster = m;

  if (nodeType === "boss") {
    state.monsterName = `【首领】${m.name} Lv.${wave}`;
    state.monsterMaxHp = 105 + (act - 1) * 35;
    state.monsterStr = act > 1 ? act - 1 : 0;
    state.monsterBlock = 0;
  } else if (nodeType === "elite") {
    state.monsterName = `【精英】${m.name} Lv.${wave}`;
    state.monsterMaxHp = Math.round((m.baseHp + (wave > 5 ? (wave - 5) * 18 : 0)) * 1.35);
    state.monsterStr = 1 + (act > 1 ? act - 1 : 0);
    state.monsterBlock = 6;
  } else {
    state.monsterName = `${m.name} Lv.${wave}`;
    state.monsterMaxHp = m.baseHp + (wave > 5 ? (wave - 5) * 18 : 0);
    state.monsterStr = act > 1 ? act - 1 : 0;
    state.monsterBlock = 0;
  }

  state.monsterHp = state.monsterMaxHp;
  state.monsterVuln = 0;
  state.monsterWeak = 0;
  state.monsterTurnIdx = 0;
  state.monsterStunned = false;

  state.playerBlock = hasRelic("primerLens") ? 4 : 0;
  state.powers = { splitBlock: 0, splitDmg: 0 };
  state.turnSplits = 0;
  state.tutorUsedThisTurn = false;
  state.freeFormulaUsedThisTurn = false;
  state.energy = state.maxEnergy;

  state.shield = generateShieldForWave(nodeType === "boss" ? Math.max(wave, 5) : wave);
  state.shieldBroken = false;
  renderedBlockIds = new Set();
  resetShieldHistory();
  autoSelectFirstReducible();

  // 重置牌堆（保留升级状态）并起手抽牌
  state.drawPile = shuffle(state.masterDeck.map((c) => makeCardInst(c.id, false, c.upgraded)));
  state.hand = [];
  state.discardPile = [];
  state.exhaustPile = [];
  const firstDraw = HAND_DRAW + (hasRelic("scholarQuill") ? 2 : 0);
  drawCards(firstDraw);

  const sel = document.getElementById("wavePreviewSelect");
  if (sel && wave >= 1 && wave <= 5) sel.value = String(wave);

  const tag = nodeType === "boss" ? "首领降临！" : (nodeType === "elite" ? "精英强敌（必掉遗物）！" : "");
  setFeedback("info", state.shield.denominator.length > 0
    ? `${tag}遭遇「${state.monsterName}」分式结界！拆解分子分母自动约分，注意防守敌方攻势！`
    : `${tag}遭遇「${state.monsterName}」！结界存在时攻击减半，破盾施加易伤，打断蓄力可眩晕！`);
  render();
}

function openChallengeModal(inst, def, targetBlock, result) {
  const modal = document.getElementById("challengeModal");
  document.getElementById("challengePrompt").innerHTML = `请为 <b>${formatBlockHTML(targetBlock)}</b> 选择正确的十字相乘分解结果：`;
  const grid = document.getElementById("challengeOptions");
  grid.innerHTML = "";
  for (const opt of buildCrossChallengeOptions(targetBlock, result)) {
    const btn = document.createElement("button");
    btn.className = "option-card math-opt";
    btn.innerHTML = opt.html;
    btn.addEventListener("click", () => {
      modal.classList.remove("open");
      if (opt.isCorrect) applySuccessfulSplit(inst, def, targetBlock.id, result);
      else applyBacklash(targetBlock.id, "选错了十字相乘因数组合！");
    });
    grid.appendChild(btn);
  }
  modal.classList.add("open");
}

function applyBacklash(blockId, reason) {
  Sound.backlash();
  state.energy = Math.max(0, state.energy - 1);
  state.streak = 0; state.runBacklashes += 1; state.totalBacklashes += 1;
  saveStats();
  if (hasRelic("calmMind")) {
    spawnFloatingText("冷静护符免疫HP", "block");
    setFeedback("err", `逻辑反噬（-1法力，冷静护符免除 HP 伤害）：${reason}`);
  } else {
    dealDamageToPlayer(state.backlashDmg, { bypassBlock: true });
    setFeedback("err", `逻辑反噬（-1法力, -${state.backlashDmg}HP）：${reason}`);
  }
  if (state.playerHp <= 0) { state.gameOver = true; showGameOver("玩家 HP 归零，挑战失败！"); }
  render();
  triggerBlockShake(blockId);
}

function applyFormulaExtras(def) {
  const extras = [];
  const up = Boolean(def.upgraded);
  if (def.id === "commonPlus") {
    const cnt = up ? 2 : 1;
    const drawn = drawCards(cnt);
    if (drawn > 0) extras.push(`抽 ${drawn} 张牌`);
  } else if (def.id === "diffBurst") {
    const d = dealDamageToMonster(up ? 10 : 6, { isPiercing: true });
    extras.push(`穿透 ${d.finalDmg} 伤`);
  } else if (def.id === "perfWall") {
    const blk = up ? 11 : 7;
    gainPlayerBlock(blk);
    extras.push(`格挡 +${blk}`);
  } else if (def.id === "crossMaster") {
    state.energy += 1;
    extras.push("回复 1 法力");
  } else if (def.id === "omni") {
    const d = dealDamageToMonster(up ? 9 : 6, { isPiercing: true });
    extras.push(`穿透 ${d.finalDmg} 伤`);
  }
  if (hasRelic("ironTheorem")) {
    gainPlayerBlock(2);
    extras.push("铁壁+2盾");
  }
  if (state.powers.splitBlock > 0) {
    gainPlayerBlock(state.powers.splitBlock);
    extras.push(`充能+${state.powers.splitBlock}盾`);
  }
  if (state.powers.splitDmg > 0 && state.monsterHp > 0) {
    const d = dealDamageToMonster(state.powers.splitDmg, { isPiercing: true });
    extras.push(`共鸣+${d.finalDmg}伤`);
  }
  return extras;
}

function applySuccessfulSplit(inst, def, blockId, result) {
  const ref = findBlockRef(blockId);
  if (!ref) return;
  const targetDom = document.querySelector(`[data-block-id="${blockId}"]`);
  const targetPt = targetDom ? getElCenter(targetDom) : getElCenter(document.getElementById("shieldAltar"));
  fireSpellBeam(getPlayerStaffPoint(), targetPt, def.color);

  const usedZeroRelic = hasRelic("zeroCatalyst") && def.kind === "formula" && !state.freeFormulaUsedThisTurn;
  const paidCost = getEffectiveCardCost(inst);
  state.energy = Math.max(0, state.energy - paidCost);
  if (usedZeroRelic) state.freeFormulaUsedThisTurn = true;

  consumeCardFromHand(inst);
  ref.list.splice(ref.idx, 1, ...result.blocks);
  state.turnSplits += 1;
  playStageAnim("playerSpriteStage", "lunge-right");

  const cancelled = cancelCommonFactors();
  state.history.push({ html: formatShieldHTML(state.shield), cancelled: cancelled > 0 });
  const extras = applyFormulaExtras(def);
  if (usedZeroRelic) extras.unshift("零费触媒");

  const perFactor = getEffectiveDmgPerFactor();
  if (cancelled > 0) {
    Sound.cancel();
    spawnFloatingText(`约分 +${cancelled * perFactor}`, "cancel");
  } else {
    Sound.split();
  }

  const allDone = state.shield.numerator.every((b) => b.isIrreducible) && state.shield.denominator.every((b) => b.isIrreducible);
  if (allDone && state.monsterHp > 0) {
    const factorCount = Math.max(1, countCurrentFactors());
    const rawDmg = perFactor * factorCount;
    const dmgRes = dealDamageToMonster(rawDmg, { ignoreShield: true });
    const vulnAdd = hasRelic("cancelAmplifier") ? 3 : 2;
    state.monsterVuln += vulnAdd;
    if (hasRelic("cancelAmplifier")) state.monsterWeak += 1;

    if (hasRelic("shatterVamp")) {
      const healAmt = Math.min(4, state.playerMaxHp - state.playerHp);
      state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 4);
      if (healAmt > 0) spawnFloatingText(`+${healAmt} HP 虹吸`, "cancel");
    }

    state.shieldBroken = true;
    state.selectedBlockId = null;
    state.streak += 1; state.runShieldsBroken += 1; state.totalBroken += 1;
    saveStats();

    const intent = getCurrentIntent();
    const interrupted = Boolean(intent && intent.charged);
    if (interrupted) state.monsterStunned = true;

    const altarPt = getElCenter(document.getElementById("shieldAltar"));
    const monsterPt = getElCenter(document.getElementById("monsterSpriteStage"));
    setTimeout(() => {
      triggerShockwave();
      fireSpellBeam(altarPt, monsterPt, "#fbbf24");
    }, 90);

    const ampNote = hasRelic("cancelAmplifier") ? `易伤${vulnAdd}+虚弱1` : `易伤${vulnAdd}`;
    if (state.monsterHp <= 0) {
      Sound.victory();
      setFeedback("ok", `⚡ 结界碎裂！暴击 ${dmgRes.finalDmg}（${factorCount} 因子），击败 ${state.monsterName}！`);
    } else {
      Sound.breakShield();
      setFeedback(
        "ok",
        interrupted
          ? `⚡ 蓄力打断！破盾 ${dmgRes.finalDmg} + ${ampNote} + 眩晕敌人！抓紧输出！`
          : `⚡ 破盾 ${dmgRes.finalDmg} + ${ampNote}！（敌人未眩晕，请格挡或爆发斩杀！）`
      );
    }
  } else if (state.monsterHp <= 0) {
    Sound.victory();
    setFeedback("ok", `⚡ 穿透击杀 ${state.monsterName}！`);
  } else {
    autoSelectFirstReducible();
    const tail = [cancelled > 0 ? `约去${cancelled}项` : "", ...extras].filter(Boolean).join(" · ");
    setFeedback("ok", `${result.msg}${tail ? `（${tail}）` : ""}`);
  }
  render();
}

function playCardInstance(uid, blockId = state.selectedBlockId) {
  if (state.gameOver || state.monsterHp <= 0) return;
  const inst = state.hand.find((c) => c.uid === uid);
  if (!inst) return;
  const def = getCardDef(inst);
  if (!def) return;
  const cost = getEffectiveCardCost(inst);
  if (state.energy < cost) {
    setFeedback("err", "法力不足！点击「结束回合」回复法力。");
    return;
  }

  if (def.kind === "formula") {
    if (state.shieldBroken) {
      setFeedback("info", "结界已碎裂，请使用攻击/防御/策略牌！");
      return;
    }
    const ref = findBlockRef(blockId);
    if (!ref) { setFeedback("err", "请先选中一个未最简的符文石碑。"); return; }
    const targetBlock = ref.list[ref.idx];
    if (targetBlock.isIrreducible) { setFeedback("info", "该符文已是最简形态。"); return; }

    let result;
    let resolvedKey = def.formulaKey;
    if (def.formulaKey === "omni") {
      for (const k of ["common", "diffSq", "perfSq", "cross"]) {
        const tryRes = FORMULA_FNS[k](targetBlock);
        if (tryRes.ok) { result = tryRes; resolvedKey = k; break; }
      }
      if (!result) result = { ok: false, reason: "该符文无法继续分解。" };
    } else {
      result = FORMULA_FNS[def.formulaKey](targetBlock);
    }
    if (!result.ok) { applyBacklash(targetBlock.id, result.reason); return; }
    if (state.challengeMode && resolvedKey === "cross") {
      openChallengeModal(inst, def, targetBlock, result);
      return;
    }
    applySuccessfulSplit(inst, def, targetBlock.id, result);
    return;
  }

  // 攻击 / 防御 / 策略 / 能力 / 噪点牌
  const up = Boolean(def.upgraded);
  state.energy -= cost;
  consumeCardFromHand(inst);

  if (def.kind === "attack") {
    const staffPt = getPlayerStaffPoint();
    const monsterPt = getElCenter(document.getElementById("monsterSpriteStage"));
    fireSpellBeam(staffPt, monsterPt, def.color);
    playStageAnim("playerSpriteStage", "lunge-right");
    Sound.hit();

    let msg = "";
    if (def.id === "bolt") {
      const r = dealDamageToMonster(up ? 9 : 6);
      msg = `${def.name}造成 ${r.finalDmg} 伤害${!state.shieldBroken ? "（结界减伤）" : ""}。`;
    } else if (def.id === "factorSlash") {
      const raw = (up ? 6 : 4) + countCurrentFactors() * (up ? 4 : 3);
      const r = dealDamageToMonster(raw);
      msg = `${def.name}造成 ${r.finalDmg} 伤害！`;
    } else if (def.id === "chainStrike") {
      const hits = 1 + state.turnSplits;
      const per = up ? 7 : 5;
      let total = 0;
      for (let h = 0; h < hits && state.monsterHp > 0; h++) {
        total += dealDamageToMonster(per).finalDmg;
      }
      msg = `${def.name} ${hits} 段共造成 ${total} 伤害！`;
    } else if (def.id === "verdict") {
      const base = up ? 18 : 14;
      const raw = state.shieldBroken ? base * 2 : base;
      const r = dealDamageToMonster(raw);
      msg = state.shieldBroken ? `${def.name}破盾双倍：${r.finalDmg} 伤害！` : `${def.name}造成 ${r.finalDmg} 伤害。`;
    }
    if (state.monsterHp <= 0) {
      Sound.victory();
      setFeedback("ok", `⚡ ${msg} 击败了 ${state.monsterName}！`);
    } else {
      setFeedback("ok", msg);
    }
  } else if (def.kind === "defense") {
    if (def.id === "barrier") {
      const blk = up ? 9 : 6;
      gainPlayerBlock(blk);
      setFeedback("ok", `获得 ${blk} 点格挡！`);
    } else if (def.id === "deflect") {
      const base = up ? 7 : 5;
      const bonus = state.turnSplits > 0 ? base : 0;
      gainPlayerBlock(base + bonus);
      setFeedback("ok", bonus ? `推导共振！获得 ${base + bonus} 点格挡！` : `获得 ${base} 点格挡。`);
    } else if (def.id === "weakenWard") {
      const blk = up ? 8 : 5;
      const wk = up ? 3 : 2;
      gainPlayerBlock(blk);
      state.monsterWeak += wk;
      setFeedback("ok", `获得 ${blk} 点格挡，敌人虚弱 ${wk} 回合（攻击 -25%）！`);
    } else if (def.id === "mirrorShield") {
      const blk = up ? 16 : 12;
      const dr = up ? 2 : 1;
      gainPlayerBlock(blk);
      drawCards(dr);
      setFeedback("ok", `获得 ${blk} 点格挡，抽 ${dr} 张牌！`);
    }
  } else if (def.kind === "tactic") {
    if (def.id === "tutor") {
      const info = tutorUsableFormula(up);
      setFeedback("ok", info);
    } else if (def.id === "accelerate") {
      const d = drawCards(up ? 3 : 2);
      const refunded = state.turnSplits > 0;
      if (refunded) state.energy += 1;
      setFeedback("ok", `${def.name}抽 ${d} 张牌${refunded ? "，并回复 1 法力" : ""}！`);
    }
  } else if (def.kind === "power") {
    Sound.shield();
    playStageAnim("playerSpriteStage", "guard-flash");
    if (def.id === "powerArmor") {
      const amt = up ? 5 : 3;
      state.powers.splitBlock += amt;
      spawnFloatingText("充能激活", "block");
      setFeedback("ok", `能力激活：本战每次拆解因式获得 +${amt} 格挡！`);
    } else if (def.id === "powerResonance") {
      const amt = up ? 6 : 4;
      state.powers.splitDmg += amt;
      spawnFloatingText("共鸣激活", "cancel");
      setFeedback("ok", `能力激活：本战每次拆解因式造成 ${amt} 穿透伤害！`);
    }
  } else if (def.kind === "curse") {
    Sound.cancel();
    setFeedback("info", "已净化并消耗 1 张「逻辑噪点」。");
  }

  render();
}

function endTurn() {
  if (state.gameOver || state.monsterHp <= 0) return;
  cancelAim();

  // 1. 结算留在手牌中的逻辑噪点
  const noiseCount = state.hand.filter((c) => c.id === "noise").length;
  if (noiseCount > 0) {
    Sound.backlash();
    dealDamageToPlayer(noiseCount * 2, { bypassBlock: true });
    if (state.playerHp <= 0) {
      state.gameOver = true;
      showGameOver(`被手牌中 ${noiseCount} 张「逻辑噪点」精神反噬击败！`);
      render(); return;
    }
  }

  // 2. 弃掉剩余手牌（临时卡直接消耗）
  while (state.hand.length > 0) {
    const c = state.hand.pop();
    if (c.temp) state.exhaustPile.push(c);
    else state.discardPile.push(c);
  }

  // 3. 敌方回合
  state.monsterBlock = 0;
  let logText = "";
  if (state.monsterStunned) {
    state.monsterStunned = false;
    logText = `${state.monsterName} 从蓄力打断中苏醒！`;
  } else {
    const intent = getCurrentIntent();
    if (intent.type === "attack") {
      const atk = getEffectiveMonsterAtk(intent.dmg);
      playStageAnim("monsterSpriteStage", "lunge-left");
      const r = dealDamageToPlayer(atk);
      if (r.hpLost > 0) Sound.backlash();
      logText = `${intent.label} ${atk}：${r.blocked ? `格挡${r.blocked}，` : ""}实损 ${r.hpLost} HP。`;
    } else if (intent.type === "multi") {
      const per = getEffectiveMonsterAtk(intent.dmg);
      playStageAnim("monsterSpriteStage", "lunge-left");
      let totalLost = 0, totalBlk = 0;
      for (let i = 0; i < intent.hits && state.playerHp > 0; i++) {
        const r = dealDamageToPlayer(per);
        totalLost += r.hpLost; totalBlk += r.blocked;
      }
      if (totalLost > 0) Sound.backlash();
      logText = `${intent.label} ${per}×${intent.hits}：${totalBlk ? `格挡${totalBlk}，` : ""}实损 ${totalLost} HP。`;
    } else if (intent.type === "curse") {
      const atk = getEffectiveMonsterAtk(intent.dmg);
      playStageAnim("monsterSpriteStage", "lunge-left");
      const r = dealDamageToPlayer(atk);
      for (let i = 0; i < intent.curses; i++) state.discardPile.push(makeCardInst("noise"));
      Sound.backlash();
      logText = `${intent.label} 实损 ${r.hpLost} HP，弃牌堆混入 ${intent.curses} 张「逻辑噪点」！`;
    } else if (intent.type === "guardAtk") {
      state.monsterBlock += intent.block;
      spawnFloatingText(`+${intent.block} 🛡️`, "enemyBlock");
      const atk = getEffectiveMonsterAtk(intent.dmg);
      playStageAnim("monsterSpriteStage", "lunge-left");
      const r = dealDamageToPlayer(atk);
      if (r.hpLost > 0) Sound.backlash();
      logText = `敌方获 ${intent.block} 护甲并攻击 ${atk}（实损 ${r.hpLost} HP）。`;
    } else if (intent.type === "buffGuard") {
      state.monsterBlock += intent.block;
      state.monsterStr += intent.str;
      spawnFloatingText(`+${intent.str} 力量`, "enemyBlock");
      Sound.shield();
      logText = `${intent.label}：敌方获 ${intent.block} 护甲、力量 +${intent.str}！`;
    }
  }

  if (state.playerHp <= 0) {
    state.gameOver = true;
    showGameOver(`被 ${state.monsterName} 击败！`);
    render(); return;
  }

  // 4. 状态递减 & 推进意图 & 重铸已碎结界
  if (state.monsterVuln > 0) state.monsterVuln -= 1;
  if (state.monsterWeak > 0) state.monsterWeak -= 1;
  state.monsterTurnIdx += 1;

  if (state.shieldBroken) {
    state.shieldBroken = false;
    state.shield = generateShieldForWave(state.isBossFight ? Math.max(state.wave, 5) : state.wave);
    renderedBlockIds = new Set();
    resetShieldHistory();
    autoSelectFirstReducible();
    logText += " 敌人重铸了新结界！";
  }

  // 5. 新回合开始
  state.playerBlock = 0;
  state.energy = state.maxEnergy;
  state.turnSplits = 0;
  state.tutorUsedThisTurn = false;
  state.freeFormulaUsedThisTurn = false;
  drawCards(HAND_DRAW);
  setFeedback(noiseCount > 0 ? "err" : "info", `${noiseCount > 0 ? `噪点扣 ${noiseCount * 2} HP！` : ""}${logText}`);
  render();
}

/* =========================================================
   8. 分支地图 / 战利品 / 营火 / 商店 / 奇遇事件 / 牌堆弹窗
========================================================= */
function renderMiniCardHTML(def, opts = {}) {
  const clsName = def.upgraded ? "mini-name upgraded-name" : "mini-name";
  return `
    <span class="card-cost-gem">${def.cost}</span>
    <span class="rarity-pill ${def.rarity}">${RARITY_LABELS[def.rarity]}</span>
    <div class="mini-art">${CARD_SIGILS[def.sigil]}</div>
    <div>
      <div class="${clsName}">${def.name}</div>
      <div class="mini-kind">${KIND_LABELS[def.kind]}</div>
    </div>
    <div class="mini-effect">${def.text}</div>
    ${opts.tag ? `<span class="upgrade-tag">${opts.tag}</span>` : ""}
  `;
}

/* ---------- 7 层 DAG 分支地图生成 ---------- */
function getCenterRelativeToBoard(el, board) {
  let x = el.offsetWidth / 2;
  let y = el.offsetHeight / 2;
  let cur = el;
  while (cur && cur !== board) {
    x += cur.offsetLeft;
    y += cur.offsetTop;
    cur = cur.offsetParent;
  }
  return { x, y };
}

function drawMapLines() {
  const board = document.getElementById("mapBoard");
  const svg = document.getElementById("mapLines");
  if (!board || !svg || !state.map) return;
  const w = board.clientWidth || board.scrollWidth;
  const h = board.clientHeight || board.scrollHeight;
  if (w === 0 || h === 0) return;

  svg.style.width = `${w}px`;
  svg.style.height = `${h}px`;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.innerHTML = "";
  const ns = "http://www.w3.org/2000/svg";
  const availSet = new Set(getAvailableNextNodeIds());

  for (const row of state.map.rows) {
    for (const node of row) {
      if (node.row === 0 && node.col !== 1) continue;
      const fromEl = board.querySelector(`[data-node-id="${node.id}"]`);
      if (!fromEl) continue;
      const { x: x1, y: y1 } = getCenterRelativeToBoard(fromEl, board);

      for (const nextId of node.next) {
        const toEl = board.querySelector(`[data-node-id="${nextId}"]`);
        if (!toEl) continue;
        const { x: x2, y: y2 } = getCenterRelativeToBoard(toEl, board);

        const toNode = findMapNode(nextId);
        const isWalked = node.visited && toNode && toNode.visited;
        const isNext = node.id === state.map.currentNodeId && availSet.has(nextId);

        const line = document.createElementNS(ns, "line");
        line.setAttribute("x1", x1.toFixed(1));
        line.setAttribute("y1", y1.toFixed(1));
        line.setAttribute("x2", x2.toFixed(1));
        line.setAttribute("y2", y2.toFixed(1));
        line.setAttribute("stroke-linecap", "round");
        if (isWalked) {
          line.setAttribute("stroke", "#fbbf24");
          line.setAttribute("stroke-width", "3.5");
          line.setAttribute("opacity", "0.95");
        } else if (isNext) {
          line.setAttribute("stroke", "#fde047");
          line.setAttribute("stroke-width", "3");
          line.setAttribute("stroke-dasharray", "7 6");
          line.setAttribute("opacity", "0.95");
        } else {
          line.setAttribute("stroke", "rgba(148,163,184,0.32)");
          line.setAttribute("stroke-width", "2");
          line.setAttribute("stroke-dasharray", "4 5");
        }
        svg.appendChild(line);
      }
    }
  }
}

function openMapModal(requireChoice = false) {
  if (!state.map) state.map = generateActMap(state.act);
  state.mapRequireChoice = requireChoice;
  if (requireChoice) BGM.setMode("calm");
  const modal = document.getElementById("mapModal");
  const closeBtn = document.getElementById("btnCloseMap");
  const board = document.getElementById("mapBoard");

  document.getElementById("mapTitle").textContent = `🗺️ 探索地图 · 第 ${state.act} 幕`;
  document.getElementById("mapDesc").textContent = requireChoice
    ? "请选择下一个高光节点继续冒险（自下而上前往首领）："
    : `当前位于第 ${state.floor}/7 层，金色虚线为战后可选前进方向：`;
  closeBtn.style.display = requireChoice ? "none" : "inline-block";

  // 保留 SVG 层，重建节点行
  const svg = document.getElementById("mapLines");
  board.innerHTML = "";
  board.appendChild(svg);

  const availSet = new Set(requireChoice ? getAvailableNextNodeIds() : []);
  for (const row of state.map.rows) {
    const rowEl = document.createElement("div");
    rowEl.className = "map-row";
    for (const node of row) {
      if (node.row === 0 && node.col !== 1) continue;
      const meta = MAP_NODE_META[node.type];
      const isCurrent = node.id === state.map.currentNodeId;
      const isAvail = availSet.has(node.id);

      const wrap = document.createElement("div");
      wrap.className = `map-node-wrap${isAvail ? " is-avail" : ""}${isCurrent ? " is-current" : ""}`;

      const btn = document.createElement("button");
      btn.className = `map-node type-${node.type}`;
      if (node.visited && !isCurrent) btn.classList.add("visited");
      if (isCurrent) btn.classList.add("current");
      if (isAvail) btn.classList.add("available");
      btn.dataset.nodeId = node.id;
      btn.disabled = !isAvail;
      btn.textContent = meta.icon;
      btn.title = isAvail ? `前往：${meta.label}` : `${meta.label}${isCurrent ? "（当前位置）" : node.visited ? "（已探索）" : ""}`;
      if (isAvail) {
        btn.addEventListener("click", () => enterMapNode(node));
      }

      const lbl = document.createElement("span");
      lbl.className = "map-node-label";
      lbl.textContent = isCurrent ? "📍当前" : meta.label;

      wrap.appendChild(btn);
      wrap.appendChild(lbl);
      rowEl.appendChild(wrap);
    }
    board.appendChild(rowEl);
  }

  modal.classList.add("open");
  requestAnimationFrame(() => drawMapLines());
}

function enterMapNode(node) {
  document.getElementById("mapModal").classList.remove("open");
  state.mapRequireChoice = false;
  node.visited = true;
  state.map.currentNodeId = node.id;
  state.floor = node.row + 1;

  const waveForNode = Math.min(5, Math.max(1, node.row + 1)) + (state.act - 1) * 2;
  const rank = (state.act - 1) * 7 + state.floor;
  if (rank > state.bestWave) { state.bestWave = rank; saveStats(); }

  Sound.select();
  if (node.type === "battle" || node.type === "elite" || node.type === "boss") {
    spawnEnemy(waveForNode, { nodeType: node.type, act: state.act });
  } else if (node.type === "campfire") {
    render();
    openCampfireModal();
  } else if (node.type === "shop") {
    render();
    openShopModal();
  } else if (node.type === "event") {
    render();
    openEventModal();
  }
}

function startNextAct() {
  document.getElementById("rewardModal").classList.remove("open");
  state.act += 1;
  state.floor = 1;
  state.playerHp = state.playerMaxHp;
  state.usedEvents = [];
  state.map = generateActMap(state.act);
  const startWave = 1 + (state.act - 1) * 2;
  spawnEnemy(startWave, { nodeType: "battle", act: state.act });
  setFeedback("ok", `踏入第 ${state.act} 幕！生命值已回满，敌人变得更加凶猛！`);
}

/* ---------- 战利品弹窗（金币 + 遗物 + 选牌构筑） ---------- */
function openRewardModal() {
  const modal = document.getElementById("rewardModal");
  const content = document.getElementById("rewardContent");
  const footer = document.getElementById("rewardFooter");
  content.innerHTML = "";
  footer.innerHTML = "";

  const baseGold = state.isBossFight ? 100 : (state.isEliteFight ? 55 : 30);
  const bonusGold = hasRelic("goldCompass") ? 20 : 0;
  const totalGold = baseGold + bonusGold;
  state.gold += totalGold;

  document.getElementById("rewardTitle").textContent = state.isBossFight
    ? `👑 第 ${state.act} 幕首领击败！`
    : (state.isEliteFight ? "💀 精英战利品" : "🏆 战斗战利品");
  document.getElementById("rewardDesc").textContent = state.isBossFight
    ? "领取首领遗物与卡牌奖励后，生命将回满并进入下一幕："
    : "领取战利品强化牌库，完成后前往地图选择下一站：";

  const goldBanner = document.createElement("div");
  goldBanner.className = "reward-gold-banner";
  goldBanner.textContent = `🪙 获得 ${totalGold} 金币${bonusGold ? `（含罗盘 +${bonusGold}）` : ""} · 当前 ${state.gold} 金币`;
  content.appendChild(goldBanner);

  // 精英必掉 1 遗物 / 首领 3 选 1 遗物
  if (state.isBossFight) {
    const picks = pickRandomRelics(3, BOSS_RELIC_POOL);
    if (picks.length > 0) {
      const box = document.createElement("div");
      box.className = "reward-relic-box";
      box.innerHTML = `<div class="reward-section-title">👑 选择 1 件首领遗物</div>`;
      const rGrid = document.createElement("div");
      rGrid.className = "relic-pick-grid";
      let relicClaimed = false;
      for (const rid of picks) {
        const rel = RELIC_CATALOG[rid];
        const btn = document.createElement("button");
        btn.className = "relic-card-btn";
        btn.innerHTML = `
          <div class="relic-card-icon">${rel.icon}</div>
          <div class="relic-card-meta">
            <div class="relic-card-name">${rel.name}</div>
            <div class="relic-card-desc">${rel.desc}</div>
          </div>`;
        btn.addEventListener("click", () => {
          if (relicClaimed) return;
          relicClaimed = true;
          grantRelic(rid);
          Sound.cancel();
          rGrid.querySelectorAll("button").forEach((b) => { b.disabled = true; });
          btn.classList.add("claimed");
          btn.querySelector(".relic-card-name").textContent = `✓ ${rel.name}`;
          render();
        });
        rGrid.appendChild(btn);
      }
      box.appendChild(rGrid);
      content.appendChild(box);
    }
  } else if (state.isEliteFight) {
    const picks = pickRandomRelics(1, RELIC_POOL);
    if (picks.length > 0) {
      const rel = RELIC_CATALOG[picks[0]];
      const box = document.createElement("div");
      box.className = "reward-relic-box";
      box.innerHTML = `<div class="reward-section-title">💎 精英掉落遗物（点击领取）</div>`;
      const btn = document.createElement("button");
      btn.className = "relic-card-btn";
      btn.innerHTML = `
        <div class="relic-card-icon">${rel.icon}</div>
        <div class="relic-card-meta">
          <div class="relic-card-name">${rel.name}</div>
          <div class="relic-card-desc">${rel.desc}</div>
        </div>`;
      btn.addEventListener("click", () => {
        grantRelic(rel.id);
        Sound.cancel();
        btn.disabled = true;
        btn.classList.add("claimed");
        btn.querySelector(".relic-card-name").textContent = `✓ 已领取：${rel.name}`;
        render();
      });
      box.appendChild(btn);
      content.appendChild(box);
    }
  }

  // 3 选 1 卡牌构筑
  const cardTitle = document.createElement("div");
  cardTitle.className = "reward-section-title";
  cardTitle.textContent = "🃏 卡牌构筑（3 选 1）";
  content.appendChild(cardTitle);

  const grid = document.createElement("div");
  grid.className = "draft-grid";
  let cardPool = shuffle(REWARD_POOL);
  if (state.isEliteFight || state.isBossFight) {
    const high = cardPool.filter((id) => CARD_CATALOG[id].rarity !== "common");
    const rest = cardPool.filter((id) => id !== high[0]);
    cardPool = [high[0], ...shuffle(rest)];
  }
  const cardPicks = cardPool.slice(0, 3);
  let cardChosen = false;

  for (const cid of cardPicks) {
    const def = getCardDef(cid, false);
    const btn = document.createElement("button");
    btn.className = "mini-card";
    btn.dataset.theme = def.theme;
    btn.innerHTML = renderMiniCardHTML(def);
    btn.addEventListener("click", () => {
      if (cardChosen) return;
      cardChosen = true;
      state.masterDeck.push(makeCardInst(cid));
      Sound.cancel();
      grid.querySelectorAll("button").forEach((b) => { b.disabled = true; b.style.opacity = "0.45"; });
      btn.style.opacity = "1";
      btn.style.borderColor = "#6ee7b7";
      render();
    });
    grid.appendChild(btn);
  }
  content.appendChild(grid);

  const proceedBtn = document.createElement("button");
  proceedBtn.className = "btn-next";
  if (state.isBossFight) {
    proceedBtn.textContent = `进入第 ${state.act + 1} 幕 →`;
    proceedBtn.addEventListener("click", startNextAct);
  } else {
    proceedBtn.textContent = "前往地图 →";
    proceedBtn.addEventListener("click", () => {
      modal.classList.remove("open");
      openMapModal(true);
    });
  }
  footer.appendChild(proceedBtn);

  render();
  modal.classList.add("open");
}

/* ---------- 营火整备（休整 / 锻造升级 / 精简牌库） ---------- */
function openCampfireModal() {
  BGM.setMode("calm");
  const modal = document.getElementById("rewardModal");
  document.getElementById("rewardTitle").textContent = "🔥 营火整备";
  document.getElementById("rewardDesc").textContent = "在温暖的奥术篝火旁选择一项整备行动：";
  const content = document.getElementById("rewardContent");
  const footer = document.getElementById("rewardFooter");
  content.innerHTML = "";
  footer.innerHTML = "";

  const healAmt = Math.max(14, Math.ceil(state.playerMaxHp * 0.35));
  const upgradableCount = state.masterDeck.filter((c) => !c.upgraded && CARD_CATALOG[c.id].upgrade).length;

  const grid = document.createElement("div");
  grid.className = "option-grid";
  const choices = [
    {
      title: "💚 营火休整",
      desc: `回复 ${healAmt} 点 HP（当前 ${state.playerHp}/${state.playerMaxHp}）。`,
      run: () => {
        state.playerHp = Math.min(state.playerMaxHp, state.playerHp + healAmt);
        Sound.shield();
        modal.classList.remove("open");
        render();
        openMapModal(true);
      }
    },
    {
      title: "⚒️ 锻造升级",
      desc: upgradableCount > 0 ? `选择 1 张卡牌永久升级为 + 版（共 ${upgradableCount} 张可升级）。` : "当前所有卡牌均已升级，改为回复 12 HP。",
      run: () => {
        modal.classList.remove("open");
        if (upgradableCount === 0) {
          state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 12);
          render();
          openMapModal(true);
          return;
        }
        openPileModal("upgrade", { onComplete: () => openMapModal(true) });
      }
    },
    {
      title: "✂️ 精简牌库",
      desc: state.masterDeck.length > 5 ? `移除 1 张卡牌（当前 ${state.masterDeck.length} 张），提升抽牌质量。` : "牌库已达最少 5 张，改为回复 10 HP。",
      run: () => {
        modal.classList.remove("open");
        if (state.masterDeck.length <= 5) {
          state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 10);
          render();
          openMapModal(true);
          return;
        }
        openPileModal("thin", { onComplete: () => openMapModal(true) });
      }
    }
  ];

  for (const ch of choices) {
    const btn = document.createElement("button");
    btn.className = "option-card";
    btn.innerHTML = `<span class="opt-title">${ch.title}</span><span class="opt-desc">${ch.desc}</span>`;
    btn.addEventListener("click", ch.run);
    grid.appendChild(btn);
  }
  content.appendChild(grid);
  modal.classList.add("open");
}

/* ---------- 奥术商店 ---------- */
let currentShop = null;

function openShopModal() {
  BGM.setMode("calm");
  const cardIds = shuffle(REWARD_POOL).slice(0, 4);
  const relicIds = pickRandomRelics(2, RELIC_POOL);
  currentShop = {
    cards: cardIds.map((id) => ({ id, price: CARD_PRICES[CARD_CATALOG[id].rarity] || 55, sold: false })),
    relics: relicIds.map((id, i) => ({ id, price: i === 0 ? 115 : 135, sold: false })),
    removeUsed: false,
    upgradeUsed: false
  };
  renderShopModal();
  document.getElementById("shopModal").classList.add("open");
}

function renderShopModal() {
  document.getElementById("shopGoldBadge").textContent = `🪙 ${state.gold}`;
  const container = document.getElementById("shopContent");
  container.innerHTML = "";

  // 卡牌区
  const cardSec = document.createElement("div");
  cardSec.className = "shop-section";
  cardSec.innerHTML = `<div class="reward-section-title">🃏 奥术卡牌</div>`;
  const cGrid = document.createElement("div");
  cGrid.className = "shop-grid";
  for (const item of currentShop.cards) {
    const def = getCardDef(item.id, false);
    const wrap = document.createElement("div");
    wrap.className = "shop-item";
    const cardEl = document.createElement("div");
    cardEl.className = "mini-card readonly";
    cardEl.dataset.theme = def.theme;
    cardEl.innerHTML = renderMiniCardHTML(def);
    if (item.sold) cardEl.style.opacity = "0.4";

    const buyBtn = document.createElement("button");
    buyBtn.className = `shop-price-btn${item.sold ? " sold" : ""}`;
    buyBtn.disabled = item.sold || state.gold < item.price;
    buyBtn.textContent = item.sold ? "✓ 已购买" : `🪙 ${item.price} 购买`;
    buyBtn.addEventListener("click", () => {
      if (item.sold || state.gold < item.price) return;
      state.gold -= item.price;
      state.masterDeck.push(makeCardInst(item.id));
      item.sold = true;
      Sound.cancel();
      render();
      renderShopModal();
    });
    wrap.appendChild(cardEl);
    wrap.appendChild(buyBtn);
    cGrid.appendChild(wrap);
  }
  cardSec.appendChild(cGrid);
  container.appendChild(cardSec);

  // 遗物区
  if (currentShop.relics.length > 0) {
    const relSec = document.createElement("div");
    relSec.className = "shop-section";
    relSec.innerHTML = `<div class="reward-section-title">💎 稀有遗物</div>`;
    const rGrid = document.createElement("div");
    rGrid.className = "relic-pick-grid";
    for (const item of currentShop.relics) {
      const rel = RELIC_CATALOG[item.id];
      const btn = document.createElement("button");
      btn.className = `relic-card-btn${item.sold ? " claimed" : ""}`;
      btn.disabled = item.sold || state.gold < item.price;
      btn.innerHTML = `
        <div class="relic-card-icon">${rel.icon}</div>
        <div class="relic-card-meta">
          <div class="relic-card-name">${item.sold ? `✓ ${rel.name}` : `${rel.name} · 🪙${item.price}`}</div>
          <div class="relic-card-desc">${rel.desc}</div>
        </div>`;
      btn.addEventListener("click", () => {
        if (item.sold || state.gold < item.price) return;
        state.gold -= item.price;
        grantRelic(item.id);
        item.sold = true;
        Sound.cancel();
        render();
        renderShopModal();
      });
      rGrid.appendChild(btn);
    }
    relSec.appendChild(rGrid);
    container.appendChild(relSec);
  }

  // 服务区
  const svcSec = document.createElement("div");
  svcSec.className = "shop-section";
  svcSec.innerHTML = `<div class="reward-section-title">🛠️ 行商服务（每项限 1 次）</div>`;
  const sGrid = document.createElement("div");
  sGrid.className = "shop-services";

  const canRemove = !currentShop.removeUsed && state.masterDeck.length > 5 && state.gold >= 50;
  const rmBtn = document.createElement("button");
  rmBtn.className = "option-card";
  rmBtn.disabled = !canRemove;
  rmBtn.innerHTML = `<span class="opt-title">✂️ 删牌服务 · ${currentShop.removeUsed ? "已使用" : "🪙 50"}</span><span class="opt-desc">移除牌库中 1 张卡牌（当前 ${state.masterDeck.length} 张，最少 5 张）。</span>`;
  rmBtn.addEventListener("click", () => {
    if (!canRemove) return;
    document.getElementById("shopModal").classList.remove("open");
    openPileModal("thin", {
      skipLabel: "取消返回商店",
      onComplete: () => {
        state.gold -= 50;
        currentShop.removeUsed = true;
        render();
        renderShopModal();
        document.getElementById("shopModal").classList.add("open");
      },
      onCancel: () => {
        document.getElementById("shopModal").classList.add("open");
      }
    });
  });

  const upgradableCount = state.masterDeck.filter((c) => !c.upgraded && CARD_CATALOG[c.id].upgrade).length;
  const canUp = !currentShop.upgradeUsed && upgradableCount > 0 && state.gold >= 55;
  const upBtn = document.createElement("button");
  upBtn.className = "option-card";
  upBtn.disabled = !canUp;
  upBtn.innerHTML = `<span class="opt-title">⚒️ 锻造升级 · ${currentShop.upgradeUsed ? "已使用" : "🪙 55"}</span><span class="opt-desc">将牌库中 1 张卡牌永久升级为 + 版（可升级 ${upgradableCount} 张）。</span>`;
  upBtn.addEventListener("click", () => {
    if (!canUp) return;
    document.getElementById("shopModal").classList.remove("open");
    openPileModal("upgrade", {
      skipLabel: "取消返回商店",
      onComplete: () => {
        state.gold -= 55;
        currentShop.upgradeUsed = true;
        render();
        renderShopModal();
        document.getElementById("shopModal").classList.add("open");
      },
      onCancel: () => {
        document.getElementById("shopModal").classList.add("open");
      }
    });
  });

  sGrid.appendChild(rmBtn);
  sGrid.appendChild(upBtn);
  svcSec.appendChild(sGrid);
  container.appendChild(svcSec);
}

/* ---------- 5 个数学主题奇遇事件 ---------- */
const EVENT_CATALOG = [
  {
    id: "eulerShrine",
    title: "✨ 欧拉祭坛",
    story: "古老石碑上刻着 e^(iπ) + 1 = 0 的鎏金等式。祭坛散发出静谧的共鸣，愿意赐予你一次数学的恩典。",
    choices: [
      {
        title: "⚒️ 献祭 6 HP，锻造 1 张卡牌",
        desc: "将牌库中 1 张卡牌升级为 + 版。",
        run: () => {
          state.playerHp = Math.max(1, state.playerHp - 6);
          const upAvail = state.masterDeck.some((c) => !c.upgraded && CARD_CATALOG[c.id].upgrade);
          if (!upAvail) {
            state.gold += 40;
            return "所有卡牌均已升级，祭坛改赐 40 金币。";
          }
          return { pileMode: "upgrade", msg: "已完成祭坛锻造！" };
        }
      },
      {
        title: "💚 静心冥想，回复 12 HP",
        desc: "稳妥恢复生命值。",
        run: () => {
          state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 12);
          return `你在祭坛旁冥想片刻，回复了 12 点 HP（${state.playerHp}/${state.playerMaxHp}）。`;
        }
      }
    ]
  },
  {
    id: "tatteredGrimoire",
    title: "📖 破损的代数手稿",
    story: "你在遗迹角落发现一本残缺的手稿，夹层中藏着一枚闪光的公式符文与几枚古金币。",
    choices: [
      {
        title: "📜 收录「万能解构」",
        desc: "获得稀有公式卡「万能解构」，但受到 5 点反噬伤。",
        run: () => {
          state.masterDeck.push(makeCardInst("omni"));
          state.playerHp = Math.max(1, state.playerHp - 5);
          return "成功收录稀有卡「万能解构」（损失 5 HP）。";
        }
      },
      {
        title: "🪙 售卖手稿残页",
        desc: "安全获得 55 金币。",
        run: () => {
          state.gold += 55;
          return `行商慷慨收走了手稿，你获得了 55 金币（当前 ${state.gold}）。`;
        }
      }
    ]
  },
  {
    id: "abacusMerchant",
    title: "🧮 神秘算盘匠",
    story: "一位盲眼匠人拨动着黑曜石算盘：「黄金能买来力量，也能换取遗忘。你想交易什么？」",
    choices: [
      {
        title: "💎 花费 60 金币获取随机遗物",
        desc: "若金币不足则改获 35 金币。",
        run: () => {
          if (state.gold < 60) {
            state.gold += 35;
            return "你囊中羞涩，匠人反而怜悯地赠予了你 35 金币。";
          }
          const r = pickRandomRelics(1, RELIC_POOL);
          if (r.length === 0) return "你已集齐所有遗物！";
          state.gold -= 60;
          grantRelic(r[0]);
          return `花费 60 金币，获得遗物「${RELIC_CATALOG[r[0]].icon} ${RELIC_CATALOG[r[0]].name}」！`;
        }
      },
      {
        title: "✂️ 免费移除 1 张卡牌",
        desc: "精简你的构筑（最少保留 5 张）。",
        run: () => {
          if (state.masterDeck.length <= 5) return "你的牌库已精简至 5 张，无法再移除。";
          return { pileMode: "thin", msg: "已完成牌库精简！" };
        }
      }
    ]
  },
  {
    id: "goldenRatioFountain",
    title: "🌊 黄金比例之泉",
    story: "泉水按 φ = 1.618 的螺旋不断涌动，饮下它既可能重塑体魄，也可能凝聚魔力。",
    choices: [
      {
        title: "❤️ 饮用生命之泉",
        desc: "生命上限 +8 并回复 10 HP。",
        run: () => {
          state.playerMaxHp += 8;
          state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 10);
          return `生命上限提升至 ${state.playerMaxHp}，当前 HP ${state.playerHp}！`;
        }
      },
      {
        title: "🗡️ 淬炼破盾铭文",
        desc: "永久每因子破盾伤害 +3。",
        run: () => {
          state.dmgPerFactor += 3;
          return `破盾伤害系数提升为 ${getEffectiveDmgPerFactor()} / 因子！`;
        }
      }
    ]
  },
  {
    id: "paradoxMirror",
    title: "🪞 悖论之镜",
    story: "镜中的你低声说道：「若你敢打破多余的幻想，我将为你升级最珍贵的推导。」",
    choices: [
      {
        title: "🎲 获赠 1 张稀有卡牌",
        desc: "随机获得 1 张稀有卡牌并塞入 1 张「逻辑噪点」。",
        run: () => {
          const rares = REWARD_POOL.filter((id) => CARD_CATALOG[id].rarity === "rare");
          const pick = randPick(rares);
          state.masterDeck.push(makeCardInst(pick));
          state.masterDeck.push(makeCardInst("noise"));
          return `获得稀有卡「${CARD_CATALOG[pick].name}」，但牌库混入了 1 张「逻辑噪点」！`;
        }
      },
      {
        title: "✨ 随机升级 1 张基础牌并回 6 HP",
        desc: "稳健提升下限。",
        run: () => {
          const avail = state.masterDeck.filter((c) => !c.upgraded && CARD_CATALOG[c.id].upgrade);
          state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 6);
          if (avail.length > 0) {
            const chosen = randPick(avail);
            chosen.upgraded = true;
            return `随机升级了「${getCardDef(chosen).name}」，并回复 6 点 HP！`;
          }
          return "牌库已全部升级，回复了 6 点 HP。";
        }
      }
    ]
  }
];

function openEventModal() {
  BGM.setMode("calm");
  const avail = EVENT_CATALOG.filter((ev) => !state.usedEvents.includes(ev.id));
  const ev = randPick(avail.length > 0 ? avail : EVENT_CATALOG);
  state.usedEvents.push(ev.id);

  const modal = document.getElementById("eventModal");
  document.getElementById("eventTitle").textContent = ev.title;
  document.getElementById("eventStory").textContent = ev.story;
  const choicesEl = document.getElementById("eventChoices");
  const footerEl = document.getElementById("eventFooter");
  choicesEl.innerHTML = "";
  footerEl.innerHTML = "";

  const grid = document.createElement("div");
  grid.className = "option-grid";
  for (const ch of ev.choices) {
    const btn = document.createElement("button");
    btn.className = "option-card";
    btn.innerHTML = `<span class="opt-title">${ch.title}</span><span class="opt-desc">${ch.desc}</span>`;
    btn.addEventListener("click", () => {
      const res = ch.run();
      Sound.cancel();
      render();
      if (res && typeof res === "object" && res.pileMode) {
        modal.classList.remove("open");
        openPileModal(res.pileMode, {
          onComplete: () => openMapModal(true),
          onCancel: () => openMapModal(true)
        });
        return;
      }
      choicesEl.innerHTML = `<div class="event-result">${res}</div>`;
      footerEl.innerHTML = "";
      const goBtn = document.createElement("button");
      goBtn.className = "btn-next";
      goBtn.textContent = "前往地图 →";
      goBtn.addEventListener("click", () => {
        modal.classList.remove("open");
        openMapModal(true);
      });
      footerEl.appendChild(goBtn);
    });
    grid.appendChild(btn);
  }
  choicesEl.appendChild(grid);
  modal.classList.add("open");
}

/* ---------- 牌堆查看 / 删牌 / 升级弹窗 ---------- */
function openPileModal(mode, opts = {}) {
  const modal = document.getElementById("pileModal");
  const title = document.getElementById("pileTitle");
  const desc = document.getElementById("pileDesc");
  const grid = document.getElementById("pileGrid");
  const closeBtn = document.getElementById("btnClosePile");
  grid.innerHTML = "";

  let cards = [];
  const isThin = mode === "thin";
  const isUpgrade = mode === "upgrade";
  const isInteractive = isThin || isUpgrade;

  if (mode === "deck") {
    title.textContent = `📚 完整牌库（${state.masterDeck.length} 张）`;
    desc.textContent = "你当前的构筑牌库（绿名带 + 号为已升级卡牌）：";
    cards = [...state.masterDeck];
  } else if (mode === "draw") {
    title.textContent = `🎴 抽牌堆（${state.drawPile.length} 张）`;
    desc.textContent = "按类型排序显示（不泄露抽牌顺序）：";
    cards = [...state.drawPile].sort((a, b) => CARD_CATALOG[a.id].kind.localeCompare(CARD_CATALOG[b.id].kind) || a.id.localeCompare(b.id));
  } else if (mode === "discard") {
    title.textContent = `🗂️ 弃牌堆（${state.discardPile.length} 张）`;
    desc.textContent = "抽牌堆抽空后将自动洗回：";
    cards = [...state.discardPile];
  } else if (mode === "exhaust") {
    title.textContent = `🔥 消耗堆（${state.exhaustPile.length} 张）`;
    desc.textContent = "本场战斗已消耗/净化的卡牌：";
    cards = [...state.exhaustPile];
  } else if (isThin) {
    title.textContent = "✂️ 精简牌库：点击移除 1 张卡牌";
    desc.textContent = "移除低效卡可以更快抽到核心公式与爆发卡：";
    cards = [...state.masterDeck];
  } else if (isUpgrade) {
    title.textContent = "⚒️ 锻造升级：点击选择 1 张卡牌升级";
    desc.textContent = "以下展示升级后的 + 版效果：";
    cards = state.masterDeck.filter((c) => !c.upgraded && CARD_CATALOG[c.id].upgrade);
  }

  closeBtn.textContent = isInteractive ? (opts.skipLabel || "跳过 →") : "关闭";
  closeBtn.onclick = () => {
    modal.classList.remove("open");
    if (isInteractive) {
      if (opts.onCancel) opts.onCancel();
      else if (opts.onComplete) opts.onComplete();
    }
  };

  if (cards.length === 0) {
    grid.innerHTML = `<p style="grid-column:1/-1;text-align:center;">空空如也</p>`;
  } else {
    for (const inst of cards) {
      const def = isUpgrade ? getCardDef(inst.id, true) : getCardDef(inst);
      const el = document.createElement(isInteractive ? "button" : "div");
      el.className = `mini-card${isInteractive ? "" : " readonly"}${def.upgraded ? " upgraded" : ""}`;
      el.dataset.theme = def.theme;
      el.innerHTML = renderMiniCardHTML(def, { tag: isUpgrade ? "预览+" : (def.upgraded ? "+" : "") });
      if (isThin) {
        el.addEventListener("click", () => {
          const idx = state.masterDeck.findIndex((c) => c.uid === inst.uid);
          if (idx !== -1) state.masterDeck.splice(idx, 1);
          modal.classList.remove("open");
          Sound.cancel();
          render();
          if (opts.onComplete) opts.onComplete();
        });
      } else if (isUpgrade) {
        el.addEventListener("click", () => {
          const target = state.masterDeck.find((c) => c.uid === inst.uid);
          if (target) target.upgraded = true;
          modal.classList.remove("open");
          Sound.cancel();
          render();
          if (opts.onComplete) opts.onComplete();
        });
      }
      grid.appendChild(el);
    }
  }
  modal.classList.add("open");
}

function showGameOver(reason) {
  document.getElementById("gameOverReason").textContent = reason;
  const totalAttempts = state.runShieldsBroken + state.runBacklashes;
  const acc = totalAttempts > 0 ? Math.round((state.runShieldsBroken / totalAttempts) * 100) : 0;
  const upgradedCnt = state.masterDeck.filter((c) => c.upgraded).length;
  document.getElementById("gameOverStats").innerHTML = `
    <div class="stat-tile"><div class="stat-val">第 ${state.act} 幕 · ${state.floor} 层</div><div class="stat-lbl">本次抵达（最高记录 ${state.bestWave}）</div></div>
    <div class="stat-tile"><div class="stat-val">${state.masterDeck.length} 张 (${upgradedCnt}+)</div><div class="stat-lbl">最终牌库与升级数</div></div>
    <div class="stat-tile"><div class="stat-val">${state.relics.length} 件</div><div class="stat-lbl">收集遗物数量</div></div>
    <div class="stat-tile"><div class="stat-val">${acc}%</div><div class="stat-lbl">破盾稳定率</div></div>
  `;
  document.getElementById("gameOverModal").classList.add("open");
}

function restartGame() {
  cancelAim();
  state.act = 1; state.floor = 1; state.gold = 50;
  state.relics = []; state.usedEvents = [];
  state.freeFormulaUsedThisTurn = false;
  state.mapRequireChoice = false;
  state.playerMaxHp = 40; state.playerHp = 40; state.maxEnergy = 4;
  state.dmgPerFactor = 10; state.backlashDmg = 2; state.gameOver = false;
  state.runShieldsBroken = 0; state.runBacklashes = 0; state.streak = 0;
  grantRelic("primerLens");
  initMasterDeck();
  state.map = generateActMap(1);
  ["gameOverModal", "rewardModal", "pileModal", "challengeModal", "mapModal", "shopModal", "eventModal"]
    .forEach((id) => document.getElementById(id).classList.remove("open"));
  spawnEnemy(1, { nodeType: "battle", act: 1 });
}

/* =========================================================
   9. Pointer 拖拽瞄准（公式→符文 / 攻击→敌人 / 其他→上划）
========================================================= */
function updateAimArrow(endX, endY, locked) {
  const path = document.getElementById("aimPath");
  const head = document.getElementById("aimHead");
  const ring = document.getElementById("aimRing");
  const strokeColor = locked ? "#fde047" : aim.color;
  const sx = aim.originX, sy = aim.originY;
  const cx = sx + (endX - sx) * 0.25;
  const cy = Math.min(sy, endY) - 90;

  path.setAttribute("d", `M ${sx} ${sy} Q ${cx} ${cy} ${endX} ${endY}`);
  path.setAttribute("stroke", strokeColor);
  path.style.filter = `drop-shadow(0 0 8px ${strokeColor})`;
  path.style.display = "block";

  const angle = Math.atan2(endY - cy, endX - cx);
  const len = 16, spread = 0.52;
  head.setAttribute("points", `${endX},${endY} ${endX - len * Math.cos(angle - spread)},${endY - len * Math.sin(angle - spread)} ${endX - len * Math.cos(angle + spread)},${endY - len * Math.sin(angle + spread)}`);
  head.setAttribute("fill", strokeColor);
  head.style.filter = `drop-shadow(0 0 8px ${strokeColor})`;
  head.style.display = "block";

  ring.style.display = locked ? "block" : "none";
  if (locked) { ring.setAttribute("cx", String(endX)); ring.setAttribute("cy", String(endY)); }
}

function cancelAim() {
  if (aim.targetEl) aim.targetEl.classList.remove("aim-target");
  document.getElementById("monsterSpriteStage").classList.remove("aim-target");
  if (aim.cardEl) aim.cardEl.classList.remove("aiming");
  document.getElementById("aimPath").style.display = "none";
  document.getElementById("aimHead").style.display = "none";
  document.getElementById("aimRing").style.display = "none";
  aim.active = false; aim.dragging = false; aim.pointerId = null;
  aim.cardUid = null; aim.cardKind = null; aim.cardEl = null;
  aim.targetBlockId = null; aim.targetEl = null; aim.lockedMonster = false; aim.lockedSelf = false;
}

function findTabletAtPoint(x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.classList && el.classList.contains("rune-tablet") && !el.classList.contains("irreducible")) return el;
  }
  return null;
}

function isOverMonster(x, y) {
  const r = document.getElementById("monsterSpriteStage").getBoundingClientRect();
  return x >= r.left - 18 && x <= r.right + 18 && y >= r.top - 18 && y <= r.bottom + 18;
}

window.addEventListener("pointermove", (e) => {
  if (!aim.active || e.pointerId !== aim.pointerId) return;
  if (!aim.dragging && Math.hypot(e.clientX - aim.startX, e.clientY - aim.startY) > 10) {
    aim.dragging = true;
    if (aim.cardEl) {
      aim.cardEl.classList.add("aiming");
      const rect = aim.cardEl.getBoundingClientRect();
      aim.originX = rect.left + rect.width / 2;
      aim.originY = rect.top + 8;
    }
  }
  if (!aim.dragging) return;

  if (aim.cardKind === "formula") {
    const tablet = findTabletAtPoint(e.clientX, e.clientY);
    if (aim.targetEl && aim.targetEl !== tablet) aim.targetEl.classList.remove("aim-target");
    aim.targetEl = tablet;
    aim.targetBlockId = tablet ? tablet.dataset.blockId : null;
    if (tablet) {
      tablet.classList.add("aim-target");
      const c = getElCenter(tablet);
      updateAimArrow(c.x, c.y, true);
    } else {
      updateAimArrow(e.clientX, e.clientY, false);
    }
  } else if (aim.cardKind === "attack") {
    const over = isOverMonster(e.clientX, e.clientY);
    aim.lockedMonster = over;
    const mStage = document.getElementById("monsterSpriteStage");
    mStage.classList.toggle("aim-target", over);
    if (over) {
      const c = getElCenter(mStage);
      updateAimArrow(c.x, c.y, true);
    } else {
      updateAimArrow(e.clientX, e.clientY, false);
    }
  } else {
    aim.lockedSelf = (aim.startY - e.clientY) > 60;
    updateAimArrow(e.clientX, e.clientY, aim.lockedSelf);
  }
});

window.addEventListener("pointerup", (e) => {
  if (!aim.active || e.pointerId !== aim.pointerId) return;
  const { dragging, cardUid, cardKind, targetBlockId, lockedMonster, lockedSelf } = aim;
  cancelAim();
  if (!dragging) {
    playCardInstance(cardUid);
  } else if (cardKind === "formula" && targetBlockId) {
    playCardInstance(cardUid, targetBlockId);
  } else if (cardKind === "attack" && lockedMonster) {
    playCardInstance(cardUid);
  } else if (cardKind !== "formula" && cardKind !== "attack" && lockedSelf) {
    playCardInstance(cardUid);
  }
});
window.addEventListener("pointercancel", () => { if (aim.active) cancelAim(); });

/* =========================================================
   10. 渲染
========================================================= */
function renderBlocksInto(container, blocks, partLabel) {
  container.innerHTML = "";
  if (partLabel) {
    const tag = document.createElement("span");
    tag.className = "part-tag"; tag.textContent = partLabel;
    container.appendChild(tag);
  }
  if (blocks.length === 0) {
    const one = document.createElement("div");
    one.className = "rune-tablet irreducible"; one.textContent = "1";
    container.appendChild(one);
    return;
  }
  blocks.forEach((block, i) => {
    if (i > 0) {
      const dot = document.createElement("span");
      dot.className = "mul-dot"; dot.textContent = "·";
      container.appendChild(dot);
    }
    const el = document.createElement("div");
    el.className = "rune-tablet";
    if (!renderedBlockIds.has(block.id)) el.classList.add("pop-in");
    el.dataset.blockId = block.id;
    if (block.isIrreducible) el.classList.add("irreducible");
    if (block.id === state.selectedBlockId) el.classList.add("selected");
    el.innerHTML = `
      <span class="reticle tl"></span><span class="reticle tr"></span>
      <span class="reticle bl"></span><span class="reticle br"></span>
      ${formatBlockHTML(block)}
    `;
    el.addEventListener("click", () => {
      if (block.isIrreducible || state.shieldBroken || state.gameOver) return;
      state.selectedBlockId = block.id; Sound.select(); render();
    });
    container.appendChild(el);
  });
}

function render() {
  const tier = state.isBossFight
    ? { label: "首领" }
    : (state.isEliteFight ? { label: "精英" } : getTierForWave(state.wave));
  const perFactor = getEffectiveDmgPerFactor();

  document.getElementById("waveBadge").textContent = `第 ${state.wave} 关`;
  document.getElementById("recordBadge").textContent = `最高: ${state.bestWave} · 连击 ${state.streak}`;
  document.getElementById("btnViewDeck").textContent = `📚 牌库 (${state.masterDeck.length})`;
  document.getElementById("btnDrawPile").textContent = `🎴 抽 ${state.drawPile.length}`;
  document.getElementById("btnDiscardPile").textContent = `🗂️ 弃 ${state.discardPile.length}`;
  document.getElementById("btnExhaustPile").textContent = `🔥 耗 ${state.exhaustPile.length}`;
  document.getElementById("scrollMeta").textContent =
    `破盾伤害 = ${perFactor} × 因子数${state.cancelledBonus > 0 ? `（含约分+${state.cancelledBonus}）` : ""} · 结界存续攻击减半 · 破盾易伤+${hasRelic("cancelAmplifier") ? 3 : 2}`;

  // 遗物 / 金币 / 幕层状态栏
  document.getElementById("actFloorBadge").textContent = `第 ${state.act} 幕 · ${state.floor}/7 层`;
  document.getElementById("goldBadge").textContent = `🪙 ${state.gold}`;
  const relicList = document.getElementById("relicList");
  relicList.innerHTML = "";
  if (state.relics.length === 0) {
    relicList.innerHTML = `<span class="relic-empty">暂无遗物</span>`;
  } else {
    for (const rid of state.relics) {
      const rel = RELIC_CATALOG[rid];
      if (!rel) continue;
      const chip = document.createElement("span");
      const isZeroReady = rid === "zeroCatalyst" && !state.freeFormulaUsedThisTurn && !state.shieldBroken && state.monsterHp > 0;
      chip.className = `relic-chip ${rel.rarity}${isZeroReady ? " ready" : ""}`;
      chip.title = `${rel.name}：${rel.desc}`;
      chip.innerHTML = `<span>${rel.icon}</span><span class="r-name">${rel.name}</span>`;
      relicList.appendChild(chip);
    }
  }

  // 法力球 & 调律按钮
  const manaOrb = document.getElementById("manaOrb");
  document.getElementById("manaOrbVal").textContent = `${state.energy}/${state.maxEnergy}`;
  manaOrb.classList.toggle("empty", state.energy <= 0);
  const btnTutor = document.getElementById("btnTutor");
  btnTutor.disabled = state.gameOver || state.monsterHp <= 0 || state.tutorUsedThisTurn || state.energy < 1 || state.shieldBroken;
  btnTutor.textContent = state.tutorUsedThisTurn ? "✓ 已调律" : "🔮 调律 (1费)";

  // 玩家状态 & 血条 & 格挡 & 能力
  const pBlock = document.getElementById("playerBlockPill");
  pBlock.classList.toggle("show", state.playerBlock > 0);
  pBlock.textContent = `🛡️ ${state.playerBlock}`;
  document.getElementById("playerHpWrap").classList.toggle("guarded", state.playerBlock > 0);
  document.getElementById("playerHpBar").style.width = `${(state.playerHp / state.playerMaxHp) * 100}%`;
  document.getElementById("playerHpText").textContent = `HP ${state.playerHp} / ${state.playerMaxHp}`;
  const pStatus = document.getElementById("playerStatusBadge");
  pStatus.textContent = state.energy > 0 ? `✦ 拆解 ${state.turnSplits} 次` : `◌ 法力枯竭`;
  pStatus.classList.toggle("exhausted", state.energy <= 0);
  const pRow = document.getElementById("playerStatusRow");
  pRow.innerHTML = "";
  if (state.powers.splitBlock > 0) pRow.innerHTML += `<span class="status-chip power">⚡ 充能+${state.powers.splitBlock}盾</span>`;
  if (state.powers.splitDmg > 0) pRow.innerHTML += `<span class="status-chip power">✨ 共鸣+${state.powers.splitDmg}伤</span>`;

  // 怪物状态 & 意图
  document.getElementById("monsterName").textContent = state.monsterName;
  document.getElementById("monsterTier").textContent = tier.label;
  const mImg = document.getElementById("monsterSpriteImg");
  if (mImg.getAttribute("src") !== state.monster.sprite) mImg.setAttribute("src", state.monster.sprite);
  mImg.style.setProperty("--monster-glow", state.monster.glow);
  mImg.classList.toggle("stunned", state.monsterStunned && state.monsterHp > 0);
  mImg.classList.toggle("defeated", state.monsterHp <= 0);
  document.getElementById("stunStars").classList.toggle("show", state.monsterStunned && state.monsterHp > 0);

  const mBlock = document.getElementById("monsterBlockPill");
  mBlock.classList.toggle("show", state.monsterBlock > 0);
  mBlock.textContent = `🛡️ ${state.monsterBlock}`;
  document.getElementById("monsterHpWrap").classList.toggle("guarded", state.monsterBlock > 0);
  document.getElementById("monsterHpBar").style.width = `${(state.monsterHp / state.monsterMaxHp) * 100}%`;
  document.getElementById("monsterHpText").textContent = `HP ${state.monsterHp} / ${state.monsterMaxHp}`;

  const intentEl = document.getElementById("monsterIntent");
  const intent = getCurrentIntent();
  if (state.monsterHp <= 0) {
    intentEl.textContent = "💀 已击败"; intentEl.className = "intent-pill stunned";
  } else if (state.monsterStunned) {
    intentEl.textContent = "💫 蓄力打断（眩晕）"; intentEl.className = "intent-pill stunned";
  } else if (intent.type === "attack") {
    intentEl.textContent = `${intent.label} ${getEffectiveMonsterAtk(intent.dmg)}`;
    intentEl.className = `intent-pill ${intent.charged ? "charged" : ""}`;
  } else if (intent.type === "multi") {
    intentEl.textContent = `${intent.label} ${getEffectiveMonsterAtk(intent.dmg)}×${intent.hits}`;
    intentEl.className = "intent-pill";
  } else if (intent.type === "curse") {
    intentEl.textContent = `${intent.label} ${getEffectiveMonsterAtk(intent.dmg)} +${intent.curses}噪点`;
    intentEl.className = "intent-pill curse";
  } else if (intent.type === "guardAtk") {
    intentEl.textContent = `${intent.label} ${getEffectiveMonsterAtk(intent.dmg)} / +${intent.block}甲`;
    intentEl.className = "intent-pill guard";
  } else if (intent.type === "buffGuard") {
    intentEl.textContent = `${intent.label} +${intent.block}甲 +${intent.str}力`;
    intentEl.className = "intent-pill guard";
  }

  const mRow = document.getElementById("monsterStatusRow");
  mRow.innerHTML = "";
  if (!state.shieldBroken && state.monsterHp > 0) mRow.innerHTML += `<span class="status-chip shielded">🛡️ 结界减伤50%</span>`;
  if (state.monsterVuln > 0) mRow.innerHTML += `<span class="status-chip vuln">💥 易伤 ${state.monsterVuln}</span>`;
  if (state.monsterWeak > 0) mRow.innerHTML += `<span class="status-chip weak">🌀 虚弱 ${state.monsterWeak}</span>`;
  if (state.monsterStr > 0) mRow.innerHTML += `<span class="status-chip str">💪 力量 +${state.monsterStr}</span>`;

  // 中央符文结界
  const altar = document.getElementById("shieldAltar");
  altar.classList.toggle("broken", state.shieldBroken);
  document.getElementById("altarCaption").textContent = state.shieldBroken
    ? "✧ 结界已碎裂 ✧"
    : (state.shield.denominator.length > 0 ? "✦ 分式裂隙结界（减伤 50%）✦" : "✦ 敌方奥术结界（减伤 50%）✦");

  const blocksRow = document.getElementById("blocksRow");
  const fractionWrap = document.getElementById("fractionWrap");
  const exposedTip = document.getElementById("exposedTip");
  if (state.shieldBroken) {
    blocksRow.style.display = "none";
    fractionWrap.style.display = "none";
    exposedTip.style.display = state.monsterHp > 0 ? "block" : "none";
  } else {
    exposedTip.style.display = "none";
    if (state.shield.denominator.length > 0) {
      blocksRow.style.display = "none"; fractionWrap.style.display = "flex";
      renderBlocksInto(document.getElementById("numRow"), state.shield.numerator, "分子");
      renderBlocksInto(document.getElementById("denRow"), state.shield.denominator, "分母");
    } else {
      fractionWrap.style.display = "none"; blocksRow.style.display = "flex";
      renderBlocksInto(blocksRow, state.shield.numerator, "");
    }
  }
  renderedBlockIds = new Set([...state.shield.numerator.map((b) => b.id), ...state.shield.denominator.map((b) => b.id)]);

  // 战报卷轴
  const chainEl = document.getElementById("historyChain");
  chainEl.innerHTML = "";
  state.history.forEach((step, idx) => {
    if (idx > 0) { const eq = document.createElement("span"); eq.className = "history-eq"; eq.textContent = "="; chainEl.appendChild(eq); }
    const span = document.createElement("span");
    span.className = `history-step ${step.cancelled ? "cancelled" : ""}`;
    span.innerHTML = step.html;
    chainEl.appendChild(span);
  });

  // 动态扇形手牌（移动端取消旋转与重叠，由 CSS 4 列自适应排版）
  const handFan = document.getElementById("handFan");
  handFan.innerHTML = "";
  const N = state.hand.length;
  const isMobile = window.innerWidth <= 820;
  const mid = (N - 1) / 2;
  const spread = isMobile ? 0 : (N <= 4 ? 4.2 : Math.max(2.0, 18 / N));
  let fanMx = 0;
  if (!isMobile && N > 0) {
    const baseMx = N >= 8 ? -20 : N >= 6 ? -15 : -8;
    const availW = handFan.clientWidth - 12;
    const cardW = 136;
    if (N > 1 && availW > 0) {
      const fitMx = Math.floor((availW - N * cardW) / (2 * N));
      fanMx = Math.max(-44, Math.min(baseMx, fitMx));
    } else {
      fanMx = baseMx;
    }
  }

  state.hand.forEach((inst, idx) => {
    const def = getCardDef(inst);
    const effCost = getEffectiveCardCost(inst);
    const isDiscounted = effCost < def.cost;
    const offset = idx - mid;
    const rot = isMobile ? 0 : offset * spread;
    const y = isMobile ? 0 : Math.abs(offset) * Math.abs(offset) * (N <= 5 ? 3.2 : 1.8);
    const disabled = state.gameOver || state.monsterHp <= 0 || state.energy < effCost || (def.kind === "formula" && state.shieldBroken);

    const el = document.createElement("div");
    el.className = `spell-card ${disabled ? "disabled" : ""} rarity-${def.rarity}${def.upgraded ? " upgraded" : ""}`;
    el.dataset.theme = def.theme;
    el.dataset.uid = inst.uid;
    el.style.setProperty("--fan-rot", `${rot.toFixed(1)}deg`);
    el.style.setProperty("--fan-y", `${y.toFixed(1)}px`);
    el.style.setProperty("--fan-mx", `${fanMx}px`);
    el.style.zIndex = String(idx + 1);
    el.title = `${def.name}（${effCost}法力·${KIND_LABELS[def.kind]}）：${def.text}`;

    el.innerHTML = `
      <span class="card-cost-gem${isDiscounted ? " discounted" : ""}">${effCost}</span>
      ${inst.temp ? `<span class="card-temp-tag">临时</span>` : (idx < 9 ? `<span class="card-hotkey">${idx + 1}</span>` : "")}
      <div class="card-art">${CARD_SIGILS[def.sigil]}</div>
      <div class="card-title-group">
        <span class="card-name${def.upgraded ? " upgraded-name" : ""}">${def.name}</span>
        <span class="card-kind">${KIND_LABELS[def.kind]}${def.exhaust || inst.temp ? " · 消耗" : ""}</span>
      </div>
      <div class="card-effect-box">${def.text}</div>
    `;

    el.addEventListener("pointerdown", (e) => {
      if (disabled) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      aim.active = true; aim.dragging = false; aim.pointerId = e.pointerId;
      aim.cardUid = inst.uid; aim.cardKind = def.kind; aim.cardEl = el; aim.color = def.color;
      aim.startX = e.clientX; aim.startY = e.clientY;
    });
    handFan.appendChild(el);
  });

  document.getElementById("btnNewEnemy").disabled = state.gameOver || state.monsterHp <= 0;
  const btnEnd = document.getElementById("btnEndTurn");
  const btnNext = document.getElementById("btnNextWave");
  btnNext.style.display = state.monsterHp <= 0 ? "inline-block" : "none";
  btnEnd.style.display = state.monsterHp > 0 && !state.gameOver ? "inline-block" : "none";
  const anyPlayable = state.hand.some((c) => {
    const d = getCardDef(c);
    return state.energy >= getEffectiveCardCost(c) && !(d.kind === "formula" && state.shieldBroken);
  });
  btnEnd.classList.toggle("pulse", state.energy <= 0 || !anyPlayable);
}

/* =========================================================
   11. 事件与快捷键绑定
========================================================= */
function toggleScroll() {
  state.scrollOpen = !state.scrollOpen;
  document.getElementById("scrollDrawer").classList.toggle("open", state.scrollOpen);
  document.getElementById("btnToggleScroll").classList.toggle("active", state.scrollOpen);
}

document.getElementById("btnToggleScroll").addEventListener("click", toggleScroll);
document.getElementById("btnEndTurn").addEventListener("click", endTurn);
document.getElementById("btnNextWave").addEventListener("click", openRewardModal);
document.getElementById("btnModalRestart").addEventListener("click", restartGame);
document.getElementById("btnCancelChallenge").addEventListener("click", () => document.getElementById("challengeModal").classList.remove("open"));
document.getElementById("btnViewDeck").addEventListener("click", () => openPileModal("deck"));
document.getElementById("btnDrawPile").addEventListener("click", () => openPileModal("draw"));
document.getElementById("btnDiscardPile").addEventListener("click", () => openPileModal("discard"));
document.getElementById("btnExhaustPile").addEventListener("click", () => openPileModal("exhaust"));
document.getElementById("btnOpenMap").addEventListener("click", () => {
  if (state.gameOver || document.querySelector(".modal-backdrop.open")) return;
  openMapModal(false);
});
document.getElementById("btnCloseMap").addEventListener("click", () => {
  if (state.mapRequireChoice) return;
  document.getElementById("mapModal").classList.remove("open");
});
document.getElementById("btnLeaveShop").addEventListener("click", () => {
  document.getElementById("shopModal").classList.remove("open");
  openMapModal(true);
});
let resizeTimer = null;
let lastWasMobile = window.innerWidth <= 820;
window.addEventListener("resize", () => {
  if (document.getElementById("mapModal").classList.contains("open")) drawMapLines();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const nowMobile = window.innerWidth <= 820;
    if (!aim.active && state.hand.length > 0 && (nowMobile !== lastWasMobile || !nowMobile)) {
      lastWasMobile = nowMobile;
      render();
    }
  }, 120);
});

document.getElementById("btnTutor").addEventListener("click", () => {
  if (state.gameOver || state.monsterHp <= 0 || state.tutorUsedThisTurn || state.energy < 1 || state.shieldBroken) return;
  state.energy -= 1;
  state.tutorUsedThisTurn = true;
  const msg = tutorUsableFormula();
  setFeedback("ok", `调律：${msg}`);
  render();
});

document.getElementById("wavePreviewSelect").addEventListener("change", (e) => {
  if (state.gameOver) return;
  spawnEnemy(Number(e.target.value), { nodeType: "battle", act: state.act });
});

document.getElementById("btnNewEnemy").addEventListener("click", () => {
  if (state.gameOver || state.monsterHp <= 0) return;
  cancelAim();
  state.shieldBroken = false;
  state.shield = generateShieldForWave(state.isBossFight ? Math.max(state.wave, 5) : state.wave);
  renderedBlockIds = new Set();
  resetShieldHistory();
  autoSelectFirstReducible();
  setFeedback("info", "已重铸一道同难度符文结界！");
  render();
});

const btnRestart = document.getElementById("btnRestart");
btnRestart.addEventListener("click", () => {
  if (!btnRestart.classList.contains("confirming")) {
    btnRestart.classList.add("confirming"); btnRestart.textContent = "确认？";
    clearTimeout(state.restartConfirmTimer);
    state.restartConfirmTimer = setTimeout(() => { btnRestart.classList.remove("confirming"); btnRestart.textContent = "重开"; }, 2500);
    return;
  }
  clearTimeout(state.restartConfirmTimer);
  btnRestart.classList.remove("confirming"); btnRestart.textContent = "重开";
  restartGame();
});

const btnSound = document.getElementById("btnSound");
const syncSoundBtn = (on) => {
  btnSound.classList.toggle("active", on);
  btnSound.textContent = on ? "音效：开" : "音效：关";
};
syncSoundBtn(Sound.isEnabled());
btnSound.addEventListener("click", () => {
  syncSoundBtn(Sound.toggle());
});

const btnBgm = document.getElementById("btnBgm");
const syncBgmBtn = (on) => {
  btnBgm.classList.toggle("active", on);
  btnBgm.textContent = on ? "BGM：开" : "BGM：关";
};
syncBgmBtn(BGM.isEnabled());
btnBgm.addEventListener("click", () => {
  syncBgmBtn(BGM.toggle());
});

const btnChallenge = document.getElementById("btnChallengeMode");
btnChallenge.addEventListener("click", () => {
  state.challengeMode = !state.challengeMode;
  btnChallenge.classList.toggle("active", state.challengeMode);
  btnChallenge.textContent = state.challengeMode ? "挑战：开" : "挑战：关";
  setFeedback("info", state.challengeMode ? "已开启挑战模式：「十字相乘」需亲自抉择分解组合。" : "已关闭挑战模式。");
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (aim.active) { cancelAim(); return; }
    if (document.getElementById("mapModal").classList.contains("open") && !state.mapRequireChoice) {
      document.getElementById("mapModal").classList.remove("open");
      return;
    }
    if (document.getElementById("pileModal").classList.contains("open") && document.getElementById("btnClosePile").textContent === "关闭") {
      document.getElementById("pileModal").classList.remove("open");
      return;
    }
    if (state.scrollOpen) { toggleScroll(); return; }
  }
  if (document.querySelector(".modal-backdrop.open")) return;
  if (e.key >= "1" && e.key <= "9") {
    const inst = state.hand[Number(e.key) - 1];
    if (inst) playCardInstance(inst.uid);
  } else if (e.key === "Tab") {
    e.preventDefault(); cycleSelectedBlock();
  } else if (e.key === "h" || e.key === "H") {
    toggleScroll();
  } else if (e.key === "d" || e.key === "D") {
    openPileModal("deck");
  } else if (e.key === "m" || e.key === "M") {
    openMapModal(false);
  } else if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    if (state.monsterHp <= 0) openRewardModal();
    else if (!state.gameOver) endTurn();
  }
});

// 启动游戏
grantRelic("primerLens");
initMasterDeck();
state.map = generateActMap(1);
spawnEnemy(1, { nodeType: "battle", act: 1 });
