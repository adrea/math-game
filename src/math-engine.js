/* =========================================================
   核心数据结构、多项式数学引擎、四大因式分解与逆向出题器
========================================================= */
let uidCounter = 1;

export function nextBlockId() {
  return "b" + uidCounter++;
}

export function resetBlockIdCounter(start = 1) {
  uidCounter = start;
}

export const randPick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function gcd(a, b) {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) {
    [a, b] = [b, a % b];
  }
  return a || 1;
}

export const isPerfectSquare = (n) => n > 0 && Number.isInteger(Math.sqrt(n));

export function halfVars(vars) {
  const out = {};
  for (const [k, e] of Object.entries(vars)) {
    if (e % 2 !== 0) return null;
    out[k] = e / 2;
  }
  return out;
}

export function varsKey(vars) {
  return Object.keys(vars)
    .filter((k) => vars[k] > 0)
    .sort()
    .map((k) => `${k}^${vars[k]}`)
    .join("*");
}

export function totalDegree(term) {
  return Object.values(term.vars).reduce((s, e) => s + e, 0);
}

export function normalizeTerms(terms) {
  const map = new Map();
  for (const t of terms) {
    if (t.coeff === 0) continue;
    const cleanVars = {};
    for (const [k, v] of Object.entries(t.vars)) {
      if (v > 0) cleanVars[k] = v;
    }
    const key = varsKey(cleanVars);
    if (!map.has(key)) map.set(key, { coeff: t.coeff, vars: cleanVars });
    else map.get(key).coeff += t.coeff;
  }
  const res = Array.from(map.values()).filter((t) => t.coeff !== 0);
  res.sort((a, b) => {
    const degDiff = totalDegree(b) - totalDegree(a);
    if (degDiff !== 0) return degDiff;
    const ax = a.vars.x || 0;
    const bx = b.vars.x || 0;
    if (bx !== ax) return bx - ax;
    return varsKey(b.vars).localeCompare(varsKey(a.vars));
  });
  return res;
}

export function polyCanonicalKey(terms) {
  return terms.map((t) => `${t.coeff}:${varsKey(t.vars)}`).join("|");
}

export function multiplyTerms(t1, t2) {
  const vars = { ...t1.vars };
  for (const [k, v] of Object.entries(t2.vars)) vars[k] = (vars[k] || 0) + v;
  return { coeff: t1.coeff * t2.coeff, vars };
}

export function multiplyPolys(p1, p2) {
  const out = [];
  for (const a of p1) {
    for (const b of p2) out.push(multiplyTerms(a, b));
  }
  return normalizeTerms(out);
}

export function formatTermHTML(term, isFirst) {
  const sign = term.coeff < 0 ? (isFirst ? "-" : " - ") : (isFirst ? "" : " + ");
  const absC = Math.abs(term.coeff);
  const varKeys = Object.keys(term.vars).sort();
  let varStr = "";
  for (const k of varKeys) {
    const e = term.vars[k];
    varStr += e === 1 ? k : `${k}<sup>${e}</sup>`;
  }
  const coeffStr = (absC === 1 && varStr !== "") ? "" : String(absC);
  return `${sign}${coeffStr}${varStr}`;
}

export function formatBlockHTML(block) {
  const inner = block.terms.map((t, i) => formatTermHTML(t, i === 0)).join("");
  return block.power > 1 ? `(${inner})<sup>${block.power}</sup>` : inner;
}

export function formatBlockListHTML(blocks) {
  if (!blocks || blocks.length === 0) return "1";
  return blocks.map((b) => {
    const html = formatBlockHTML(b);
    return blocks.length > 1 && b.terms.length > 1 && b.power === 1 ? `(${html})` : html;
  }).join(" · ");
}

export function formatShieldHTML(shield) {
  const numHTML = formatBlockListHTML(shield.numerator);
  if (!shield.denominator || shield.denominator.length === 0) return numHTML;
  return `<span>(${numHTML}) / (${formatBlockListHTML(shield.denominator)})</span>`;
}

