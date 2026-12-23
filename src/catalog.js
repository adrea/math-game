/* =========================================================
   怪物档案（WebP 立绘）、卡牌图鉴、遗物目录与纯数值计算函数
========================================================= */
export const HAND_DRAW = 5;
export const MAX_HAND = 9;

export const MONSTERS = [
  {
    name: "多项式哨兵", sprite: "assets/sprites/monster_sentinel.webp", glow: "rgba(56, 189, 248, 0.36)",
    baseHp: 42,
    intents: [
      { type: "attack", dmg: 7, label: "⚔️ 攻击" },
      { type: "attack", dmg: 14, charged: true, label: "🔥 蓄力重击" },
      { type: "attack", dmg: 8, label: "⚔️ 攻击" }
    ]
  },
  {
    name: "系数吞噬者", sprite: "assets/sprites/monster_devourer.webp", glow: "rgba(167, 139, 250, 0.42)",
    baseHp: 56,
    intents: [
      { type: "multi", dmg: 4, hits: 2, label: "⚔️ 连击" },
      { type: "curse", dmg: 6, curses: 1, label: "☠️ 逻辑干扰" },
      { type: "attack", dmg: 16, charged: true, label: "🔥 噬魔重击" }
    ]
  },
  {
    name: "二次方程魔像", sprite: "assets/sprites/monster_golem.webp", glow: "rgba(251, 146, 60, 0.42)",
    baseHp: 72,
    intents: [
      { type: "guardAtk", block: 8, dmg: 7, label: "🛡️ 硬化重压" },
      { type: "attack", dmg: 18, charged: true, label: "🔥 熔岩重击" },
      { type: "attack", dmg: 10, label: "⚔️ 巨拳砸击" }
    ]
  },
  {
    name: "分式裂隙守卫", sprite: "assets/sprites/monster_warden.webp", glow: "rgba(56, 189, 248, 0.45)",
    baseHp: 84,
    intents: [
      { type: "multi", dmg: 5, hits: 2, label: "⚔️ 裂隙双斩" },
      { type: "curse", dmg: 8, curses: 1, label: "☠️ 维度噪点" },
      { type: "attack", dmg: 20, charged: true, label: "🔥 裂隙坍缩" }
    ]
  },
  {
    name: "因式暴君", sprite: "assets/sprites/monster_tyrant.webp", glow: "rgba(244, 63, 94, 0.48)",
    baseHp: 105,
    intents: [
      { type: "multi", dmg: 6, hits: 2, label: "⚔️ 君王连斩" },
      { type: "buffGuard", block: 10, str: 2, label: "👑 霸权增幅" },
      { type: "attack", dmg: 24, charged: true, label: "🔥 终焉裁决" },
      { type: "curse", dmg: 9, curses: 2, label: "☠️ 逻辑崩坏" }
    ]
  }
];

