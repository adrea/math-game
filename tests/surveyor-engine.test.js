import test from 'node:test';
import assert from 'node:assert/strict';

import {
  allocNodeId,
  circumcenterOf,
  commitAction,
  computeIntersections,
  computeTouchTolerances,
  createGraph,
  dist,
  evaluateGraph,
  getStepCount,
  isPointNear,
  perpBisectorOf,
  redoStep,
  reflectPointAcrossLine,
  resetPlayerObjects,
  undoStep,
  verifyWithPerturbations,
} from '../src/surveyor/geometry-engine.js';

import {
  LEVEL_BY_ID,
  computeDrinkingHorseOptimal,
  computeStars,
  evaluateCoordinatePhaseClick,
} from '../src/surveyor/levels.js';

test('computeIntersections covers line-line, parallel, line-circle, tangent, and circle-circle deterministically', () => {
  const lx = { kind: 'line', x1: 0, y1: 10, x2: 100, y2: 10, dx: 1, dy: 0 };
  const ly = { kind: 'line', x1: 25, y1: 0, x2: 25, y2: 100, dx: 0, dy: 1 };
  const lp = { kind: 'line', x1: 0, y1: 20, x2: 100, y2: 20, dx: 1, dy: 0 };

  const ll = computeIntersections(lx, ly);
  assert.equal(ll.length, 1);
  assert.ok(isPointNear(ll[0], { x: 25, y: 10 }, 1e-4));
  assert.equal(computeIntersections(lx, lp).length, 0);

  const c = { kind: 'circle', x: 50, y: 10, r: 20 };
  const lc = computeIntersections(lx, c);
  assert.equal(lc.length, 2);
  assert.ok(isPointNear(lc[0], { x: 30, y: 10 }, 1e-4));
  assert.ok(isPointNear(lc[1], { x: 70, y: 10 }, 1e-4));

  const lt = { kind: 'line', x1: 0, y1: 30, x2: 100, y2: 30, dx: 1, dy: 0 };
  const tan = computeIntersections(lt, c);
  assert.equal(tan.length, 1);
  assert.ok(isPointNear(tan[0], { x: 50, y: 30 }, 1e-4));

  const c1 = { kind: 'circle', x: 0, y: 0, r: 10 };
  const c2 = { kind: 'circle', x: 12, y: 0, r: 10 };
  const cc = computeIntersections(c1, c2);
  assert.equal(cc.length, 2);
  assert.ok(isPointNear(cc[0], { x: 6, y: 8 }, 1e-4));
  assert.ok(isPointNear(cc[1], { x: 6, y: -8 }, 1e-4));
});