export function createBlock(terms, power = 1) {
  const norm = normalizeTerms(terms);
  const block = { id: nextBlockId(), terms: norm, power, isIrreducible: false };
  block.isIrreducible = isBlockIrreducible(block);
  return block;
}

/* =========================================================
   四大因式分解算法
========================================================= */
export function tryExtractCommon(block) {
  if (block.terms.length < 2) return { ok: false, reason: "单项式无法继续提公因式。" };
  let numGcd = Math.abs(block.terms[0].coeff);
  for (let i = 1; i < block.terms.length; i++) numGcd = gcd(numGcd, block.terms[i].coeff);
  const commonVars = {};
  for (const k of Object.keys(block.terms[0].vars)) {
    let minExp = block.terms[0].vars[k];
    for (let i = 1; i < block.terms.length; i++) minExp = Math.min(minExp, block.terms[i].vars[k] || 0);
    if (minExp > 0) commonVars[k] = minExp;
  }
  const hasVar = Object.keys(commonVars).length > 0;
  const leadNeg = block.terms[0].coeff < 0;
  if (numGcd === 1 && !hasVar && !leadNeg) return { ok: false, reason: "各项没有大于 1 的公因数、公共字母或负首项。" };
  const factorCoeff = leadNeg ? -numGcd : numGcd;
  const factorBlock = createBlock([{ coeff: factorCoeff, vars: commonVars }], block.power);
  const remainTerms = block.terms.map((t) => {
    const newVars = { ...t.vars };
    for (const [k, e] of Object.entries(commonVars)) {
      newVars[k] -= e;
      if (newVars[k] <= 0) delete newVars[k];
    }
    return { coeff: t.coeff / factorCoeff, vars: newVars };
  });
  return { ok: true, blocks: [factorBlock, createBlock(remainTerms, block.power)], msg: leadNeg ? "提取负号/公因式成功！" : "提公因式成功！" };
}

export function tryDiffSquares(block) {
  if (block.terms.length !== 2) return { ok: false, reason: "平方差公式要求多项式恰好有 2 项。" };
  const [t1, t2] = block.terms;
  if (t1.coeff * t2.coeff >= 0) return { ok: false, reason: "两项符号相同，无法使用平方差公式！" };
  const pos = t1.coeff > 0 ? t1 : t2;
  const neg = t1.coeff < 0 ? t1 : t2;
  if (!isPerfectSquare(pos.coeff) || !isPerfectSquare(Math.abs(neg.coeff))) return { ok: false, reason: "系数不是完全平方数（先试试提公因式？）。" };
  const vA = halfVars(pos.vars);
  const vB = halfVars(neg.vars);
  if (!vA || !vB) return { ok: false, reason: "字母的指数必须为偶数才能开方。" };
  const termA = { coeff: Math.sqrt(pos.coeff), vars: vA };
  const termB = { coeff: Math.sqrt(Math.abs(neg.coeff)), vars: vB };
  return {
    ok: true,
    blocks: [
      createBlock([termA, termB], block.power),
      createBlock([termA, { coeff: -termB.coeff, vars: { ...vB } }], block.power)
    ],
    msg: "平方差裂解成功！"
  };
}

export function tryPerfectSquare(block) {
  if (block.terms.length !== 3) return { ok: false, reason: "完全平方公式要求多项式恰好有 3 项。" };
  const [A, B, C] = block.terms;
  if (A.coeff <= 0 || C.coeff <= 0) return { ok: false, reason: "首尾两项必须同为正数（先检查能否提负号）。" };
  if (!isPerfectSquare(A.coeff) || !isPerfectSquare(C.coeff)) return { ok: false, reason: "首尾项系数不是完全平方数（先检查能否提公因式）。" };
  const vA = halfVars(A.vars);
  const vC = halfVars(C.vars);
  if (!vA || !vC) return { ok: false, reason: "首尾项的字母指数必须为偶数。" };
  const rootA = { coeff: Math.sqrt(A.coeff), vars: vA };
  const rootC = { coeff: Math.sqrt(C.coeff), vars: vC };
  const expectedMid = multiplyTerms(rootA, rootC);
  if (varsKey(B.vars) !== varsKey(expectedMid.vars) || Math.abs(B.coeff) !== 2 * expectedMid.coeff) {
    return { ok: false, reason: "中间项不满足 ±2ab，无法使用完全平方！" };
  }
  return {
    ok: true,
    blocks: [createBlock([rootA, { coeff: B.coeff > 0 ? rootC.coeff : -rootC.coeff, vars: vC }], block.power * 2)],
    msg: "完全平方折叠成功！"
  };
}