export const CARD_SIGILS = {
  common: `<svg viewBox="0 0 80 80" fill="none"><circle cx="40" cy="40" r="30" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="6 4"/><circle cx="40" cy="40" r="14" fill="rgba(56,189,248,0.22)" stroke="#e0f2fe" stroke-width="2.2"/><path d="M16 40 H26 M54 40 H64 M40 16 V26 M40 54 V64" stroke="#7dd3fc" stroke-width="2.5" stroke-linecap="round"/><circle cx="40" cy="40" r="5" fill="#e0f2fe"/></svg>`,
  diffSq: `<svg viewBox="0 0 80 80" fill="none"><polygon points="18,18 62,18 50,36 18,36" fill="rgba(167,139,250,0.24)" stroke="#c4b5fd" stroke-width="2"/><polygon points="30,44 62,44 62,62 18,62" fill="rgba(167,139,250,0.24)" stroke="#c4b5fd" stroke-width="2"/><path d="M10 42 L70 38" stroke="#f5d0fe" stroke-width="3.2" stroke-linecap="round"/><circle cx="40" cy="40" r="4" fill="#fff"/></svg>`,
  perfSq: `<svg viewBox="0 0 80 80" fill="none"><rect x="14" y="14" width="52" height="52" rx="6" stroke="#fbbf24" stroke-width="1.8" stroke-dasharray="5 4"/><rect x="23" y="23" width="34" height="34" rx="5" fill="rgba(251,191,36,0.22)" stroke="#fde68a" stroke-width="2.4" transform="rotate(45 40 40)"/><circle cx="40" cy="40" r="9" fill="rgba(254,240,138,0.28)" stroke="#fef08a" stroke-width="2"/></svg>`,
  cross:  `<svg viewBox="0 0 80 80" fill="none"><circle cx="40" cy="40" r="30" stroke="#f43f5e" stroke-width="1.5" opacity="0.65"/><path d="M18 18 L62 62 M62 18 L18 62" stroke="#fb7185" stroke-width="3.4" stroke-linecap="round"/><circle cx="18" cy="18" r="5" fill="#fda4af"/><circle cx="62" cy="18" r="5" fill="#fda4af"/><circle cx="18" cy="62" r="5" fill="#fda4af"/><circle cx="62" cy="62" r="5" fill="#fda4af"/><circle cx="40" cy="40" r="5" fill="#fff"/></svg>`,
  omni:   `<svg viewBox="0 0 80 80" fill="none"><polygon points="40,10 66,25 66,55 40,70 14,55 14,25" fill="rgba(251,191,36,0.16)" stroke="#fde047" stroke-width="2.2"/><circle cx="40" cy="40" r="14" stroke="#38bdf8" stroke-width="2"/><path d="M40 16 L40 64 M18 40 L62 40" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>`,
  shield: `<svg viewBox="0 0 80 80" fill="none"><path d="M40 12 L64 22 V40 C64 55 53 64 40 70 C27 64 16 55 16 40 V22 Z" fill="rgba(96,165,250,0.24)" stroke="#93c5fd" stroke-width="2.6"/><path d="M40 22 V58 M24 38 H56" stroke="#dbeafe" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  sword:  `<svg viewBox="0 0 80 80" fill="none"><path d="M18 62 L58 22 M46 20 L60 20 L60 34" stroke="#fda4af" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 44 L36 56 M14 66 L26 54" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/></svg>`,
  tactic: `<svg viewBox="0 0 80 80" fill="none"><circle cx="40" cy="40" r="24" stroke="#34d399" stroke-width="2" stroke-dasharray="6 4"/><path d="M24 42 C30 24, 50 24, 56 42 C50 56, 30 56, 24 42 Z" fill="rgba(52,211,153,0.22)" stroke="#6ee7b7" stroke-width="2.2"/><circle cx="40" cy="40" r="6" fill="#ecfdf5"/></svg>`,
  power:  `<svg viewBox="0 0 80 80" fill="none"><polygon points="40,12 52,32 72,34 56,49 60,70 40,59 20,70 24,49 8,34 28,32" fill="rgba(251,191,36,0.26)" stroke="#fde047" stroke-width="2.2"/><circle cx="40" cy="42" r="8" fill="#fef08a"/></svg>`,
  noise:  `<svg viewBox="0 0 80 80" fill="none"><polygon points="40,14 66,62 14,62" fill="rgba(147,51,234,0.26)" stroke="#c084fc" stroke-width="2.6"/><path d="M40 30 V46" stroke="#f3e8ff" stroke-width="3.5" stroke-linecap="round"/><circle cx="40" cy="54" r="3" fill="#f3e8ff"/></svg>`
};

