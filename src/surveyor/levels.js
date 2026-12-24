// Level definitions, tool metadata, theorem codex, and geometric matchers
// for 《失落测绘局：镜湖之城》（人教版八年级上册 · 第十三章 轴对称）.
// Strictly avoids Pythagorean theorem / square-root notation in all user-facing copy.

import {
  circumcenterOf,
  collectAllIntersections,
  computeIntersections,
  dist,
  footOfPerpendicular,
  isLineCoincident,
  isPointNear,
  makeLineFromPoints,
  perpBisectorOf,
  projectPointOnLine,
  reflectPointAcrossLine,
} from './geometry-engine.js';

export const VIEWBOX = Object.freeze({ width: 900, height: 540 });

export const TOOLS = Object.freeze([
  {
    id: 'drag',
    name: '拖拽检验',
    shortcut: '1',
    desc: '拖动地标验证图形是否始终成立',
    alwaysUnlocked: true,
  },
  {
    id: 'point',
    name: '标桩',
    shortcut: '2',
    desc: '在交点、线上或星图格点打下桩点',
    alwaysUnlocked: true,
  },
  {
    id: 'line',
    name: '直尺',
    shortcut: '3',
    desc: '过任意两点画出一条直线',
    alwaysUnlocked: true,
  },
  {
    id: 'circle',
    name: '圆规',
    shortcut: '4',
    desc: '以一点为圆心，拉到另一点作圆',
    alwaysUnlocked: true,
  },
  {
    id: 'perpBisector',
    name: '中垂规',
    shortcut: '5',
    desc: '选两点，一键作出它们的垂直平分线',
    unlockAfter: '3-1',
  },
  {
    id: 'perpLine',
    name: '垂线锤',
    shortcut: '6',
    desc: '选一条线与一点（顺序任意），作垂线',
    unlockAfter: '3-3',
  },
  {
    id: 'reflect',
    name: '镜像笔',
    shortcut: '7',
    desc: '选对称轴与一点（顺序任意），标出对称点',
    unlockAfter: '3-3',
  },
]);

export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

export function computeStars(level, steps, wrongClicks = 0) {
  if (level.coordinateMode) {
    if (wrongClicks <= 0) return 3;
    if (wrongClicks <= 2) return 2;
    return 1;
  }
  const [s3, s2] = level.starSteps || [3, 5];
  if (steps <= s3) return 3;
  if (steps <= s2) return 2;
  return 1;
}

function getCandidatePlayerPoints(graph, evalMap, lockedIds = null) {
  const out = [];
  for (const node of graph.nodes) {
    if (node.given || node.kind !== 'point' || node.helperOnly) continue;
    if (lockedIds && !lockedIds.includes(node.id)) continue;
    const val = evalMap[node.id];
    if (val) out.push({ node, val });
  }
  return out;
}

function getCandidatePlayerLines(graph, evalMap, lockedIds = null) {
  const out = [];
  for (const node of graph.nodes) {
    if (node.given || node.kind !== 'line') continue;
    if (lockedIds && !lockedIds.includes(node.id)) continue;
    const val = evalMap[node.id];
    if (val) out.push({ node, val });
  }
  return out;
}

export function computeDrinkingHorseOptimal(evalMap) {
  const A = evalMap.A;
  const B = evalMap.B;
  const river = evalMap.river_l;
  if (!A || !B || !river) return null;
  const APrime = reflectPointAcrossLine(A, river);
  const BPrime = reflectPointAcrossLine(B, river);
  const lineAB = makeLineFromPoints(APrime, B);
  if (!lineAB) return null;
  const hits = computeIntersections(lineAB, river);
  if (!hits.length) return null;
  return { A, B, APrime, BPrime, river, P: hits[0] };
}