export function matchCrossForm(terms) {
  if (terms.length !== 3) return null;
  const [t2, t1, t0] = terms;
  const k2 = Object.keys(t2.vars);
  const k1 = Object.keys(t1.vars);
  const k0 = Object.keys(t0.vars);
  if (k2.length === 1 && k0.length === 0) {
    const u = k2[0];
    const deg2 = t2.vars[u];
    if ((deg2 === 2 || deg2 === 4) && k1.length === 1 && k1[0] === u && t1.vars[u] === deg2 / 2) {
      return { v1: { [u]: deg2 / 2 }, v2: {} };
    }
  }
  if (k2.length === 1 && k0.length === 1 && k2[0] !== k0[0]) {
    const u = k2[0];
    const v = k0[0];
    if (t2.vars[u] === 2 && t0.vars[v] === 2 && k1.length === 2 && t1.vars[u] === 1 && t1.vars[v] === 1) {
      return { v1: { [u]: 1 }, v2: { [v]: 1 } };
    }
  }
  return null;
}

export function tryCrossMultiply(block) {
  if (block.terms.length !== 3) return { ok: false, reason: "十字相乘需要标准三项式（ax²+bx+c / ax²+bxy+cy² / ax⁴+bx²+c）。" };
  const [t2, t1, t0] = block.terms;
  const form = matchCrossForm(block.terms);
  if (!form || t2.coeff <= 0) return { ok: false, reason: "不是首项为正的标准十字相乘形式（若首项为负先提公因式）。" };
  const a = t2.coeff;
  const b = t1.coeff;
  const c = t0.coeff;
  for (let a1 = 1; a1 <= a; a1++) {
    if (a % a1 !== 0) continue;
    const a2 = a / a1;
    for (let c1 = -Math.abs(c); c1 <= Math.abs(c); c1++) {
      if (c1 === 0 || c % c1 !== 0) continue;
      const c2 = c / c1;
      if (a1 * c2 + a2 * c1 === b) {
        return {
          ok: true,
          blocks: [
            createBlock([{ coeff: a1, vars: { ...form.v1 } }, { coeff: c1, vars: { ...form.v2 } }], block.power),
            createBlock([{ coeff: a2, vars: { ...form.v1 } }, { coeff: c2, vars: { ...form.v2 } }], block.power)
          ],
          msg: "十字相乘精准拆解！",
          meta: { a1, a2, c1, c2, form }
        };
      }
    }
  }
  return { ok: false, reason: "整数范围内找不到满足十字相乘的因数组合。" };
}

export const FORMULA_FNS = {
  common: tryExtractCommon,
  diffSq: tryDiffSquares,
  perfSq: tryPerfectSquare,
  cross: tryCrossMultiply
};

export function isBlockIrreducible(block) {
  if (block.terms.length <= 1) return true;
  return !(tryExtractCommon(block).ok || tryDiffSquares(block).ok || tryPerfectSquare(block).ok || tryCrossMultiply(block).ok);
}