export const CARD_CATALOG = {
  // 基础公式卡
  common: { id: "common", name: "提公因式", kind: "formula", formulaKey: "common", cost: 1, theme: "cyan", rarity: "common", sigil: "common", color: "#38bdf8", text: "ma+mb → m(a+b)", upgrade: { cost: 0, text: "0费！ma+mb → m(a+b)" } },
  diffSq: { id: "diffSq", name: "平方差", kind: "formula", formulaKey: "diffSq", cost: 1, theme: "violet", rarity: "common", sigil: "diffSq", color: "#a78bfa", text: "a²-b² → (a+b)(a-b)", upgrade: { cost: 0, text: "0费！a²-b² → (a+b)(a-b)" } },
  perfSq: { id: "perfSq", name: "完全平方", kind: "formula", formulaKey: "perfSq", cost: 1, theme: "gold", rarity: "common", sigil: "perfSq", color: "#fbbf24", text: "a²±2ab+b² → (a±b)²", upgrade: { cost: 0, text: "0费！a²±2ab+b² → (a±b)²" } },
  cross:  { id: "cross",  name: "十字相乘", kind: "formula", formulaKey: "cross", cost: 2, theme: "crimson", rarity: "common", sigil: "cross", color: "#f43f5e", text: "ax²+bx+c → (..)(..)", upgrade: { cost: 1, text: "1费！ax²+bx+c → (..)(..)" } },

  // 基础防攻策略
  barrier: { id: "barrier", name: "奥术护壁", kind: "defense", cost: 1, theme: "steel", rarity: "common", sigil: "shield", color: "#60a5fa", text: "获得 6 点格挡", upgrade: { text: "获得 9 点格挡" } },
  bolt:    { id: "bolt",    name: "奥术飞弹", kind: "attack",  cost: 1, theme: "crimson", rarity: "common", sigil: "sword",  color: "#fb7185", text: "造成 6 点伤害", upgrade: { text: "造成 9 点伤害" } },
  tutor:   { id: "tutor",   name: "灵感检索", kind: "tactic",  cost: 0, theme: "emerald", rarity: "common", sigil: "tactic", color: "#34d399", text: "检索1张可用公式卡；无则抽1", upgrade: { text: "检索1可用公式并回1法力；无则抽2" } },

  // 可构筑公式进阶（5张）
  commonPlus:  { id: "commonPlus",  name: "提公因式·汲取", kind: "formula", formulaKey: "common", cost: 1, theme: "cyan",    rarity: "uncommon", sigil: "common", color: "#38bdf8", text: "提公因式，成功时抽 1 张牌", upgrade: { text: "提公因式，成功时抽 2 张牌" } },
  diffBurst:   { id: "diffBurst",   name: "平方差·瞬裂", kind: "formula", formulaKey: "diffSq", cost: 1, theme: "violet",  rarity: "uncommon", sigil: "diffSq", color: "#a78bfa", text: "平方差拆解，造成 6 点穿透伤", upgrade: { text: "平方差拆解，造成 10 点穿透伤" } },
  perfWall:    { id: "perfWall",    name: "完全平方·壁垒", kind: "formula", formulaKey: "perfSq", cost: 1, theme: "gold",    rarity: "uncommon", sigil: "perfSq", color: "#fbbf24", text: "完全平方折叠，获得 7 点格挡", upgrade: { text: "完全平方折叠，获得 11 点格挡" } },
  crossMaster: { id: "crossMaster", name: "十字相乘·精通", kind: "formula", formulaKey: "cross", cost: 1, theme: "crimson", rarity: "rare",     sigil: "cross",  color: "#f43f5e", text: "仅1费十字相乘，成功回复1法力", upgrade: { cost: 0, text: "0费十字相乘，成功回复1法力" } },
  omni:        { id: "omni",        name: "万能解构", kind: "formula", formulaKey: "omni",   cost: 2, theme: "gold",    rarity: "rare",     sigil: "omni",   color: "#fde047", text: "自动匹配公式并造成6穿透伤", upgrade: { cost: 1, text: "1费自动匹配公式并造成9穿透伤" } },

  // 可构筑攻击（3张）
  factorSlash: { id: "factorSlash", name: "因式斩击", kind: "attack", cost: 1, theme: "crimson", rarity: "common",   sigil: "sword", color: "#fb7185", text: "造成 4+因子数×3 点伤害", upgrade: { text: "造成 6+因子数×4 点伤害" } },
  chainStrike: { id: "chainStrike", name: "连环推导", kind: "attack", cost: 1, theme: "crimson", rarity: "uncommon", sigil: "sword", color: "#f43f5e", text: "造成5伤；本回合每拆1次追加1段", upgrade: { text: "造成7伤；本回合每拆1次追加1段" } },
  verdict:     { id: "verdict",     name: "真理裁决", kind: "attack", cost: 2, theme: "gold",    rarity: "rare",     sigil: "omni",  color: "#fbbf24", text: "造成14伤；破盾后翻倍为28", upgrade: { text: "造成18伤；破盾后翻倍为36" } },

  // 可构筑防御（3张）
  deflect:      { id: "deflect",      name: "逻辑偏折", kind: "defense", cost: 1, theme: "steel",   rarity: "common",   sigil: "shield", color: "#60a5fa", text: "得5格挡；本回合拆过则+5", upgrade: { text: "得7格挡；本回合拆过则+7" } },
  weakenWard:   { id: "weakenWard",   name: "解构力场", kind: "defense", cost: 1, theme: "violet",  rarity: "uncommon", sigil: "shield", color: "#a78bfa", text: "得5格挡，敌人虚弱 2 回合", upgrade: { text: "得8格挡，敌人虚弱 3 回合" } },
  mirrorShield: { id: "mirrorShield", name: "等式镜像", kind: "defense", cost: 2, theme: "steel",   rarity: "uncommon", sigil: "shield", color: "#38bdf8", text: "得12格挡，抽 1 张牌", upgrade: { text: "得16格挡，抽 2 张牌" } },

  // 可构筑策略与能力（3张）
  accelerate:     { id: "accelerate",     name: "思维加速", kind: "tactic", cost: 0, theme: "emerald", rarity: "uncommon", sigil: "tactic", color: "#34d399", text: "抽2张牌；本回合拆过回1法力", upgrade: { text: "抽3张牌；本回合拆过回1法力" } },
  powerArmor:     { id: "powerArmor",     name: "奥术充能", kind: "power",  cost: 1, theme: "gold",    rarity: "rare",     sigil: "power",  color: "#fbbf24", exhaust: true, text: "能力：每次拆解获得3点格挡", upgrade: { text: "能力：每次拆解获得5点格挡" } },
  powerResonance: { id: "powerResonance", name: "链式共鸣", kind: "power",  cost: 1, theme: "emerald", rarity: "rare",     sigil: "power",  color: "#34d399", exhaust: true, text: "能力：每次拆解造成4穿透伤", upgrade: { text: "能力：每次拆解造成6穿透伤" } },

  // 敌方施加的诅咒/噪点牌
  noise: { id: "noise", name: "逻辑噪点", kind: "curse", cost: 1, theme: "curse", rarity: "common", sigil: "noise", color: "#9333ea", exhaust: true, text: "消耗净化；留手回合末受2伤" }
};

