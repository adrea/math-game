// Pure dynamic geometry & construction-graph engine (zero DOM dependencies).
// Covers 2D points, lines, segments, circles, deterministic intersections,
// snapping, atomic undo/redo steps, and perturbation-invariance verification.

export const EPS = 1e-6;

export const DEFAULT_BOUNDS = Object.freeze({
  minX: -200,
  maxX: 1100,
  minY: -200,
  maxY: 740,
});

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function isPointNear(a, b, tol = 2.5) {
  return Boolean(a && b) && dist(a, b) <= tol;
}

export function makeLineFromPoints(p1, p2) {
  if (!p1 || !p2) return null;
  const vx = p2.x - p1.x;
  const vy = p2.y - p1.y;
  const len = Math.hypot(vx, vy);
  if (len < EPS) return null;
  return {
    kind: 'line',
    x1: p1.x,
    y1: p1.y,
    x2: p2.x,
    y2: p2.y,
    dx: vx / len,
    dy: vy / len,
  };
}

export function makeSegmentFromPoints(p1, p2) {
  if (!p1 || !p2) return null;
  const vx = p2.x - p1.x;
  const vy = p2.y - p1.y;
  const len = Math.hypot(vx, vy);
  if (len < EPS) return null;
  return {
    kind: 'segment',
    x1: p1.x,
    y1: p1.y,
    x2: p2.x,
    y2: p2.y,
    dx: vx / len,
    dy: vy / len,
    len,
  };
}

export function projectPointOnLine(p, line) {
  const rx = p.x - line.x1;
  const ry = p.y - line.y1;
  const t = rx * line.dx + ry * line.dy;
  const signedDist = rx * (-line.dy) + ry * line.dx;
  return {
    x: line.x1 + t * line.dx,
    y: line.y1 + t * line.dy,
    t,
    signedDist,
  };
}

export function footOfPerpendicular(p, line) {
  if (!p || !line) return null;
  const proj = projectPointOnLine(p, line);
  return { x: proj.x, y: proj.y };
}

export function reflectPointAcrossLine(p, line) {
  if (!p || !line) return null;
  const foot = footOfPerpendicular(p, line);
  return {
    x: 2 * foot.x - p.x,
    y: 2 * foot.y - p.y,
  };
}

export function perpBisectorOf(p1, p2) {
  if (!p1 || !p2) return null;
  const vx = p2.x - p1.x;
  const vy = p2.y - p1.y;
  const len = Math.hypot(vx, vy);
  if (len < EPS) return null;
  const mx = (p1.x + p2.x) * 0.5;
  const my = (p1.y + p2.y) * 0.5;
  const dx = -vy / len;
  const dy = vx / len;
  return {
    kind: 'line',
    x1: mx,
    y1: my,
    x2: mx + dx * 120,
    y2: my + dy * 120,
    dx,
    dy,
  };
}

export function perpLineThroughPoint(p, line) {
  if (!p || !line) return null;
  const dx = -line.dy;
  const dy = line.dx;
  return {
    kind: 'line',
    x1: p.x,
    y1: p.y,
    x2: p.x + dx * 120,
    y2: p.y + dy * 120,
    dx,
    dy,
  };
}

export function isLineCoincident(l1, l2, angleTol = 0.018, distTol = 2.5) {
  if (!l1 || !l2) return false;
  if (l1.kind !== 'line' && l1.kind !== 'segment') return false;
  if (l2.kind !== 'line' && l2.kind !== 'segment') return false;
  const cross = Math.abs(l1.dx * l2.dy - l1.dy * l2.dx);
  if (cross > angleTol) return false;
  const proj1 = projectPointOnLine({ x: l1.x1, y: l1.y1 }, l2);
  if (Math.abs(proj1.signedDist) > distTol) return false;
  const proj2 = projectPointOnLine({ x: l1.x2, y: l1.y2 }, l2);
  return Math.abs(proj2.signedDist) <= distTol;
}