test('Level 3-1: accepts 3-step compass+straightedge and textbook same-radius transfer, rejects eyeballed line', () => {
  const lv = LEVEL_BY_ID['3-1'];

  // Method 1: Circle(A,B) + Circle(B,A) + Line through intersections (3 steps -> 3 stars)
  const g1 = createGraph(lv.initialNodes);
  commitAction(g1, [{ id: 'c1', kind: 'circle', def: { type: 'circle', centerId: 'A', radiusPointId: 'B' } }]);
  commitAction(g1, [{ id: 'c2', kind: 'circle', def: { type: 'circle', centerId: 'B', radiusPointId: 'A' } }]);
  commitAction(g1, [
    { id: 'i1', kind: 'point', helperOnly: true, def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'c2', index: 0 } },
    { id: 'i2', kind: 'point', helperOnly: true, def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'c2', index: 1 } },
    { id: 'l1', kind: 'line', def: { type: 'line', p1Id: 'i1', p2Id: 'i2' } },
  ]);
  assert.equal(getStepCount(g1), 3);
  const res1 = verifyWithPerturbations(g1, lv);
  assert.equal(res1.solved, true);
  assert.equal(computeStars(lv, getStepCount(g1)), 3);

  // Method 2: Textbook arbitrary radius > 0.5*AB transferred via compassTransfer
  const g2 = createGraph(lv.initialNodes);
  const em2 = evaluateGraph(g2);
  const rPoint = { x: em2.A.x + 225, y: em2.A.y - 40 }; // ~0.67 * AB
  commitAction(g2, [
    { id: 'rm', kind: 'point', helperOnly: true, def: { type: 'free', x: rPoint.x, y: rPoint.y } },
    { id: 'c1', kind: 'circle', def: { type: 'circle', centerId: 'A', radiusPointId: 'rm' } },
  ]);
  commitAction(g2, [
    { id: 'c2', kind: 'circle', def: { type: 'compassTransfer', centerId: 'B', refCenterId: 'A', refRadiusPointId: 'rm' } },
  ]);
  commitAction(g2, [
    { id: 'i1', kind: 'point', helperOnly: true, def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'c2', index: 0 } },
    { id: 'i2', kind: 'point', helperOnly: true, def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'c2', index: 1 } },
    { id: 'l1', kind: 'line', def: { type: 'line', p1Id: 'i1', p2Id: 'i2' } },
  ]);
  const res2 = verifyWithPerturbations(g2, lv);
  assert.equal(res2.solved, true);

  // Eyeballed free line matching nominal perp bisector MUST be rejected
  const gEye = createGraph(lv.initialNodes);
  const emEye = evaluateGraph(gEye);
  const pb = perpBisectorOf(emEye.A, emEye.B);
  commitAction(gEye, [
    { id: 'e1', kind: 'point', helperOnly: true, def: { type: 'free', x: pb.x1, y: pb.y1 } },
    { id: 'e2', kind: 'point', helperOnly: true, def: { type: 'free', x: pb.x2, y: pb.y2 } },
    { id: 'el', kind: 'line', def: { type: 'line', p1Id: 'e1', p2Id: 'e2' } },
  ]);
  const resEye = verifyWithPerturbations(gEye, lv);
  assert.equal(resEye.solved, false);
  assert.equal(resEye.eyeballed, true);
});

test('Level 3-2: solves with 2 perpBisectors + point, holds under obtuse dragging, rejects eyeballed point', () => {
  const lv = LEVEL_BY_ID['3-2'];
  const g = createGraph(lv.initialNodes);
  commitAction(g, [{ id: 'pb1', kind: 'line', def: { type: 'perpBisector', p1Id: 'A', p2Id: 'B' } }]);
  commitAction(g, [{ id: 'pb2', kind: 'line', def: { type: 'perpBisector', p1Id: 'B', p2Id: 'C' } }]);
  assert.ok(lv.findUnmarkedTargetIntersection(g, evaluateGraph(g)));
  commitAction(g, [{ id: 'O', kind: 'point', def: { type: 'intersect', obj1Id: 'pb1', obj2Id: 'pb2', index: 0 } }]);

  assert.equal(getStepCount(g), 3);
  assert.equal(verifyWithPerturbations(g, lv).solved, true);
  assert.equal(computeStars(lv, getStepCount(g)), 3);

  // Drag C downward to form an obtuse triangle — circumcenter still exact and equidistant
  const nodeC = g.nodes.find((n) => n.id === 'C');
  nodeC.def.y = 330;
  const emObt = evaluateGraph(g);
  assert.ok(Math.abs(dist(emObt.O, emObt.A) - dist(emObt.O, emObt.B)) < 1e-3);
  assert.ok(Math.abs(dist(emObt.O, emObt.B) - dist(emObt.O, emObt.C)) < 1e-3);
  assert.equal(verifyWithPerturbations(g, lv).solved, true);

  // Eyeballed point rejected
  const gEye = createGraph(lv.initialNodes);
  const emEye = evaluateGraph(gEye);
  const O = circumcenterOf(emEye.A, emEye.B, emEye.C);
  commitAction(gEye, [{ id: 'fakeO', kind: 'point', def: { type: 'free', x: O.x, y: O.y } }]);
  const resEye = verifyWithPerturbations(gEye, lv);
  assert.equal(resEye.solved, false);
  assert.equal(resEye.eyeballed, true);
});