export const STARTER_DECK = [
  "common", "common", "diffSq", "perfSq", "cross",
  "tutor", "barrier", "barrier", "barrier", "bolt"
];

export const REWARD_POOL = [
  "commonPlus", "diffBurst", "perfWall", "crossMaster", "omni",
  "factorSlash", "chainStrike", "verdict",
  "deflect", "weakenWard", "mirrorShield",
  "accelerate", "powerArmor", "powerResonance"
];

export const RELIC_CATALOG = {
  primerLens:      { id: "primerLens",      name: "解析透镜",   icon: "🔍", rarity: "starter",  desc: "每场战斗开始时获得 4 点格挡。" },
  zeroCatalyst:    { id: "zeroCatalyst",    name: "零费触媒",   icon: "✨", rarity: "rare",     desc: "每回合打出的第 1 张公式牌费用为 0。" },
  shatterVamp:     { id: "shatterVamp",     name: "破盾虹吸",   icon: "🩸", rarity: "uncommon", desc: "每次击碎结界回复 4 点 HP。" },
  factorPrism:     { id: "factorPrism",     name: "因式棱镜",   icon: "💎", rarity: "uncommon", desc: "每因子破盾伤害 +3。" },
  ironTheorem:     { id: "ironTheorem",     name: "铁壁定理",   icon: "🛡️", rarity: "uncommon", desc: "每次拆解因式额外获得 2 点格挡。" },
  manaCore:        { id: "manaCore",        name: "奥术核心",   icon: "⚡", rarity: "boss",     desc: "最大法力上限 +1。" },
  scholarQuill:    { id: "scholarQuill",    name: "学者鹅毛笔", icon: "🪶", rarity: "uncommon", desc: "每场战斗第 1 回合额外抽 2 张牌。" },
  cancelAmplifier: { id: "cancelAmplifier", name: "约分增幅器", icon: "🌀", rarity: "uncommon", desc: "每次破盾额外施加 1 层易伤与 1 层虚弱。" },
  goldCompass:     { id: "goldCompass",     name: "炼金罗盘",   icon: "🧭", rarity: "common",   desc: "每次战斗胜利额外获得 +20 金币。" },
  calmMind:        { id: "calmMind",        name: "冷静护符",   icon: "🧿", rarity: "rare",     desc: "逻辑反噬不再扣除 HP（仅扣 1 法力）。" }
};