export function isCircleCoincident(c1, c2, tol = 2.5) {
  if (!c1 || !c2 || c1.kind !== 'circle' || c2.kind !== 'circle') return false;
  return dist(c1, c2) <= tol && Math.abs(c1.r - c2.r) <= tol;
}

function isLinear(obj) {
  return obj && (obj.kind === 'line' || obj.kind === 'segment');
}

function intersectLinearLinear(a, b) {
  const denom = a.dx * b.dy - a.dy * b.dx;
  if (Math.abs(denom) < 1e-7) return [];
  const rx = b.x1 - a.x1;
  const ry = b.y1 - a.y1;
  const t = (rx * b.dy - ry * b.dx) / denom;
  const u = (rx * a.dy - ry * a.dx) / denom;
  if (a.kind === 'segment' && (t < -1e-5 || t > a.len + 1e-5)) return [];
  if (b.kind === 'segment' && (u < -1e-5 || u > b.len + 1e-5)) return [];
  return [{ x: a.x1 + t * a.dx, y: a.y1 + t * a.dy }];
}

function intersectLinearCircle(lin, c) {
  if (c.r < EPS) return [];
  const proj = projectPointOnLine({ x: c.x, y: c.y }, lin);
  const absD = Math.abs(proj.signedDist);
  if (absD > c.r + 1e-4) return [];
  const hSq = c.r * c.r - proj.signedDist * proj.signedDist;
  const h = Math.sqrt(Math.max(0, hSq));
  const candidates =
    h < 1e-3
      ? [proj.t]
      : [proj.t - h, proj.t + h];
  const results = [];
  for (const t of candidates) {
    if (lin.kind === 'segment' && (t < -1e-5 || t > lin.len + 1e-5)) continue;
    results.push({ x: lin.x1 + t * lin.dx, y: lin.y1 + t * lin.dy });
  }
  return results;
}

function intersectCircleCircle(c1, c2) {
  if (c1.r < EPS || c2.r < EPS) return [];
  const vx = c2.x - c1.x;
  const vy = c2.y - c1.y;
  const d = Math.hypot(vx, vy);
  if (d < EPS) return [];
  if (d > c1.r + c2.r + 1e-4) return [];
  if (d < Math.abs(c1.r - c2.r) - 1e-4) return [];
  const a = (c1.r * c1.r - c2.r * c2.r + d * d) / (2 * d);
  const hSq = c1.r * c1.r - a * a;
  const h = Math.sqrt(Math.max(0, hSq));
  const ux = vx / d;
  const uy = vy / d;
  const mx = c1.x + a * ux;
  const my = c1.y + a * uy;
  if (h < 1e-3) {
    return [{ x: mx, y: my }];
  }
  // Deterministic left (+h * perp) / right (-h * perp) ordering along c1 -> c2
  const px = -uy;
  const py = ux;
  return [
    { x: mx + h * px, y: my + h * py },
    { x: mx - h * px, y: my - h * py },
  ];
}

export function computeIntersections(objA, objB) {
  if (!objA || !objB) return [];
  if (isLinear(objA) && isLinear(objB)) {
    return intersectLinearLinear(objA, objB);
  }
  if (isLinear(objA) && objB.kind === 'circle') {
    return intersectLinearCircle(objA, objB);
  }
  if (objA.kind === 'circle' && isLinear(objB)) {
    return intersectLinearCircle(objB, objA);
  }
  if (objA.kind === 'circle' && objB.kind === 'circle') {
    return intersectCircleCircle(objA, objB);
  }
  return [];
}

export function circumcenterOf(a, b, c) {
  const b1 = perpBisectorOf(a, b);
  const b2 = perpBisectorOf(b, c);
  if (!b1 || !b2) return null;
  const pts = intersectLinearLinear(b1, b2);
  return pts.length > 0 ? pts[0] : null;
}