test('Level 3-3: accepts 2-buoy circle method AND textbook perp+circle method, rejects eyeballed point', () => {
  const lv = LEVEL_BY_ID['3-3'];

  // Method 1: 2 buoy circles + stake
  const g1 = createGraph(lv.initialNodes);
  commitAction(g1, [{ id: 'c1', kind: 'circle', def: { type: 'circle', centerId: 'L1', radiusPointId: 'A' } }]);
  commitAction(g1, [{ id: 'c2', kind: 'circle', def: { type: 'circle', centerId: 'L2', radiusPointId: 'A' } }]);
  const em1 = evaluateGraph(g1);
  const target1 = lv.getTargetPoint(em1);
  const hits1 = computeIntersections(em1.c1, em1.c2);
  const hitIdx = isPointNear(hits1[0], target1, 2) ? 0 : 1;
  commitAction(g1, [{ id: 'Ap', kind: 'point', def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'c2', index: hitIdx } }]);
  assert.equal(verifyWithPerturbations(g1, lv).solved, true);
  assert.equal(computeStars(lv, getStepCount(g1)), 3);

  // Method 2: Textbook perpendicular line + foot + circle(foot, A) + stake
  const g2 = createGraph(lv.initialNodes);
  commitAction(g2, [{ id: 'pl', kind: 'line', def: { type: 'perpLine', pointId: 'A', lineId: 'axis_l' } }]);
  commitAction(g2, [{ id: 'ft', kind: 'point', def: { type: 'intersect', obj1Id: 'pl', obj2Id: 'axis_l', index: 0 } }]);
  commitAction(g2, [{ id: 'cf', kind: 'circle', def: { type: 'circle', centerId: 'ft', radiusPointId: 'A' } }]);
  const em2 = evaluateGraph(g2);
  const target2 = lv.getTargetPoint(em2);
  const hits2 = computeIntersections(em2.pl, em2.cf);
  const idx2 = isPointNear(hits2[0], target2, 2) ? 0 : 1;
  commitAction(g2, [{ id: 'Ap2', kind: 'point', def: { type: 'intersect', obj1Id: 'pl', obj2Id: 'cf', index: idx2 } }]);
  assert.equal(verifyWithPerturbations(g2, lv).solved, true);

  // Eyeballed free point rejected
  const gEye = createGraph(lv.initialNodes);
  const emEye = evaluateGraph(gEye);
  const Ap = reflectPointAcrossLine(emEye.A, emEye.axis_l);
  commitAction(gEye, [{ id: 'fakeAp', kind: 'point', def: { type: 'free', x: Ap.x, y: Ap.y } }]);
  assert.equal(verifyWithPerturbations(gEye, lv).eyeballed, true);
});

test('Level 3-4: coordinate symmetry phases validate y-axis and x-axis targets', () => {
  const lv = LEVEL_BY_ID['3-4'];
  const found = new Set();
  const p1 = lv.phases[0];
  assert.equal(evaluateCoordinatePhaseClick(p1, 5, 1, found).hit, true);
  assert.equal(evaluateCoordinatePhaseClick(p1, -5, -1, found).hit, false);
  found.add('y-axis:0');
  assert.equal(evaluateCoordinatePhaseClick(p1, 5, 1, found).already, true);
  assert.equal(evaluateCoordinatePhaseClick(p1, 3, 3, found).hit, true);
  assert.equal(evaluateCoordinatePhaseClick(p1, 1, 1, found).hit, true);

  const p2 = lv.phases[1];
  assert.equal(evaluateCoordinatePhaseClick(p2, 3, -3, found).hit, true);
  assert.equal(evaluateCoordinatePhaseClick(p2, -4, -2, found).hit, true);
  assert.equal(evaluateCoordinatePhaseClick(p2, 4, -2, found).hit, false);
});

