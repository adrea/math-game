import test from "node:test";
import assert from "node:assert/strict";
import {
  gcd,
  isPerfectSquare,
  halfVars,
  normalizeTerms,
  polyCanonicalKey,
  multiplyPolys,
  createBlock,
  tryExtractCommon,
  tryDiffSquares,
  tryPerfectSquare,
  tryCrossMultiply,
  isBlockIrreducible,
  cancelCommonFactorsInShield,
  getTierForWave,
  generateShieldForWave,
  buildCrossChallengeOptions,
  formatBlockHTML,
  formatShieldHTML,
  resetBlockIdCounter
} from "../src/math-engine.js";

test("gcd / isPerfectSquare / halfVars helpers", () => {
  assert.equal(gcd(12, 18), 6);
  assert.equal(gcd(-9, 15), 3);
  assert.equal(gcd(0, 7), 7);
  assert.equal(isPerfectSquare(16), true);
  assert.equal(isPerfectSquare(15), false);
  assert.equal(isPerfectSquare(-4), false);
  assert.deepEqual(halfVars({ x: 4, y: 2 }), { x: 2, y: 1 });
  assert.equal(halfVars({ x: 3 }), null);
});

test("normalizeTerms merges like terms, drops zeros, and sorts by degree", () => {
  const norm = normalizeTerms([
    { coeff: 2, vars: {} },
    { coeff: 3, vars: { x: 1 } },
    { coeff: -3, vars: { x: 1 } },
    { coeff: 1, vars: { x: 2 } },
    { coeff: 4, vars: {} }
  ]);
  assert.deepEqual(norm, [
    { coeff: 1, vars: { x: 2 } },
    { coeff: 6, vars: {} }
  ]);
  const prod = multiplyPolys(
    [{ coeff: 1, vars: { x: 1 } }, { coeff: 2, vars: {} }],
    [{ coeff: 1, vars: { x: 1 } }, { coeff: -2, vars: {} }]
  );
  assert.deepEqual(prod, [
    { coeff: 1, vars: { x: 2 } },
    { coeff: -4, vars: {} }
  ]);
});

test("tryExtractCommon handles numeric GCD, variable factor, and leading negative", () => {
  resetBlockIdCounter(1);
  // 6x^2 + 9x -> 3x(2x + 3)
  const b1 = createBlock([{ coeff: 6, vars: { x: 2 } }, { coeff: 9, vars: { x: 1 } }]);
  const r1 = tryExtractCommon(b1);
  assert.equal(r1.ok, true);
  assert.equal(polyCanonicalKey(r1.blocks[0].terms), "3:x^1");
  assert.equal(polyCanonicalKey(r1.blocks[1].terms), "2:x^1|3:");

  // -x^2 - 2x - 1 -> -1(x^2 + 2x + 1)
  const b2 = createBlock([{ coeff: -1, vars: { x: 2 } }, { coeff: -2, vars: { x: 1 } }, { coeff: -1, vars: {} }]);
  const r2 = tryExtractCommon(b2);
  assert.equal(r2.ok, true);
  assert.equal(polyCanonicalKey(r2.blocks[0].terms), "-1:");
  assert.equal(r2.blocks[1].terms[0].coeff, 1);

  // x + 3 cannot extract common
  const b3 = createBlock([{ coeff: 1, vars: { x: 1 } }, { coeff: 3, vars: {} }]);
  assert.equal(tryExtractCommon(b3).ok, false);
});

test("tryDiffSquares supports single-variable, bivariate, and rejects invalid forms", () => {
  // 4x^2 - 9y^2 -> (2x + 3y)(2x - 3y)
  const b = createBlock([{ coeff: 4, vars: { x: 2 } }, { coeff: -9, vars: { y: 2 } }]);
  const res = tryDiffSquares(b);
  assert.equal(res.ok, true);
  assert.equal(res.blocks.length, 2);
  assert.equal(polyCanonicalKey(res.blocks[0].terms), "2:x^1|3:y^1");
  assert.equal(polyCanonicalKey(res.blocks[1].terms), "2:x^1|-3:y^1");

  // x^2 + 4 rejected
  assert.equal(tryDiffSquares(createBlock([{ coeff: 1, vars: { x: 2 } }, { coeff: 4, vars: {} }])).ok, false);
  // 2x^2 - 8 rejected (non-square coefficients)
  assert.equal(tryDiffSquares(createBlock([{ coeff: 2, vars: { x: 2 } }, { coeff: -8, vars: {} }])).ok, false);
});

