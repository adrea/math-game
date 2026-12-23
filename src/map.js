import { randPick, shuffle } from "./math-engine.js";

/* =========================================================
   7 层 DAG 分支地图生成与查询
========================================================= */
export function buildRowTypes(row) {
  if (row === 0) return ["battle", "battle", "battle"];
  if (row === 1) return shuffle(["event", randPick(["battle", "event"]), "battle"]);
  if (row === 2) return shuffle(["elite", "shop", randPick(["battle", "event"])]);
  if (row === 3) return shuffle(["campfire", "shop", randPick(["event", "battle"])]);
  if (row === 4) return shuffle(["elite", "battle", randPick(["event", "campfire"])]);
  if (row === 5) return shuffle(["campfire", "campfire", randPick(["shop", "campfire"])]);
  return ["boss"];
}

export function generateActMap(act = 1) {
  const rows = [];
  for (let r = 0; r <= 6; r++) {
    const types = buildRowTypes(r);
    if (r === 6) {
      rows.push([{ id: "r6c1", row: 6, col: 1, type: "boss", next: [], visited: false }]);
    } else {
      rows.push(types.map((type, c) => ({
        id: `r${r}c${c}`,
        row: r,
        col: c,
        type,
        next: [],
        visited: r === 0 && c === 1
      })));
    }
  }

  // Row 0 起始节点（中间 col 1）连接 Row 1 全部 3 个节点；其余两侧节点各连相邻列供展示
  rows[0][0].next = [rows[1][0].id];
  rows[0][1].next = rows[1].map((n) => n.id);
  rows[0][2].next = [rows[1][2].id];

  // Row 1..4：垂直主干保证连通，每对相邻槽位最多加一条斜边，数学上杜绝交叉
  for (let r = 1; r <= 4; r++) {
    const cur = rows[r];
    const nxt = rows[r + 1];
    const links = [new Set([0]), new Set([1]), new Set([2])];
    const roll01 = Math.random();
    if (roll01 < 0.42) links[0].add(1);
    else if (roll01 < 0.84) links[1].add(0);

    const roll12 = Math.random();
    if (roll12 < 0.42) links[1].add(2);
    else if (roll12 < 0.84) links[2].add(1);

    for (let c = 0; c < 3; c++) {
      cur[c].next = [...links[c]].sort((a, b) => a - b).map((nc) => nxt[nc].id);
    }
  }

  // Row 5 全部汇聚到 Row 6 首领
  for (let c = 0; c < 3; c++) {
    rows[5][c].next = [rows[6][0].id];
  }

  return { act, rows, currentNodeId: "r0c1" };
}

export function findMapNode(map, nodeId) {
  if (!map || !nodeId) return null;
  for (const row of map.rows) {
    for (const n of row) {
      if (n.id === nodeId) return n;
    }
  }
  return null;
}

export function getAvailableNextNodeIds(map) {
  if (!map || !map.currentNodeId) return [];
  const cur = findMapNode(map, map.currentNodeId);
  return cur ? cur.next : [];
}