test('Level 3-5: equilateral lighthouse accepts 3-step and 4-step methods, rejects lower vertex', () => {
  const lv = LEVEL_BY_ID['3-5'];

  // 3-step: Circle(A,B) + perpBisector(A,B) + upper intersection point
  const g1 = createGraph(lv.initialNodes);
  commitAction(g1, [{ id: 'c1', kind: 'circle', def: { type: 'circle', centerId: 'A', radiusPointId: 'B' } }]);
  commitAction(g1, [{ id: 'pb', kind: 'line', def: { type: 'perpBisector', p1Id: 'A', p2Id: 'B' } }]);
  const em1 = evaluateGraph(g1);
  const info1 = lv.getEquilateralVertices(em1);
  const hits1 = computeIntersections(em1.c1, em1.pb);
  const idxUp = isPointNear(hits1[0], info1.upper, 2) ? 0 : 1;
  commitAction(g1, [{ id: 'C', kind: 'point', def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'pb', index: idxUp } }]);
  assert.equal(getStepCount(g1), 3);
  assert.equal(verifyWithPerturbations(g1, lv).solved, true);

  // 4-step: 2 circles + line(upper, lower) + upper point
  const g2 = createGraph(lv.initialNodes);
  commitAction(g2, [{ id: 'c1', kind: 'circle', def: { type: 'circle', centerId: 'A', radiusPointId: 'B' } }]);
  commitAction(g2, [{ id: 'c2', kind: 'circle', def: { type: 'circle', centerId: 'B', radiusPointId: 'A' } }]);
  const em2 = evaluateGraph(g2);
  const info2 = lv.getEquilateralVertices(em2);
  const h2 = computeIntersections(em2.c1, em2.c2);
  const up2 = isPointNear(h2[0], info2.upper, 2) ? 0 : 1;
  const lo2 = 1 - up2;
  commitAction(g2, [{ id: 'C', kind: 'point', def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'c2', index: up2 } }]);
  commitAction(g2, [
    { id: 'D', kind: 'point', helperOnly: true, def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'c2', index: lo2 } },
    { id: 'axis', kind: 'line', def: { type: 'line', p1Id: 'C', p2Id: 'D' } },
  ]);
  assert.equal(verifyWithPerturbations(g2, lv).solved, true);

  // Lower vertex rejected with gentle feedback
  const gLow = createGraph(lv.initialNodes);
  commitAction(gLow, [{ id: 'c1', kind: 'circle', def: { type: 'circle', centerId: 'A', radiusPointId: 'B' } }]);
  commitAction(gLow, [{ id: 'pb', kind: 'line', def: { type: 'perpBisector', p1Id: 'A', p2Id: 'B' } }]);
  const emLow = evaluateGraph(gLow);
  const infoLow = lv.getEquilateralVertices(emLow);
  const hLow = computeIntersections(emLow.c1, emLow.pb);
  const idxLo = isPointNear(hLow[0], infoLow.lower, 2) ? 0 : 1;
  commitAction(gLow, [{ id: 'D', kind: 'point', def: { type: 'intersect', obj1Id: 'c1', obj2Id: 'pb', index: idxLo } }]);
  const resLow = verifyWithPerturbations(gLow, lv);
  assert.equal(resLow.solved, false);
  assert.match(resLow.feedback, /崖底倒影/);
});