export const LEVELS = [
  {
    id: '3-1',
    code: '3-1',
    title: '公平集市',
    theme: 'lake',
    commission: '青石村与白芦村要共建一条集市大道，让大道上任意一点到两村的距离都一样远。',
    goalTag: '画出线段 AB 的垂直平分线',
    availableTools: ['drag', 'point', 'line', 'circle'],
    unlocks: ['perpBisector'],
    starSteps: [3, 5],
    perturbIds: ['A', 'B'],
    autoGhostOnFirstVisit: true,
    ghostSteps: [
      {
        type: 'circle',
        centerId: 'A',
        radiusPointId: 'B',
        label: '第 1 步：用【圆规】以 A 为圆心、AB 为半径画圆',
      },
      {
        type: 'circle',
        centerId: 'B',
        radiusPointId: 'A',
        label: '第 2 步：以 B 为圆心、BA 为半径画圆，得到两个等距交点',
      },
      {
        type: 'lineThroughCircleIntersects',
        c1: { centerId: 'A', radiusPointId: 'B' },
        c2: { centerId: 'B', radiusPointId: 'A' },
        label: '第 3 步：用【直尺】连接两圆的上下两个交点',
      },
    ],
    hints: [
      '想一想：哪两段半径相等的圆弧交点，到 A 和 B 的距离一定一样长？',
      '用【圆规】分别以 A 和 B 为圆心、以 AB 为半径（或相同的大于一半的长度）画两个圆。',
      '开启上方【影子笔迹】，跟着虚影画两圆再连交点即可 3 步三星通关！',
    ],
    proofSummary: '两圆半径相同，上下交点到 A、B 的距离都相等；两点确定一条直线，所以连线恰好是线段 AB 的垂直平分线，线上处处到两村等距。',
    exploreTip: '试试切到【拖拽检验】，拖动 A 或 B 村，看看集市大道是否始终垂直平分 AB！',
    initialNodes: [
      {
        id: 'A',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'village',
        label: 'A',
        sublabel: '青石村',
        labelPos: 'below',
        def: { type: 'free', x: 340, y: 285 },
      },
      {
        id: 'B',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'village',
        label: 'B',
        sublabel: '白芦村',
        labelPos: 'below',
        def: { type: 'free', x: 560, y: 255 },
      },
      {
        id: 'seg_AB',
        kind: 'segment',
        given: true,
        style: 'given-dashed',
        def: { type: 'segment', p1Id: 'A', p2Id: 'B' },
      },
    ],
    matchEvaluated(graph, evalMap, lockedIds = null) {
      const A = evalMap.A;
      const B = evalMap.B;
      const target = perpBisectorOf(A, B);
      if (!target) return { matched: false, matchedIds: [] };
      const lines = getCandidatePlayerLines(graph, evalMap, lockedIds);
      for (const { node, val } of lines) {
        if (isLineCoincident(val, target, 0.02, 3.0)) {
          return { matched: true, matchedIds: [node.id] };
        }
      }
      return {
        matched: false,
        matchedIds: [],
        almostThere: lines.length > 0,
        feedback: lines.length > 0 ? '这条道路还没能平分两村，试着点击【试测验证】看看哪边走得更远。' : '',
      };
    },
    testCandidate(graph, evalMap) {
      const A = evalMap.A;
      const B = evalMap.B;
      const lines = getCandidatePlayerLines(graph, evalMap);
      if (lines.length === 0) {
        return { ok: false, message: '请先用【直尺】画出一条集市大道，再试测马车距离！' };
      }
      const line = lines[lines.length - 1].val;
      const mid = { x: (A.x + B.x) * 0.5, y: (A.y + B.y) * 0.5 };
      const sample = footOfPerpendicular(mid, line);
      const dA = Math.round(dist(sample, A));
      const dB = Math.round(dist(sample, B));
      const diff = Math.abs(dA - dB);
      if (diff <= 3) {
        return { ok: false, sample, dA, dB, message: '这个位置很接近了！请确保连线来自两圆交点以彻底锁定。' };
      }
      const farVillage = dA > dB ? '青石村' : '白芦村';
      return {
        ok: false,
        sample,
        dA,
        dB,
        message: `${farVillage}村民喊道：“太偏啦！到 A 村约 ${dA} 步，到 B 村约 ${dB} 步！”`,
      };
    },
    describeStep(node) {
      if (node.kind === 'circle') return '作等距辅助圆，找出到两端距离相等的位置。';
      if (node.kind === 'line') return '连接两处等距交点，确定线段 AB 的垂直平分线！';
      return '标记关键交点。';
    },
  },

  {
    id: '3-2',
    code: '3-2',
    title: '三村钟楼',
    theme: 'meadow',
    commission: '南溪、东渡、北林三座村庄想合建一座钟楼，让钟声同时传到三村（到 A、B、C 距离相等）。',
    goalTag: '找出到 A、B、C 三点等距的钟楼位置',
    availableTools: ['drag', 'point', 'line', 'circle', 'perpBisector'],
    unlocks: [],
    starSteps: [3, 5],
    perturbIds: ['A', 'B', 'C'],
    hints: [
      '刚刚解锁的【中垂规】可以一键画出两村的公平界线，试着用它连接两对村庄！',
      '分别作出 AB 与 BC 的垂直平分线，两线交点到 A、B、C 三点距离一定相等。',
      '最后切换到【标桩】工具，点击两条中垂线的交点落成钟楼！',
    ],
    proofSummary: '中垂线上任意一点到两端等距：两条中垂线的交点既满足 OA = OB，又满足 OB = OC，于是 OA = OB = OC，第三条中垂线也必定经过这里！',
    exploreTip: '试试切到【拖拽检验】，把北林村 C 往下拖成钝角三角形，看看钟楼会跑到三角形哪一边！',
    initialNodes: [
      {
        id: 'A',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'village',
        label: 'A',
        sublabel: '南溪村',
        def: { type: 'free', x: 250, y: 370 },
      },
      {
        id: 'B',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'village',
        label: 'B',
        sublabel: '东渡村',
        def: { type: 'free', x: 630, y: 390 },
      },
      {
        id: 'C',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'village',
        label: 'C',
        sublabel: '北林村',
        labelPos: 'above',
        def: { type: 'free', x: 420, y: 135 },
      },
      { id: 'seg_AB', kind: 'segment', given: true, style: 'given-dashed', def: { type: 'segment', p1Id: 'A', p2Id: 'B' } },
      { id: 'seg_BC', kind: 'segment', given: true, style: 'given-dashed', def: { type: 'segment', p1Id: 'B', p2Id: 'C' } },
      { id: 'seg_CA', kind: 'segment', given: true, style: 'given-dashed', def: { type: 'segment', p1Id: 'C', p2Id: 'A' } },
    ],
    isPerturbationValid(pMap) {
      return Boolean(circumcenterOf(pMap.A, pMap.B, pMap.C));
    },
    getTargetPoint(evalMap) {
      return circumcenterOf(evalMap.A, evalMap.B, evalMap.C);
    },
    findUnmarkedTargetIntersection(graph, evalMap) {
      const target = circumcenterOf(evalMap.A, evalMap.B, evalMap.C);
      if (!target) return null;
      const pts = getCandidatePlayerPoints(graph, evalMap);
      if (pts.some(({ val }) => isPointNear(val, target, 3.5))) return null;
      const virtuals = collectAllIntersections(graph, evalMap);
      return virtuals.find((v) => isPointNear(v, target, 3.5)) || null;
    },
    matchEvaluated(graph, evalMap, lockedIds = null) {
      const target = circumcenterOf(evalMap.A, evalMap.B, evalMap.C);
      if (!target) return { matched: false, matchedIds: [] };
      const pts = getCandidatePlayerPoints(graph, evalMap, lockedIds);
      for (const { node, val } of pts) {
        if (isPointNear(val, target, 3.0)) {
          return { matched: true, matchedIds: [node.id] };
        }
      }
      return {
        matched: false,
        matchedIds: [],
        almostThere: Boolean(this.findUnmarkedTargetIntersection(graph, evalMap)),
      };
    },
    testCandidate(graph, evalMap) {
      const pts = getCandidatePlayerPoints(graph, evalMap);
      if (pts.length === 0) {
        return { ok: false, message: '请先用【标桩】在地图上标出你找到的钟楼位置！' };
      }
      const p = pts[pts.length - 1].val;
      const dA = Math.round(dist(p, evalMap.A));
      const dB = Math.round(dist(p, evalMap.B));
      const dC = Math.round(dist(p, evalMap.C));
      return {
        ok: false,
        sample: p,
        radii: [dA, dB, dC],
        message: `钟声没能同时到达：到 A 约 ${dA}、到 B 约 ${dB}、到 C 约 ${dC} 步。`,
      };
    },
    describeStep(node) {
      if (node.def.type === 'perpBisector') return '作出一条边的垂直平分线，锁定两侧等距轨迹。';
      if (node.kind === 'point') return '标出两线交点 O，钟楼到三村的距离完全相等！';
      if (node.kind === 'circle') return '作辅助圆寻找垂直平分线交点。';
      return '连接交点作出中垂线。';
    },
  },

  {
    id: '3-3',
    code: '3-3',
    title: '镜湖倒影',
    theme: 'mirror',
    commission: '雾气遮住了镜湖水面，请找出北岸古塔尖顶 A 关于岸线 l 的对称倒影 A′。',
    goalTag: '作出点 A 关于直线 l 的轴对称点 A′',
    availableTools: ['drag', 'point', 'line', 'circle', 'perpBisector'],
    unlocks: ['perpLine', 'reflect'],
    starSteps: [3, 5],
    perturbIds: ['A', 'L1', 'L2'],
    hints: [
      '岸线 l 上有两个浮标 P、Q。任何在对称轴上的点，到 A 和倒影 A′ 的距离都相等！',
      '试试用【圆规】：以 P 为圆心过 A 画圆，再以 Q 为圆心过 A 画圆，另一个交点是什么？',
      '两圆除了 A 之外的下方交点正是 A′，用【标桩】点下它即可 3 步过关！',
    ],
    proofSummary: '对称轴上的每个浮标 P、Q 到 A 与对称点 A′ 的距离相等，因此两圆的交点 A′ 与 A 关于直线 l 完全对称（l 垂直平分 AA′）。',
    exploreTip: '通关后你已解锁【垂线锤】与【镜像笔】！试试拖动浮标 P、Q 或古塔 A 观察倒影如何跟随。',
    initialNodes: [
      {
        id: 'L1',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'buoy',
        label: 'P',
        sublabel: '西浮标',
        def: { type: 'free', x: 180, y: 315 },
      },
      {
        id: 'L2',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'buoy',
        label: 'Q',
        sublabel: '东浮标',
        def: { type: 'free', x: 700, y: 245 },
      },
      {
        id: 'axis_l',
        kind: 'line',
        given: true,
        role: 'mirror',
        label: 'l',
        style: 'mirror-axis',
        def: { type: 'line', p1Id: 'L1', p2Id: 'L2' },
      },
      {
        id: 'A',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'tower',
        label: 'A',
        sublabel: '古塔尖顶',
        def: { type: 'free', x: 390, y: 135 },
      },
    ],
    isPerturbationValid(pMap) {
      return Boolean(pMap.axis_l && reflectPointAcrossLine(pMap.A, pMap.axis_l));
    },
    getTargetPoint(evalMap) {
      return reflectPointAcrossLine(evalMap.A, evalMap.axis_l);
    },
    findUnmarkedTargetIntersection(graph, evalMap) {
      const target = this.getTargetPoint(evalMap);
      if (!target) return null;
      const pts = getCandidatePlayerPoints(graph, evalMap);
      if (pts.some(({ val }) => isPointNear(val, target, 3.5))) return null;
      const virtuals = collectAllIntersections(graph, evalMap);
      return virtuals.find((v) => isPointNear(v, target, 3.5)) || null;
    },
    matchEvaluated(graph, evalMap, lockedIds = null) {
      const target = this.getTargetPoint(evalMap);
      if (!target) return { matched: false, matchedIds: [] };
      const pts = getCandidatePlayerPoints(graph, evalMap, lockedIds);
      for (const { node, val } of pts) {
        if (isPointNear(val, target, 3.0)) {
          return { matched: true, matchedIds: [node.id] };
        }
      }
      return {
        matched: false,
        matchedIds: [],
        almostThere: Boolean(this.findUnmarkedTargetIntersection(graph, evalMap)),
      };
    },
    testCandidate(graph, evalMap) {
      const pts = getCandidatePlayerPoints(graph, evalMap);
      if (pts.length === 0) {
        return { ok: false, message: '请先用【标桩】标出湖面另一侧的倒影 A′！' };
      }
      const p = pts[pts.length - 1].val;
      const target = this.getTargetPoint(evalMap);
      const err = Math.round(dist(p, target));
      return {
        ok: false,
        sample: p,
        target,
        message: `倒影位置偏了约 ${err} 步！检查连线 AA′ 是否与岸线 l 垂直且等距。`,
      };
    },
    describeStep(node) {
      if (node.kind === 'circle') return '以对称轴上的点为圆心过 A 画圆，保持到对称轴两侧距离相等。';
      if (node.kind === 'point') return '标出对称交点 A′，古塔倒影清晰浮现！';
      return '画出辅助直线帮助确定对称位置。';
    },
  },

  {
    id: '3-4',
    code: '3-4',
    title: '星图坐标',
    theme: 'star',
    coordinateMode: true,
    commission: '古代星盘缺了一半星象，请按坐标规律点亮对称星辰（先关于 y 轴，再关于 x 轴）。',
    goalTag: '在网格上点出轴对称星辰坐标',
    availableTools: ['point'],
    unlocks: ['coordCompass'],
    grid: {
      originX: 450,
      originY: 270,
      unit: 54,
      minGx: -7,
      maxGx: 7,
      minGy: -4,
      maxGy: 4,
    },
    phases: [
      {
        id: 'y-axis',
        axis: 'y',
        prompt: '第一阶段：关于 y 轴对称，点亮右侧 3 颗星辰',
        givens: [
          { id: 'S1', gx: -5, gy: 1, label: 'A(-5,1)' },
          { id: 'S2', gx: -3, gy: 3, label: 'B(-3,3)' },
          { id: 'S3', gx: -1, gy: 1, label: 'C(-1,1)' },
        ],
        edges: [['S1', 'S2'], ['S2', 'S3'], ['S3', 'S1']],
        targets: [
          { gx: 5, gy: 1, pairId: 'S1', label: "A'(5,1)" },
          { gx: 3, gy: 3, pairId: 'S2', label: "B'(3,3)" },
          { gx: 1, gy: 1, pairId: 'S3', label: "C'(1,1)" },
        ],
      },
      {
        id: 'x-axis',
        axis: 'x',
        prompt: '第二阶段：关于 x 轴对称，点亮南天 2 颗星辰',
        givens: [
          { id: 'S4', gx: 3, gy: 3, label: "B'(3,3)" },
          { id: 'S5', gx: -4, gy: 2, label: 'D(-4,2)' },
        ],
        edges: [],
        targets: [
          { gx: 3, gy: -3, pairId: 'S4', label: "B''(3,-3)" },
          { gx: -4, gy: -2, pairId: 'S5', label: "D'(-4,-2)" },
        ],
      },
    ],
    hints: [
      '关于 y 轴对称时，点到 y 轴的距离相等，所以横坐标变号、纵坐标不变：(x, y) → (-x, y)。',
      '关于 x 轴对称时，纵坐标变号、横坐标不变：(x, y) → (x, -y)。',
      '把鼠标移到格点上观察坐标提示与虚线投影，逐一点亮目标星辰！',
    ],
    proofSummary: '关于 y 轴对称：(x, y) → (-x, y)；关于 x 轴对称：(x, y) → (x, -y)。对称轴总是垂直平分对应星辰的连线。',
    exploreTip: '星盘上每组对称星辰的横纵坐标符号变化清晰可见，记住“关于哪轴对称，哪个坐标不变”！',
    initialNodes: [],
    matchEvaluated(graph, evalMap) {
      // Used by unit tests via coordinate state helper below
      const found = getCandidatePlayerPoints(graph, evalMap);
      return { matched: found.length > 0, matchedIds: found.map((x) => x.node.id) };
    },
    describeStep() {
      return '根据对称轴翻转对应坐标符号，点亮镜像星辰！';
    },
  },

  {
    id: '3-5',
    code: '3-5',
    title: '黄金灯架',
    theme: 'cliff',
    commission: '悬崖石座 A、B 上要立起一座等边三角灯架 △ABC，并架设穿过顶点的垂直中轴支柱。',
    goalTag: '标出崖上等边顶点 C 并画出中轴对称线',
    availableTools: ['drag', 'point', 'line', 'circle', 'perpBisector', 'perpLine', 'reflect'],
    unlocks: [],
    starSteps: [3, 5],
    perturbIds: ['A', 'B'],
    hints: [
      '等边三角形三条边都相等（CA = CB = AB），先用【圆规】以 A 为圆心拉到 B 画圆！',
      '等边三角形也是等腰三角形，顶点 C 一定在底边 AB 的中垂线上！试着用【中垂规】连接 A、B。',
      '最后用【标桩】点出悬崖上方（而非崖底）的圆与中垂线交点 C，3 步就能点亮黄金灯架！',
    ],
    proofSummary: '点 C 同时在以 A、B 为圆心、AB 为半径的圆上（满足 CA = CB = AB），因此 △ABC 是等边三角形；由“三线合一”，底边 AB 的垂直平分线正是它的对称轴。',
    exploreTip: '拖动石座 A 或 B 改变坡度与跨度，观察等边三角灯架的三个 60° 内角与三线合一中轴！',
    initialNodes: [
      {
        id: 'A',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'pedestal',
        label: 'A',
        sublabel: '西石座',
        labelPos: 'below',
        def: { type: 'free', x: 345, y: 315 },
      },
      {
        id: 'B',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'pedestal',
        label: 'B',
        sublabel: '东石座',
        labelPos: 'below',
        def: { type: 'free', x: 555, y: 315 },
      },
      {
        id: 'seg_AB',
        kind: 'segment',
        given: true,
        style: 'given-solid',
        def: { type: 'segment', p1Id: 'A', p2Id: 'B' },
      },
    ],
    getEquilateralVertices(evalMap) {
      const A = evalMap.A;
      const B = evalMap.B;
      if (!A || !B) return null;
      const c1 = { kind: 'circle', x: A.x, y: A.y, r: dist(A, B) };
      const c2 = { kind: 'circle', x: B.x, y: B.y, r: dist(A, B) };
      const hits = computeIntersections(c1, c2);
      if (hits.length < 2) return null;
      const upper = hits[0].y < hits[1].y ? hits[0] : hits[1];
      const lower = hits[0].y < hits[1].y ? hits[1] : hits[0];
      return { upper, lower, axis: perpBisectorOf(A, B) };
    },
    isPerturbationValid(pMap) {
      return Boolean(this.getEquilateralVertices(pMap));
    },
    findUnmarkedTargetIntersection(graph, evalMap) {
      const info = this.getEquilateralVertices(evalMap);
      if (!info) return null;
      const pts = getCandidatePlayerPoints(graph, evalMap);
      if (pts.some(({ val }) => isPointNear(val, info.upper, 3.5))) return null;
      const virtuals = collectAllIntersections(graph, evalMap);
      return virtuals.find((v) => isPointNear(v, info.upper, 3.5)) || null;
    },
    matchEvaluated(graph, evalMap, lockedIds = null) {
      const info = this.getEquilateralVertices(evalMap);
      if (!info || !info.axis) return { matched: false, matchedIds: [] };

      const pts = getCandidatePlayerPoints(graph, evalMap, lockedIds);
      const lines = getCandidatePlayerLines(graph, evalMap, lockedIds);

      let upperPt = null;
      let hitLower = false;
      for (const item of pts) {
        if (isPointNear(item.val, info.upper, 3.0)) {
          upperPt = item;
          break;
        }
        if (isPointNear(item.val, info.lower, 4.0)) {
          hitLower = true;
        }
      }

      let axisLine = null;
      for (const item of lines) {
        if (isLineCoincident(item.val, info.axis, 0.02, 3.0)) {
          axisLine = item;
          break;
        }
      }

      if (upperPt && axisLine) {
        return { matched: true, matchedIds: [upperPt.node.id, axisLine.node.id] };
      }

      let feedback = '';
      if (hitLower && !upperPt) {
        feedback = '那是崖底倒影，灯架需要建在悬崖上方！';
      } else if (upperPt && !axisLine) {
        feedback = '顶点 C 已就位！还差穿过 C 且垂直平分 AB 的中轴支柱。';
      } else if (axisLine && !upperPt) {
        feedback = '中轴线已就位！还差用圆规确定崖上的等边顶点 C 并【标桩】。';
      }

      return {
        matched: false,
        matchedIds: [],
        almostThere: Boolean(upperPt || axisLine || this.findUnmarkedTargetIntersection(graph, evalMap)),
        feedback,
      };
    },
    testCandidate(graph, evalMap) {
      const info = this.getEquilateralVertices(evalMap);
      const pts = getCandidatePlayerPoints(graph, evalMap);
      if (pts.some(({ val }) => info && isPointNear(val, info.lower, 6))) {
        return { ok: false, message: '那是崖底倒影，灯架需要建在悬崖上方！' };
      }
      const lines = getCandidatePlayerLines(graph, evalMap);
      const hasAxis = Boolean(info && lines.some(({ val }) => isLineCoincident(val, info.axis, 0.02, 3.0)));
      const hasUpper = Boolean(info && pts.some(({ val }) => isPointNear(val, info.upper, 3.5)));
      if (!hasUpper && !hasAxis) {
        return { ok: false, message: '还需要确定崖上等边顶点 C 以及底边 AB 的中轴支柱！' };
      }
      if (!hasAxis) return { ok: false, message: '灯架顶点找到了，别忘了画出“三线合一”的垂直中轴线！' };
      return { ok: false, message: '中轴已立起，再用圆规找到 CA = CB = AB 的顶点 C 并标桩！' };
    },
    describeStep(node) {
      if (node.kind === 'circle') return '以 AB 长为半径画圆，保证顶点到两石座等长。';
      if (node.def.type === 'perpBisector' || node.kind === 'line') return '作出底边 AB 的垂直平分线，即是“三线合一”的对称轴。';
      if (node.kind === 'point') return '标出悬崖上方顶点 C，三边相等的黄金灯架成型！';
      return '完成辅助作图。';
    },
  },

  {
    id: '3-6',
    code: '3-6',
    title: '饮马渡口',
    theme: 'river',
    commission: '将军要从营地 A 出发，先到镜河 l 边饮马，再赶回城堡 B。找出总路程最短的渡口 P！',
    goalTag: '找出使 AP + PB 最短的河边渡口 P',
    availableTools: ['drag', 'point', 'line', 'circle', 'perpBisector', 'perpLine', 'reflect'],
    unlocks: [],
    starSteps: [3, 5],
    perturbIds: ['A', 'B', 'R1', 'R2'],
    hasScoutSlider: true,
    hints: [
      '折线不好比较长短，试试用【镜像笔】把营地 A（或城堡 B）翻折到镜河对岸，化折为直！',
      '两点之间线段最短：用【直尺】连接对称点 A′ 与城堡 B，河边交点就是最短渡口！',
      '切换【标桩】点下直线 A′B 与镜河 l 的交点 P；也可以先拖一拖上方“试跑测距”感受绳长变化。',
    ],
    proofSummary: '河岸 l 垂直平分 AA′，所以河边任意点 Q 都有 QA = QA′。折线 AQ + QB 等长于 QA′ + QB，当 Q 落在直连 A′B 的交点 P 时，由“两点之间线段最短”知总路程最小！',
    exploreTip: '恭喜修复镜湖之城！拖动营地 A、城堡 B 或河岸端点，看看镜像直连射线如何实时锁定最短渡口 P！',
    initialNodes: [
      {
        id: 'R1',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'buoy',
        label: 'M',
        sublabel: '西渡标',
        def: { type: 'free', x: 110, y: 325 },
      },
      {
        id: 'R2',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'buoy',
        label: 'N',
        sublabel: '东渡标',
        def: { type: 'free', x: 790, y: 255 },
      },
      {
        id: 'river_l',
        kind: 'line',
        given: true,
        role: 'river',
        label: 'l',
        style: 'river-axis',
        def: { type: 'line', p1Id: 'R1', p2Id: 'R2' },
      },
      {
        id: 'A',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'camp',
        label: 'A',
        sublabel: '将军营地',
        def: { type: 'free', x: 270, y: 155 },
      },
      {
        id: 'B',
        kind: 'point',
        given: true,
        draggable: true,
        role: 'castle',
        label: 'B',
        sublabel: '北城要塞',
        def: { type: 'free', x: 615, y: 115 },
      },
    ],
    isPerturbationValid(pMap) {
      return Boolean(computeDrinkingHorseOptimal(pMap));
    },
    getTargetPoint(evalMap) {
      const opt = computeDrinkingHorseOptimal(evalMap);
      return opt ? opt.P : null;
    },
    findUnmarkedTargetIntersection(graph, evalMap) {
      const target = this.getTargetPoint(evalMap);
      if (!target) return null;
      const pts = getCandidatePlayerPoints(graph, evalMap);
      if (pts.some(({ val }) => isPointNear(val, target, 3.5))) return null;
      const virtuals = collectAllIntersections(graph, evalMap);
      return virtuals.find((v) => isPointNear(v, target, 3.5)) || null;
    },
    matchEvaluated(graph, evalMap, lockedIds = null) {
      const target = this.getTargetPoint(evalMap);
      if (!target) return { matched: false, matchedIds: [] };
      const pts = getCandidatePlayerPoints(graph, evalMap, lockedIds);
      for (const { node, val } of pts) {
        if (isPointNear(val, target, 3.0)) {
          return { matched: true, matchedIds: [node.id] };
        }
      }
      return {
        matched: false,
        matchedIds: [],
        almostThere: Boolean(this.findUnmarkedTargetIntersection(graph, evalMap)),
      };
    },
    testCandidate(graph, evalMap) {
      const opt = computeDrinkingHorseOptimal(evalMap);
      const pts = getCandidatePlayerPoints(graph, evalMap);
      if (!opt || pts.length === 0) {
        return { ok: false, message: '请先在镜河 l 上用【标桩】标出你选的渡口 P，再试跑对比路程！' };
      }
      // Prefer latest point near river, else latest point
      const riverPts = pts
        .map((it) => ({ ...it, dRiver: Math.abs(projectPointOnLine(it.val, opt.river).signedDist) }))
        .sort((a, b) => a.dRiver - b.dRiver);
      const sample = riverPts[0].val;
      const curLen = Math.round(dist(opt.A, sample) + dist(sample, opt.B));
      const bestLen = Math.round(dist(opt.A, opt.P) + dist(opt.P, opt.B));
      const extra = curLen - bestLen;
      if (riverPts[0].dRiver > 5) {
        return {
          ok: false,
          sample,
          curLen,
          bestLen,
          message: '马儿要到镜河边才能喝到水哦！请把渡口 P 标在河岸交点上。',
        };
      }
      if (extra <= 1) {
        return {
          ok: false,
          sample,
          curLen,
          bestLen,
          message: '位置非常接近最短渡口！请用镜像连线的交点彻底锁定它。',
        };
      }
      return {
        ok: false,
        sample,
        curLen,
        bestLen,
        message: `斥候回报：走这里路程约 ${curLen} 步，比镜像直连多绕了 ${extra} 步！`,
      };
    },
    describeStep(node) {
      if (node.def.type === 'reflectPoint') return '利用轴对称镜像，把河同侧的目标点翻折到对岸，将折线问题化为直线！';
      if (node.kind === 'line') return '连结镜像点与另一点，利用“两点之间线段最短”切出渡口位置。';
      if (node.kind === 'point') return '标出与镜河的交点 P，最短饮马路径已锁定！';
      return '完成辅助尺规作图。';
    },
  },
];