export const RELIC_POOL = Object.keys(RELIC_CATALOG).filter((id) => id !== "primerLens");
export const BOSS_RELIC_POOL = ["manaCore", "zeroCatalyst", "calmMind", "factorPrism", "scholarQuill", "shatterVamp", "cancelAmplifier", "ironTheorem"];

export const KIND_LABELS = {
  formula: "公式",
  attack: "攻击",
  defense: "防御",
  tactic: "策略",
  power: "能力",
  curse: "噪点"
};

export const RARITY_LABELS = { common: "普通", uncommon: "精良", rare: "稀有" };
export const CARD_PRICES = { common: 45, uncommon: 70, rare: 100 };
export const MAP_NODE_META = {
  battle:   { icon: "⚔️", label: "普通战" },
  elite:    { icon: "💀", label: "精英战" },
  event:    { icon: "❓", label: "奇遇" },
  shop:     { icon: "🛒", label: "商店" },
  campfire: { icon: "🔥", label: "营火" },
  boss:     { icon: "👑", label: "首领" }
};

/* =========================================================
   卡牌实例与纯数值计算函数
========================================================= */
let cardUidSeq = 1;

export function makeCardInst(id, temp = false, upgraded = false) {
  return { uid: "c" + cardUidSeq++, id, temp, upgraded: Boolean(upgraded) };
}

export function getCardDef(instOrId, upgraded = false) {
  const id = typeof instOrId === "string" ? instOrId : instOrId.id;
  const isUp = typeof instOrId === "string" ? Boolean(upgraded) : Boolean(instOrId.upgraded);
  const base = CARD_CATALOG[id];
  if (!base) return null;
  if (isUp && base.upgrade) {
    return { ...base, ...base.upgrade, name: `${base.name}+`, upgraded: true };
  }
  return { ...base, upgraded: false };
}

export function calcEffectiveCardCost(inst, { hasZeroCatalyst = false, freeFormulaUsedThisTurn = false } = {}) {
  const def = getCardDef(inst);
  if (!def) return 0;
  if (hasZeroCatalyst && def.kind === "formula" && !freeFormulaUsedThisTurn) return 0;
  return def.cost;
}

export function calcEffectiveDmgPerFactor(baseDmg, hasFactorPrism = false) {
  return baseDmg + (hasFactorPrism ? 3 : 0);
}

export function calcEffectiveMonsterAtk(baseDmg, { wave = 1, monsterStr = 0, monsterWeak = 0 } = {}) {
  const waveBonus = wave > 5 ? (wave - 5) * 2 : 0;
  return Math.max(1, Math.floor((baseDmg + waveBonus + monsterStr) * (monsterWeak > 0 ? 0.75 : 1)));
}

export function calcDamageToMonster(rawDmg, { shieldBroken = false, monsterVuln = 0, ignoreShield = false, isPiercing = false } = {}) {
  let d = rawDmg;
  if (!isPiercing && !ignoreShield && !shieldBroken) d *= 0.5;
  if (monsterVuln > 0) d *= 1.5;
  return Math.max(1, Math.floor(d));
}