test('Level 3-6: Drinking Horse accepts reflecting A OR reflecting B, rejects eyeballed point on river', () => {
  const lv = LEVEL_BY_ID['3-6'];

  // Reflect A -> Line(A', B) -> intersect river
  const gA = createGraph(lv.initialNodes);
  commitAction(gA, [{ id: 'Ap', kind: 'point', def: { type: 'reflectPoint', pointId: 'A', lineId: 'river_l' } }]);
  commitAction(gA, [{ id: 'seg', kind: 'line', def: { type: 'line', p1Id: 'Ap', p2Id: 'B' } }]);
  commitAction(gA, [{ id: 'P', kind: 'point', def: { type: 'intersect', obj1Id: 'seg', obj2Id: 'river_l', index: 0 } }]);
  assert.equal(getStepCount(gA), 3);
  assert.equal(verifyWithPerturbations(gA, lv).solved, true);
  assert.equal(computeStars(lv, getStepCount(gA)), 3);

  // Bounds sanity: A', B', and P sit strictly inside 900x540 viewport
  const opt = computeDrinkingHorseOptimal(evaluateGraph(gA));
  for (const pt of [opt.APrime, opt.BPrime, opt.P]) {
    assert.ok(pt.x > 20 && pt.x < 880 && pt.y > 20 && pt.y < 520, `Out of viewport: ${JSON.stringify(pt)}`);
  }

  // Reflect B -> Line(B', A) -> intersect river
  const gB = createGraph(lv.initialNodes);
  commitAction(gB, [{ id: 'Bp', kind: 'point', def: { type: 'reflectPoint', pointId: 'B', lineId: 'river_l' } }]);
  commitAction(gB, [{ id: 'seg', kind: 'line', def: { type: 'line', p1Id: 'Bp', p2Id: 'A' } }]);
  commitAction(gB, [{ id: 'P', kind: 'point', def: { type: 'intersect', obj1Id: 'seg', obj2Id: 'river_l', index: 0 } }]);
  assert.equal(verifyWithPerturbations(gB, lv).solved, true);

  // Eyeballed point on river right at optimal P MUST be rejected
  const gEye = createGraph(lv.initialNodes);
  const emEye = evaluateGraph(gEye);
  const tParam = (opt.P.x - emEye.river_l.x1) * emEye.river_l.dx + (opt.P.y - emEye.river_l.y1) * emEye.river_l.dy;
  commitAction(gEye, [{ id: 'fakeP', kind: 'point', def: { type: 'onObject', parentId: 'river_l', param: tParam } }]);
  const resEye = verifyWithPerturbations(gEye, lv);
  assert.equal(resEye.solved, false);
  assert.equal(resEye.eyeballed, true);
});

test('Undo, redo, and resetPlayerObjects preserve atomic steps and givens', () => {
  const lv = LEVEL_BY_ID['3-1'];
  const g = createGraph(lv.initialNodes);
  const initialCount = g.nodes.length;

  const id1 = allocNodeId(g, 'c');
  commitAction(g, [{ id: id1, kind: 'circle', def: { type: 'circle', centerId: 'A', radiusPointId: 'B' } }]);
  assert.equal(getStepCount(g), 1);

  commitAction(g, [
    { id: allocNodeId(g, 'p'), kind: 'point', helperOnly: true, def: { type: 'free', x: 100, y: 100 } },
    { id: allocNodeId(g, 'p'), kind: 'point', helperOnly: true, def: { type: 'free', x: 200, y: 200 } },
    { id: allocNodeId(g, 'l'), kind: 'line', def: { type: 'line', p1Id: 'A', p2Id: 'B' } },
  ]);
  assert.equal(getStepCount(g), 2);

  assert.equal(undoStep(g), true);
  assert.equal(getStepCount(g), 1);
  assert.equal(g.nodes.length, initialCount + 1);

  assert.equal(redoStep(g), true);
  assert.equal(getStepCount(g), 2);

  assert.equal(resetPlayerObjects(g), true);
  assert.equal(getStepCount(g), 0);
  assert.equal(g.nodes.length, initialCount);
});

test('computeTouchTolerances keeps mouse crisp and scales mobile touch safely', () => {
  const mouse = computeTouchTolerances(1.1, false);
  assert.equal(mouse.pointTol, 16);
  assert.equal(mouse.intersectTol, 15);
  assert.equal(mouse.lineTol, 14);
  assert.equal(mouse.dragTol, 22);

  const phone = computeTouchTolerances(0.4, true);
  assert.ok(phone.pointTol > mouse.pointTol && phone.pointTol <= 38);
  assert.ok(phone.intersectTol > mouse.intersectTol && phone.intersectTol <= 36);
  assert.ok(phone.onObjectTol > mouse.onObjectTol && phone.onObjectTol <= 28);
  assert.ok(phone.lineTol > mouse.lineTol && phone.lineTol <= 32);
  assert.ok(phone.dragTol > mouse.dragTol && phone.dragTol <= 44);
  assert.equal(phone.gridTol, 26);

  const tiny = computeTouchTolerances(0.1, true);
  assert.equal(tiny.pointTol, 38);
  assert.equal(tiny.dragTol, 44);
});