export function createGraph(initialNodes = []) {
  let maxNum = 0;
  for (const node of initialNodes) {
    const m = /^n_(\d+)$/.exec(node.id || '');
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return {
    nodes: initialNodes.map((n) => deepClone(n)),
    undoStack: [],
    redoStack: [],
    nextId: maxNum + 1,
    lastRadiusRef: null,
  };
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function snapshotState(graph) {
  return {
    nodes: deepClone(graph.nodes),
    nextId: graph.nextId,
    lastRadiusRef: graph.lastRadiusRef ? deepClone(graph.lastRadiusRef) : null,
  };
}

export function cloneGraph(graph) {
  return {
    nodes: deepClone(graph.nodes),
    undoStack: deepClone(graph.undoStack || []),
    redoStack: deepClone(graph.redoStack || []),
    nextId: graph.nextId,
    lastRadiusRef: graph.lastRadiusRef ? deepClone(graph.lastRadiusRef) : null,
  };
}

export function evaluateGraph(graph, freeOverrides = null) {
  const evalMap = Object.create(null);

  for (const node of graph.nodes) {
    const def = node.def;
    let val = null;

    if (node.kind === 'point') {
      if (freeOverrides && freeOverrides[node.id] && (def.type === 'free' || def.type === 'gridPoint')) {
        const ov = freeOverrides[node.id];
        val = { kind: 'point', x: ov.x, y: ov.y };
      } else if (def.type === 'free') {
        val = { kind: 'point', x: def.x, y: def.y };
      } else if (def.type === 'gridPoint') {
        val = {
          kind: 'point',
          x: def.originX + def.gx * def.unit,
          y: def.originY - def.gy * def.unit,
          gx: def.gx,
          gy: def.gy,
        };
      } else if (def.type === 'onObject') {
        const parent = evalMap[def.parentId];
        if (parent) {
          if (parent.kind === 'line') {
            val = {
              kind: 'point',
              x: parent.x1 + def.param * parent.dx,
              y: parent.y1 + def.param * parent.dy,
            };
          } else if (parent.kind === 'segment') {
            val = {
              kind: 'point',
              x: parent.x1 + def.param * (parent.x2 - parent.x1),
              y: parent.y1 + def.param * (parent.y2 - parent.y1),
            };
          } else if (parent.kind === 'circle') {
            val = {
              kind: 'point',
              x: parent.x + parent.r * Math.cos(def.param),
              y: parent.y + parent.r * Math.sin(def.param),
            };
          }
        }
      } else if (def.type === 'intersect') {
        const a = evalMap[def.obj1Id];
        const b = evalMap[def.obj2Id];
        const pts = computeIntersections(a, b);
        const pick = pts[def.index] || (pts.length === 1 && def.index === 0 ? pts[0] : null);
        if (pick) val = { kind: 'point', x: pick.x, y: pick.y };
      } else if (def.type === 'midpoint') {
        const p1 = evalMap[def.p1Id];
        const p2 = evalMap[def.p2Id];
        if (p1 && p2) {
          val = { kind: 'point', x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
        }
      } else if (def.type === 'footOfPerp') {
        const pt = evalMap[def.pointId];
        const lin = evalMap[def.lineId];
        const foot = footOfPerpendicular(pt, lin);
        if (foot) val = { kind: 'point', x: foot.x, y: foot.y };
      } else if (def.type === 'reflectPoint') {
        const pt = evalMap[def.pointId];
        const lin = evalMap[def.lineId];
        const rp = reflectPointAcrossLine(pt, lin);
        if (rp) val = { kind: 'point', x: rp.x, y: rp.y };
      }
    } else if (node.kind === 'line') {
      if (def.type === 'line') {
        val = makeLineFromPoints(evalMap[def.p1Id], evalMap[def.p2Id]);
      } else if (def.type === 'perpBisector') {
        val = perpBisectorOf(evalMap[def.p1Id], evalMap[def.p2Id]);
      } else if (def.type === 'perpLine') {
        val = perpLineThroughPoint(evalMap[def.pointId], evalMap[def.lineId]);
      }
    } else if (node.kind === 'segment') {
      if (def.type === 'segment') {
        val = makeSegmentFromPoints(evalMap[def.p1Id], evalMap[def.p2Id]);
      }
    } else if (node.kind === 'circle') {
      if (def.type === 'circle') {
        const c = evalMap[def.centerId];
        const rp = evalMap[def.radiusPointId];
        if (c && rp) {
          const r = dist(c, rp);
          if (r > EPS) val = { kind: 'circle', x: c.x, y: c.y, r };
        }
      } else if (def.type === 'compassTransfer') {
        const c = evalMap[def.centerId];
        const rc = evalMap[def.refCenterId];
        const rrp = evalMap[def.refRadiusPointId];
        if (c && rc && rrp) {
          const r = dist(rc, rrp);
          if (r > EPS) val = { kind: 'circle', x: c.x, y: c.y, r };
        }
      }
    }

    evalMap[node.id] = val;
  }

  return evalMap;
}

export function getPlayerStepIds(graph) {
  const ids = [];
  const seen = new Set();
  for (const node of graph.nodes) {
    if (node.given || node.stepId == null || node.helperOnly) continue;
    if (!seen.has(node.stepId)) {
      seen.add(node.stepId);
      ids.push(node.stepId);
    }
  }
  return ids.sort((a, b) => a - b);
}

export function getStepCount(graph) {
  return getPlayerStepIds(graph).length;
}

export function getNextStepId(graph) {
  let maxStep = 0;
  for (const node of graph.nodes) {
    if (node.stepId != null && node.stepId > maxStep) maxStep = node.stepId;
  }
  return maxStep + 1;
}

export function allocNodeId(graph, prefix = 'n') {
  const id = `${prefix}_${graph.nextId}`;
  graph.nextId += 1;
  return id;
}

export function beginStep(graph) {
  return getNextStepId(graph);
}

export function commitAction(graph, newNodes, actionMeta = {}) {
  if (!newNodes || newNodes.length === 0) return null;
  graph.undoStack.push(snapshotState(graph));
  graph.redoStack = [];
  const stepId = actionMeta.stepId ?? beginStep(graph);
  const appended = newNodes.map((n) => ({
    ...deepClone(n),
    given: false,
    stepId: n.stepId ?? stepId,
  }));
  graph.nodes.push(...appended);
  if (actionMeta.lastRadiusRef !== undefined) {
    graph.lastRadiusRef = actionMeta.lastRadiusRef
      ? deepClone(actionMeta.lastRadiusRef)
      : null;
  }
  return stepId;
}

export function undoStep(graph) {
  if (!graph.undoStack || graph.undoStack.length === 0) return false;
  graph.redoStack.push(snapshotState(graph));
  const prev = graph.undoStack.pop();
  graph.nodes = prev.nodes;
  graph.nextId = prev.nextId;
  graph.lastRadiusRef = prev.lastRadiusRef;
  return true;
}

export function redoStep(graph) {
  if (!graph.redoStack || graph.redoStack.length === 0) return false;
  graph.undoStack.push(snapshotState(graph));
  const next = graph.redoStack.pop();
  graph.nodes = next.nodes;
  graph.nextId = next.nextId;
  graph.lastRadiusRef = next.lastRadiusRef;
  return true;
}

export function resetPlayerObjects(graph) {
  const hasPlayer = graph.nodes.some((n) => !n.given);
  if (!hasPlayer) return false;
  graph.undoStack.push(snapshotState(graph));
  graph.redoStack = [];
  graph.nodes = graph.nodes.filter((n) => n.given);
  graph.lastRadiusRef = null;
  return true;
}

export function isDuplicateObject(graph, evalMap, candidateObj, tol = 2.5) {
  if (!candidateObj) return false;
  for (const node of graph.nodes) {
    const val = evalMap[node.id];
    if (!val) continue;
    if (candidateObj.kind === 'point' && val.kind === 'point') {
      if (isPointNear(val, candidateObj, tol)) return true;
    } else if (candidateObj.kind === 'line' && (val.kind === 'line' || val.kind === 'segment')) {
      if (val.kind === 'line' && isLineCoincident(val, candidateObj, 0.018, tol)) return true;
    } else if (candidateObj.kind === 'circle' && val.kind === 'circle') {
      if (isCircleCoincident(val, candidateObj, tol)) return true;
    }
  }
  return false;
}

export function collectAllIntersections(graph, evalMap, bounds = DEFAULT_BOUNDS) {
  const nonPoints = graph.nodes.filter(
    (n) => (n.kind === 'line' || n.kind === 'segment' || n.kind === 'circle') && evalMap[n.id] && !n.noSnap
  );
  const existingPoints = graph.nodes
    .filter((n) => n.kind === 'point' && evalMap[n.id])
    .map((n) => evalMap[n.id]);

  const found = [];
  for (let i = 0; i < nonPoints.length; i += 1) {
    const n1 = nonPoints[i];
    const o1 = evalMap[n1.id];
    for (let j = i + 1; j < nonPoints.length; j += 1) {
      const n2 = nonPoints[j];
      const o2 = evalMap[n2.id];
      const pts = computeIntersections(o1, o2);
      for (let idx = 0; idx < pts.length; idx += 1) {
        const pt = pts[idx];
        if (
          pt.x < bounds.minX ||
          pt.x > bounds.maxX ||
          pt.y < bounds.minY ||
          pt.y > bounds.maxY
        ) {
          continue;
        }
        if (existingPoints.some((ep) => isPointNear(ep, pt, 2.5))) continue;
        if (found.some((fp) => isPointNear(fp, pt, 2.5))) continue;
        found.push({
          x: pt.x,
          y: pt.y,
          obj1Id: n1.id,
          obj2Id: n2.id,
          index: idx,
        });
      }
    }
  }
  return found;
}

export function nearestPointOnObject(worldX, worldY, node, val) {
  if (!val) return null;
  const cursor = { x: worldX, y: worldY };
  if (val.kind === 'line') {
    const proj = projectPointOnLine(cursor, val);
    return {
      x: proj.x,
      y: proj.y,
      d: Math.abs(proj.signedDist),
      param: proj.t,
      parentId: node.id,
      parentKind: 'line',
    };
  }
  if (val.kind === 'segment') {
    const proj = projectPointOnLine(cursor, val);
    const clampedT = Math.max(0, Math.min(val.len, proj.t));
    const px = val.x1 + clampedT * val.dx;
    const py = val.y1 + clampedT * val.dy;
    return {
      x: px,
      y: py,
      d: dist(cursor, { x: px, y: py }),
      param: clampedT / val.len,
      parentId: node.id,
      parentKind: 'segment',
    };
  }
  if (val.kind === 'circle') {
    const dx = worldX - val.x;
    const dy = worldY - val.y;
    const len = Math.hypot(dx, dy);
    const angle = len < EPS ? 0 : Math.atan2(dy, dx);
    const px = val.x + val.r * Math.cos(angle);
    const py = val.y + val.r * Math.sin(angle);
    return {
      x: px,
      y: py,
      d: Math.abs(len - val.r),
      param: angle,
      parentId: node.id,
      parentKind: 'circle',
    };
  }
  return null;
}

export function computeTouchTolerances(cssPerWorld = 1, isTouch = false) {
  if (!isTouch) {
    return {
      pointTol: 16,
      intersectTol: 15,
      onObjectTol: 12,
      lineTol: 14,
      gridTol: 26,
      sameRadiusTol: 10,
      dragTol: 22,
    };
  }
  const scale = Math.max(0.25, Math.min(2.0, cssPerWorld || 1));
  return {
    pointTol: Math.min(38, Math.max(22, 28 / scale)),
    intersectTol: Math.min(36, Math.max(20, 26 / scale)),
    onObjectTol: Math.min(28, Math.max(16, 20 / scale)),
    lineTol: Math.min(32, Math.max(18, 24 / scale)),
    gridTol: 26,
    sameRadiusTol: Math.min(22, Math.max(14, 16 / scale)),
    dragTol: Math.min(44, Math.max(28, 34 / scale)),
  };
}

export function findSnapTarget(graph, evalMap, worldX, worldY, options = {}) {
  const pointTol = options.pointTol ?? 16;
  const intersectTol = options.intersectTol ?? 15;
  const onObjectTol = options.onObjectTol ?? 12;
  const gridTol = options.gridTol ?? 22;
  const sameRadiusTol = options.sameRadiusTol ?? 10;
  const bounds = options.bounds ?? DEFAULT_BOUNDS;
  const cursor = { x: worldX, y: worldY };

  // 1. Existing points
  let bestPoint = null;
  let bestPointD = pointTol;
  for (const node of graph.nodes) {
    if (node.kind !== 'point' || node.hidden || node.noSnap) continue;
    const val = evalMap[node.id];
    if (!val) continue;
    if (options.filterPoint && !options.filterPoint(node, val)) continue;
    const d = dist(cursor, val);
    if (d <= bestPointD) {
      bestPointD = d;
      bestPoint = {
        snapKind: 'point',
        pointId: node.id,
        x: val.x,
        y: val.y,
        d,
        node,
      };
    }
  }
  if (bestPoint) return bestPoint;

  // 2. Virtual intersections (unless disabled)
  if (!options.skipIntersections) {
    const virtuals = collectAllIntersections(graph, evalMap, bounds);
    let bestInt = null;
    let bestIntD = intersectTol;
    for (const v of virtuals) {
      const d = dist(cursor, v);
      if (d <= bestIntD) {
        bestIntD = d;
        bestInt = {
          snapKind: 'intersect',
          obj1Id: v.obj1Id,
          obj2Id: v.obj2Id,
          index: v.index,
          x: v.x,
          y: v.y,
          d,
        };
      }
    }
    if (bestInt) return bestInt;
  }

  // 3. Coordinate grid lattice point
  if (options.grid) {
    const { originX, originY, unit, minGx, maxGx, minGy, maxGy } = options.grid;
    const gx = Math.round((worldX - originX) / unit);
    const gy = Math.round((originY - worldY) / unit);
    if (gx >= minGx && gx <= maxGx && gy >= minGy && gy <= maxGy) {
      const px = originX + gx * unit;
      const py = originY - gy * unit;
      const d = dist(cursor, { x: px, y: py });
      if (d <= gridTol) {
        return {
          snapKind: 'grid',
          gx,
          gy,
          x: px,
          y: py,
          d,
        };
      }
    }
  }

  // 4. Same-radius compass snap when picking radius point for circle tool
  if (
    options.tool === 'circle' &&
    options.centerPos &&
    graph.lastRadiusRef &&
    evalMap[graph.lastRadiusRef.refCenterId] &&
    evalMap[graph.lastRadiusRef.refRadiusPointId]
  ) {
    const rc = evalMap[graph.lastRadiusRef.refCenterId];
    const rrp = evalMap[graph.lastRadiusRef.refRadiusPointId];
    const lastR = dist(rc, rrp);
    const curR = dist(cursor, options.centerPos);
    if (lastR > EPS && Math.abs(curR - lastR) <= sameRadiusTol) {
      const ang = Math.atan2(worldY - options.centerPos.y, worldX - options.centerPos.x);
      return {
        snapKind: 'sameRadius',
        refCenterId: graph.lastRadiusRef.refCenterId,
        refRadiusPointId: graph.lastRadiusRef.refRadiusPointId,
        r: lastR,
        x: options.centerPos.x + lastR * Math.cos(ang),
        y: options.centerPos.y + lastR * Math.sin(ang),
        d: Math.abs(curR - lastR),
      };
    }
  }

  // 5. Nearest point on line / segment / circle
  if (!options.skipOnObject) {
    let bestObj = null;
    let bestObjD = onObjectTol;
    for (const node of graph.nodes) {
      if (node.kind === 'point' || node.hidden || node.noSnap) continue;
      if (options.filterObject && !options.filterObject(node, evalMap[node.id])) continue;
      const hit = nearestPointOnObject(worldX, worldY, node, evalMap[node.id]);
      if (hit && hit.d <= bestObjD) {
        bestObjD = hit.d;
        bestObj = {
          snapKind: 'onObject',
          parentId: hit.parentId,
          parentKind: hit.parentKind,
          param: hit.param,
          x: hit.x,
          y: hit.y,
          d: hit.d,
          node,
        };
      }
    }
    if (bestObj) return bestObj;
  }

  // 6. Free point
  return {
    snapKind: 'free',
    x: worldX,
    y: worldY,
    d: 0,
  };
}

export function findNearestLine(graph, evalMap, worldX, worldY, tol = 14) {
  let best = null;
  let bestD = tol;
  for (const node of graph.nodes) {
    if ((node.kind !== 'line' && node.kind !== 'segment') || node.hidden || node.noSnap) continue;
    const hit = nearestPointOnObject(worldX, worldY, node, evalMap[node.id]);
    if (hit && hit.d <= bestD) {
      bestD = hit.d;
      best = {
        lineId: node.id,
        node,
        val: evalMap[node.id],
        x: hit.x,
        y: hit.y,
        d: hit.d,
      };
    }
  }
  return best;
}

// Deterministic non-collinear perturbation offsets applied to level free points
const PERTURB_SETS = [
  [
    { dx: 14, dy: -9 },
    { dx: -11, dy: 13 },
    { dx: -13, dy: -10 },
  ],
  [
    { dx: -16, dy: 7 },
    { dx: 12, dy: 11 },
    { dx: 10, dy: -15 },
  ],
  [
    { dx: 9, dy: 16 },
    { dx: -15, dy: -8 },
    { dx: 13, dy: 9 },
  ],
];

export function verifyWithPerturbations(graph, levelDef) {
  const nominalMap = evaluateGraph(graph);
  const nominal = levelDef.matchEvaluated(graph, nominalMap, null);

  if (!nominal || !nominal.matched) {
    return {
      solved: false,
      eyeballed: false,
      matchedIds: [],
      almostThere: Boolean(nominal && nominal.almostThere),
      feedback: (nominal && nominal.feedback) || '',
      evalMap: nominalMap,
    };
  }

  // Coordinate-grid levels rely on discrete integer choices rather than free dragging
  if (levelDef.coordinateMode || !levelDef.perturbIds || levelDef.perturbIds.length === 0) {
    return {
      solved: true,
      eyeballed: false,
      matchedIds: nominal.matchedIds || [],
      almostThere: false,
      feedback: nominal.feedback || '',
      evalMap: nominalMap,
    };
  }

  let validRuns = 0;
  let passedRuns = 0;
  for (let s = 0; s < PERTURB_SETS.length; s += 1) {
    const offsets = PERTURB_SETS[s];
    const overrides = Object.create(null);
    for (let i = 0; i < levelDef.perturbIds.length; i += 1) {
      const pid = levelDef.perturbIds[i];
      const base = nominalMap[pid];
      if (!base) continue;
      const off = offsets[i % offsets.length];
      overrides[pid] = { x: base.x + off.dx, y: base.y + off.dy };
    }
    const pMap = evaluateGraph(graph, overrides);
    // Skip pathological perturbation if target itself became undefined
    const targetOk =
      !levelDef.isPerturbationValid || levelDef.isPerturbationValid(pMap);
    if (!targetOk) continue;

    validRuns += 1;
    const pRes = levelDef.matchEvaluated(graph, pMap, nominal.matchedIds);
    if (pRes && pRes.matched) {
      passedRuns += 1;
    }
  }

  if (validRuns >= 2 && passedRuns === validRuns) {
    return {
      solved: true,
      eyeballed: false,
      matchedIds: nominal.matchedIds || [],
      almostThere: false,
      feedback: '',
      evalMap: nominalMap,
    };
  }

  return {
    solved: false,
    eyeballed: true,
    matchedIds: nominal.matchedIds || [],
    almostThere: true,
    feedback: '目测落点会随地形偏移！请用尺规交点把它真正锁定。',
    evalMap: nominalMap,
  };
}
