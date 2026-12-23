import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRowTypes,
  generateActMap,
  findMapNode,
  getAvailableNextNodeIds
} from "../src/map.js";

test("buildRowTypes preserves structural guarantees", () => {
  assert.deepEqual(buildRowTypes(0), ["battle", "battle", "battle"]);
  assert.ok(buildRowTypes(1).includes("event"));
  assert.ok(buildRowTypes(2).includes("elite"));
  assert.ok(buildRowTypes(3).includes("campfire"));
  assert.ok(buildRowTypes(3).includes("shop"));
  assert.ok(buildRowTypes(4).includes("elite"));
  assert.deepEqual(buildRowTypes(6), ["boss"]);
});

test("generateActMap produces 50 valid 7-layer DAGs with zero dead ends, orphans, or crossings", () => {
  for (let trial = 0; trial < 50; trial++) {
    const act = (trial % 3) + 1;
    const map = generateActMap(act);
    assert.equal(map.act, act);
    assert.equal(map.rows.length, 7);
    assert.equal(map.currentNodeId, "r0c1");
    assert.equal(map.rows[0][1].visited, true);
    assert.equal(map.rows[0][1].next.length, 3);
    assert.equal(map.rows[6].length, 1);
    assert.equal(map.rows[6][0].type, "boss");

    // Helper queries
    assert.equal(findMapNode(map, "r0c1")?.id, "r0c1");
    assert.equal(findMapNode(map, "missing"), null);
    assert.equal(getAvailableNextNodeIds(map).length, 3);

    for (let r = 1; r <= 4; r++) {
      const cur = map.rows[r];
      const nxt = map.rows[r + 1];
      const inDeg = new Map(nxt.map((n) => [n.id, 0]));
      const nextColsList = cur.map((node) => {
        assert.ok(node.next.length >= 1, `dead end at ${node.id}`);
        return node.next.map((id) => {
          inDeg.set(id, (inDeg.get(id) || 0) + 1);
          return Number(id.split("c")[1]);
        });
      });

      for (const [id, deg] of inDeg.entries()) {
        assert.ok(deg >= 1, `orphan node ${id}`);
      }

      for (let i = 0; i < nextColsList.length; i++) {
        for (let j = i + 1; j < nextColsList.length; j++) {
          assert.ok(
            Math.max(...nextColsList[i]) <= Math.min(...nextColsList[j]),
            `crossing edge on row ${r}`
          );
        }
      }
    }

    for (const node of map.rows[5]) {
      assert.deepEqual(node.next, ["r6c1"]);
    }
  }
});
