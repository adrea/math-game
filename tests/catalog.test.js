import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MONSTERS,
  CARD_SIGILS,
  CARD_CATALOG,
  STARTER_DECK,
  REWARD_POOL,
  RELIC_CATALOG,
  RELIC_POOL,
  BOSS_RELIC_POOL,
  makeCardInst,
  getCardDef,
  calcEffectiveCardCost,
  calcEffectiveDmgPerFactor,
  calcEffectiveMonsterAtk,
  calcDamageToMonster
} from "../src/catalog.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

test("CARD_CATALOG has 22 cards, 21 unique upgrades, and valid sigils/pools", () => {
  const allIds = Object.keys(CARD_CATALOG);
  assert.equal(allIds.length, 22);
  const nonCurseIds = allIds.filter((id) => CARD_CATALOG[id].kind !== "curse");
  assert.equal(nonCurseIds.length, 21);

  const seenNames = new Set();
  for (const id of allIds) {
    const def = CARD_CATALOG[id];
    assert.ok(CARD_SIGILS[def.sigil], `missing sigil for ${id}`);
    assert.equal(seenNames.has(def.name), false, `duplicate card name ${def.name}`);
    seenNames.add(def.name);
  }

  for (const id of nonCurseIds) {
    const base = getCardDef(id, false);
    const up = getCardDef(id, true);
    assert.equal(up.upgraded, true);
    assert.equal(up.name, `${base.name}+`);
    assert.ok(up.cost !== base.cost || up.text !== base.text, `upgrade for ${id} should change cost or text`);
  }

  for (const id of STARTER_DECK) assert.ok(CARD_CATALOG[id], `starter deck missing ${id}`);
  for (const id of REWARD_POOL) assert.ok(CARD_CATALOG[id], `reward pool missing ${id}`);
  assert.equal(REWARD_POOL.length, 14);
});

test("RELIC_CATALOG has 10 relics and valid pools", () => {
  const ids = Object.keys(RELIC_CATALOG);
  assert.equal(ids.length, 10);
  assert.ok(RELIC_CATALOG.primerLens);
  assert.equal(RELIC_POOL.includes("primerLens"), false);
  for (const id of BOSS_RELIC_POOL) {
    assert.ok(RELIC_CATALOG[id], `boss relic missing ${id}`);
  }
});

test("MONSTERS all reference existing WebP sprites and valid intents", () => {
  assert.equal(MONSTERS.length, 5);
  for (const m of MONSTERS) {
    assert.ok(m.sprite.endsWith(".webp"), `expected .webp sprite, got ${m.sprite}`);
    assert.equal(fs.existsSync(path.join(repoRoot, m.sprite)), true, `missing sprite file ${m.sprite}`);
    assert.ok(m.intents.some((it) => it.charged), `monster ${m.name} should have a charged intent`);
  }
  assert.equal(fs.existsSync(path.join(repoRoot, "assets/sprites/player_mage.webp")), true);
});

test("pure combat calculation helpers", () => {
  const cross = makeCardInst("cross", false, false);
  assert.equal(calcEffectiveCardCost(cross, { hasZeroCatalyst: true, freeFormulaUsedThisTurn: false }), 0);
  assert.equal(calcEffectiveCardCost(cross, { hasZeroCatalyst: true, freeFormulaUsedThisTurn: true }), 2);

  const bolt = makeCardInst("bolt", false, false);
  assert.equal(calcEffectiveCardCost(bolt, { hasZeroCatalyst: true, freeFormulaUsedThisTurn: false }), 1);

  assert.equal(calcEffectiveDmgPerFactor(10, false), 10);
  assert.equal(calcEffectiveDmgPerFactor(10, true), 13);

  assert.equal(calcEffectiveMonsterAtk(10, { wave: 1, monsterStr: 2, monsterWeak: 0 }), 12);
  assert.equal(calcEffectiveMonsterAtk(10, { wave: 1, monsterStr: 2, monsterWeak: 1 }), 9);
  assert.equal(calcEffectiveMonsterAtk(10, { wave: 7, monsterStr: 0, monsterWeak: 0 }), 14);

  // Shielded reduces damage by 50%; piercing and ignoreShield bypass shield; vuln multiplies by 1.5
  assert.equal(calcDamageToMonster(10, { shieldBroken: false, monsterVuln: 0 }), 5);
  assert.equal(calcDamageToMonster(10, { shieldBroken: true, monsterVuln: 2 }), 15);
  assert.equal(calcDamageToMonster(10, { shieldBroken: false, monsterVuln: 0, ignoreShield: true }), 10);
  assert.equal(calcDamageToMonster(10, { shieldBroken: false, monsterVuln: 1, isPiercing: true }), 15);
});