export function cancelCommonFactorsInShield(shield) {
  if (!shield || !shield.denominator || shield.denominator.length === 0) return 0;
  let cancelledCount = 0;
  for (let i = shield.numerator.length - 1; i >= 0; i--) {
    const nb = shield.numerator[i];
    if (!nb.isIrreducible) continue;
    const nKey = polyCanonicalKey(nb.terms);
    for (let j = shield.denominator.length - 1; j >= 0; j--) {
      const db = shield.denominator[j];
      if (!db.isIrreducible) continue;
      if (polyCanonicalKey(db.terms) === nKey) {
        const minP = Math.min(nb.power, db.power);
        nb.power -= minP;
        db.power -= minP;
        cancelledCount += minP;
        if (db.power <= 0) shield.denominator.splice(j, 1);
        if (nb.power <= 0) {
          shield.numerator.splice(i, 1);
          break;
        }
      }
    }
  }
  return cancelledCount;
}

export function getTierForWave(wave) {
  if (wave === 1) return { key: "easy", label: "基础" };
  if (wave === 2) return { key: "medium", label: "进阶" };
  if (wave === 4) return { key: "fraction", label: "分式裂隙" };
  if (wave >= 5) return { key: "boss", label: "首领" };
  return { key: "hard", label: "高难" };
}

export function generateShieldForWave(wave) {
  const templatesEasy = [
    () => ({ num: [multiplyPolys([{ coeff: randPick([2, 3, 4]), vars: { x: 1 } }], [{ coeff: 1, vars: { x: 1 } }, { coeff: randPick([2, 3, -5]), vars: {} }])] }),
    () => { const n = randPick([2, 3, 4, 5]); return { num: [multiplyPolys([{ coeff: 1, vars: { x: 1 } }, { coeff: n, vars: {} }], [{ coeff: 1, vars: { x: 1 } }, { coeff: -n, vars: {} }])] }; },
    () => { const n = randPick([2, 3, -2, -4]); return { num: [multiplyPolys([{ coeff: 1, vars: { x: 1 } }, { coeff: n, vars: {} }], [{ coeff: 1, vars: { x: 1 } }, { coeff: n, vars: {} }])] }; },
    () => { const p = randPick([1, 2, -2, -3]); const q = randPick([3, 4, -5]); return { num: [multiplyPolys([{ coeff: 1, vars: { x: 1 } }, { coeff: p, vars: {} }], [{ coeff: 1, vars: { x: 1 } }, { coeff: q, vars: {} }])] }; }
  ];
  const templatesMedium = [
    () => { const k = randPick([2, 3, 5]); const n = randPick([2, 3, 4]); return { num: [multiplyPolys([{ coeff: k, vars: {} }], multiplyPolys([{ coeff: 1, vars: { x: 1 } }, { coeff: n, vars: {} }], [{ coeff: 1, vars: { x: 1 } }, { coeff: -n, vars: {} }]))] }; },
    () => { const k = randPick([2, 3]); const n = randPick([2, 3, -2, -3]); return { num: [multiplyPolys([{ coeff: k, vars: {} }], multiplyPolys([{ coeff: 1, vars: { x: 1 } }, { coeff: n, vars: {} }], [{ coeff: 1, vars: { x: 1 } }, { coeff: n, vars: {} }]))] }; },
    () => { const k = randPick([2, 3]); const p = randPick([1, 2, -2]); const q = randPick([3, 4, -3]); return { num: [multiplyPolys([{ coeff: k, vars: { x: 1 } }], multiplyPolys([{ coeff: 1, vars: { x: 1 } }, { coeff: p, vars: {} }], [{ coeff: 1, vars: { x: 1 } }, { coeff: q, vars: {} }]))] }; },
    () => { const n = randPick([1, 2]); return { num: [multiplyPolys([{ coeff: 1, vars: { x: 2 } }, { coeff: n * n, vars: {} }], [{ coeff: 1, vars: { x: 2 } }, { coeff: -n * n, vars: {} }])] }; }
  ];
  const templateFraction = () => {
    const common = randPick([2, 3, -2, -3]);
    const other = randPick([1, 4, -4, 5].filter((v) => v !== common));
    const fCommon = [{ coeff: 1, vars: { x: 1 } }, { coeff: common, vars: {} }];
    const fOther = [{ coeff: 1, vars: { x: 1 } }, { coeff: other, vars: {} }];
    const fNeg = [{ coeff: 1, vars: { x: 1 } }, { coeff: -common, vars: {} }];
    if (randPick([0, 1]) === 0) return { num: [multiplyPolys(fCommon, fNeg)], den: [fCommon] };
    return { num: [multiplyPolys(fCommon, fOther)], den: [multiplyPolys([{ coeff: 2, vars: {} }], fCommon)] };
  };
  const templatesHard = [
    () => { const a1 = randPick([2, 3]); const c1 = randPick([1, -1, 3]); const c2 = randPick([2, 3, -2]); return { num: [multiplyPolys([{ coeff: a1, vars: { x: 1 } }, { coeff: c1, vars: {} }], [{ coeff: 1, vars: { x: 1 } }, { coeff: c2, vars: {} }])] }; },
    () => { const n = randPick([2, 3, -2]); return { num: [multiplyPolys([{ coeff: -1, vars: {} }], multiplyPolys([{ coeff: 1, vars: { x: 1 } }, { coeff: n, vars: {} }], [{ coeff: 1, vars: { x: 1 } }, { coeff: n, vars: {} }]))] }; },
    () => { const p = randPick([1, 2, -2]); const q = randPick([3, 4, -3]); return { num: [multiplyPolys([{ coeff: 1, vars: { x: 1 } }, { coeff: p, vars: { y: 1 } }], [{ coeff: 1, vars: { x: 1 } }, { coeff: q, vars: { y: 1 } }])] }; },
    () => { const a = randPick([1, 2, 3]); const b = randPick([1, 2, 3]); return { num: [multiplyPolys([{ coeff: a, vars: { x: 1 } }, { coeff: b, vars: { y: 1 } }], [{ coeff: a, vars: { x: 1 } }, { coeff: -b, vars: { y: 1 } }])] }; },
    () => ({ num: [multiplyPolys([{ coeff: 1, vars: { x: 2 } }, { coeff: -1, vars: {} }], [{ coeff: 1, vars: { x: 2 } }, { coeff: -4, vars: {} }])] }),
    templateFraction
  ];

  let chosen;
  if (wave === 1) chosen = randPick(templatesEasy)();
  else if (wave === 2) chosen = randPick(templatesMedium)();
  else if (wave === 4) chosen = templateFraction();
  else chosen = randPick(templatesHard)();

  return {
    numerator: chosen.num.map((t) => createBlock(t, 1)),
    denominator: (chosen.den || []).map((t) => createBlock(t, 1))
  };
}