test("tryPerfectSquare folds trinomials and raises power", () => {
  // x^2 - 6x + 9 -> (x - 3)^2
  const b = createBlock([{ coeff: 1, vars: { x: 2 } }, { coeff: -6, vars: { x: 1 } }, { coeff: 9, vars: {} }], 1);
  const res = tryPerfectSquare(b);
  assert.equal(res.ok, true);
  assert.equal(res.blocks.length, 1);
  assert.equal(res.blocks[0].power, 2);
  assert.equal(polyCanonicalKey(res.blocks[0].terms), "1:x^1|-3:");

  // x^2 + 5x + 9 rejected
  assert.equal(tryPerfectSquare(createBlock([{ coeff: 1, vars: { x: 2 } }, { coeff: 5, vars: { x: 1 } }, { coeff: 9, vars: {} }])).ok, false);
});

test("tryCrossMultiply supports a>1, bivariate homogeneous, biquadratic, and builds challenge options", () => {
  // 2x^2 + 5x + 3 -> (x+1)(2x+3)
  const b1 = createBlock([{ coeff: 2, vars: { x: 2 } }, { coeff: 5, vars: { x: 1 } }, { coeff: 3, vars: {} }]);
  const r1 = tryCrossMultiply(b1);
  assert.equal(r1.ok, true);
  const re1 = multiplyPolys(r1.blocks[0].terms, r1.blocks[1].terms);
  assert.equal(polyCanonicalKey(re1), polyCanonicalKey(b1.terms));

  // x^2 + 5xy + 6y^2
  const b2 = createBlock([{ coeff: 1, vars: { x: 2 } }, { coeff: 5, vars: { x: 1, y: 1 } }, { coeff: 6, vars: { y: 2 } }]);
  const r2 = tryCrossMultiply(b2);
  assert.equal(r2.ok, true);

  // x^4 - 5x^2 + 4
  const b3 = createBlock([{ coeff: 1, vars: { x: 4 } }, { coeff: -5, vars: { x: 2 } }, { coeff: 4, vars: {} }]);
  const r3 = tryCrossMultiply(b3);
  assert.equal(r3.ok, true);

  // Challenge options
  const opts = buildCrossChallengeOptions(b1, r1);
  assert.ok(opts.length >= 2 && opts.length <= 4);
  assert.equal(opts.filter((o) => o.isCorrect).length, 1);

  // Prime quadratic rejected
  assert.equal(tryCrossMultiply(createBlock([{ coeff: 1, vars: { x: 2 } }, { coeff: 1, vars: { x: 1 } }, { coeff: 1, vars: {} }])).ok, false);
});

test("isBlockIrreducible and cancelCommonFactorsInShield", () => {
  assert.equal(isBlockIrreducible(createBlock([{ coeff: 1, vars: { x: 1 } }, { coeff: 2, vars: {} }])), true);
  assert.equal(isBlockIrreducible(createBlock([{ coeff: 1, vars: { x: 2 } }, { coeff: -4, vars: {} }])), false);

  const shield = {
    numerator: [
      createBlock([{ coeff: 1, vars: { x: 1 } }, { coeff: 2, vars: {} }], 2),
      createBlock([{ coeff: 1, vars: { x: 1 } }, { coeff: -3, vars: {} }], 1)
    ],
    denominator: [
      createBlock([{ coeff: 1, vars: { x: 1 } }, { coeff: 2, vars: {} }], 1)
    ]
  };
  const cancelled = cancelCommonFactorsInShield(shield);
  assert.equal(cancelled, 1);
  assert.equal(shield.denominator.length, 0);
  assert.equal(shield.numerator.find((b) => polyCanonicalKey(b.terms) === "1:x^1|2:").power, 1);
  assert.ok(formatBlockHTML(shield.numerator[0]).includes("x"));
  assert.ok(formatShieldHTML(shield).includes("x"));
});

test("getTierForWave and generateShieldForWave across waves 1..6", () => {
  assert.equal(getTierForWave(1).key, "easy");
  assert.equal(getTierForWave(2).key, "medium");
  assert.equal(getTierForWave(4).key, "fraction");
  assert.equal(getTierForWave(5).key, "boss");
  assert.equal(getTierForWave(3).key, "hard");

  for (let w = 1; w <= 6; w++) {
    for (let i = 0; i < 8; i++) {
      const sh = generateShieldForWave(w);
      assert.ok(sh.numerator.length >= 1, `wave ${w} should have numerator`);
      if (w === 4) {
        assert.ok(sh.denominator.length >= 1, "wave 4 must generate fraction shield");
      }
      assert.ok(sh.numerator.some((b) => !b.isIrreducible), `wave ${w} must be factorable`);
    }
  }
});