export const LEVEL_BY_ID = Object.fromEntries(LEVELS.map((l) => [l.id, l]));

export const THEOREM_CODEX = [
  {
    id: 'perp-bisector',
    title: '垂直平分线定理',
    levelId: '3-1',
    unlockHint: '通关 3-1 公平集市解锁',
    statement: '线段垂直平分线上的点，到这条线段两个端点的距离相等；反之亦然。',
    intuition: '两条等半径圆弧相交得到的点，到两端距离天然一样远，连起来就是“公平分界线”。',
    svg: `<svg viewBox="0 0 120 76" aria-hidden="true">
      <line x1="20" y1="46" x2="100" y2="46" stroke="#1a334d" stroke-width="2" stroke-dasharray="4 3"/>
      <line x1="60" y1="8" x2="60" y2="68" stroke="#1d7c63" stroke-width="2.5"/>
      <path d="M20 46 L60 18 L100 46" fill="none" stroke="#c98a2c" stroke-width="1.8"/>
      <rect x="60" y="39" width="7" height="7" fill="none" stroke="#1d7c63" stroke-width="1.4"/>
      <circle cx="20" cy="46" r="3.5" fill="#1a334d"/><circle cx="100" cy="46" r="3.5" fill="#1a334d"/>
      <circle cx="60" cy="18" r="3.5" fill="#c98a2c"/>
    </svg>`,
  },
  {
    id: 'circumcenter',
    title: '三边中垂线共点',
    levelId: '3-2',
    unlockHint: '通关 3-2 三村钟楼解锁',
    statement: '三角形三条边的垂直平分线相交于一点，该点到三个顶点的距离相等。',
    intuition: '锐角三角形交点在内部，直角在斜边中点，钝角会跑到三角形外部！',
    svg: `<svg viewBox="0 0 120 76" aria-hidden="true">
      <polygon points="22,60 98,62 56,14" fill="rgba(33,115,130,0.08)" stroke="#1a334d" stroke-width="1.8"/>
      <circle cx="60" cy="42" r="34" fill="none" stroke="#c98a2c" stroke-width="1.5" stroke-dasharray="4 3"/>
      <circle cx="60" cy="42" r="3.8" fill="#1d7c63"/>
      <line x1="60" y1="42" x2="22" y2="60" stroke="#c98a2c" stroke-width="1.2" opacity="0.7"/>
      <line x1="60" y1="42" x2="98" y2="62" stroke="#c98a2c" stroke-width="1.2" opacity="0.7"/>
      <line x1="60" y1="42" x2="56" y2="14" stroke="#c98a2c" stroke-width="1.2" opacity="0.7"/>
    </svg>`,
  },
  {
    id: 'axial-symmetry',
    title: '轴对称与坐标规律',
    levelId: '3-4',
    unlockHint: '通关 3-3 / 3-4 解锁',
    statement: '对称轴垂直平分对应点连线。坐标中：关于 y 轴对称横反纵同；关于 x 轴对称横同纵反。',
    intuition: '把纸沿对称轴对折，镜像两点就会完全重合！',
    svg: `<svg viewBox="0 0 120 76" aria-hidden="true">
      <line x1="60" y1="8" x2="60" y2="68" stroke="#217382" stroke-width="2"/>
      <line x1="16" y1="38" x2="104" y2="38" stroke="#1a334d" stroke-width="1.2" opacity="0.45"/>
      <line x1="30" y1="22" x2="90" y2="22" stroke="#c98a2c" stroke-width="1.6" stroke-dasharray="3 3"/>
      <circle cx="30" cy="22" r="4" fill="#1a334d"/><circle cx="90" cy="22" r="4" fill="#e2ad4b" stroke="#1a334d" stroke-width="1.2"/>
      <text x="16" y="16" font-size="9" fill="#1a334d">(-x,y)</text>
      <text x="80" y="16" font-size="9" fill="#1a334d">(x,y)</text>
    </svg>`,
  },
  {
    id: 'equilateral-horse',
    title: '三线合一与将军饮马',
    levelId: '3-6',
    unlockHint: '通关 3-5 / 3-6 解锁',
    statement: '等腰三角形顶角平分线、底边中线、底边高重合；异侧两点连线最短，同侧先对称化折为直。',
    intuition: '照镜子把同侧弯路拉成一条笔直的射线，交河岸之处就是最省力的渡口。',
    svg: `<svg viewBox="0 0 120 76" aria-hidden="true">
      <line x1="10" y1="42" x2="110" y2="42" stroke="#217382" stroke-width="3"/>
      <line x1="28" y1="16" x2="62" y2="42" stroke="#c98a2c" stroke-width="2.2"/>
      <line x1="62" y1="42" x2="94" y2="14" stroke="#c98a2c" stroke-width="2.2"/>
      <line x1="28" y1="68" x2="94" y2="14" stroke="#1d7c63" stroke-width="1.6" stroke-dasharray="4 3"/>
      <circle cx="28" cy="16" r="3.5" fill="#1a334d"/><circle cx="94" cy="14" r="3.5" fill="#1a334d"/>
      <circle cx="28" cy="68" r="3.2" fill="#217382"/><circle cx="62" cy="42" r="4" fill="#e2ad4b" stroke="#1a334d" stroke-width="1.2"/>
    </svg>`,
  },
];

export function evaluateCoordinatePhaseClick(phase, gx, gy, foundTargets) {
  const idx = phase.targets.findIndex((t) => t.gx === gx && t.gy === gy);
  if (idx === -1) {
    return { hit: false, already: false, targetIndex: -1 };
  }
  const key = `${phase.id}:${idx}`;
  if (foundTargets.has(key)) {
    return { hit: true, already: true, targetIndex: idx, key };
  }
  return { hit: true, already: false, targetIndex: idx, key, target: phase.targets[idx] };
}