export function buildCrossChallengeOptions(block, correctResult) {
  const { a1, a2, c1, c2, form } = correctResult.meta;
  const makeHTML = (pA1, pC1, pA2, pC2) => {
    const b1 = { terms: normalizeTerms([{ coeff: pA1, vars: { ...form.v1 } }, { coeff: pC1, vars: { ...form.v2 } }]), power: block.power };
    const b2 = { terms: normalizeTerms([{ coeff: pA2, vars: { ...form.v1 } }, { coeff: pC2, vars: { ...form.v2 } }]), power: block.power };
    return `${formatBlockHTML(b1)} · ${formatBlockHTML(b2)}`;
  };
  const correctHTML = makeHTML(a1, c1, a2, c2);
  const seen = new Set([correctHTML]);
  const options = [{ html: correctHTML, isCorrect: true }];
  for (const cand of [[a1, -c1, a2, -c2], [a1, -c1, a2, c2], [a1, c1, a2, -c2], [a1, c2, a2, c1], [a1, c1 + 1 || 2, a2, c2 - 1 || -2]]) {
    if (options.length >= 4) break;
    if (cand[1] === 0 || cand[3] === 0) continue;
    const html = makeHTML(cand[0], cand[1], cand[2], cand[3]);
    if (!seen.has(html)) {
      seen.add(html);
      options.push({ html, isCorrect: false });
    }
  }
  return shuffle(options);
}
