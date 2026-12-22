import test from "node:test";
import assert from "node:assert/strict";
import { taskQueue, transferSpeed } from "../src/utils/tasks.ts";

const tasks = [
  { id: 20, status: "cancelled", host_name: "PC-20" },
  { id: 18, status: "failed", host_name: "PC-18" },
  { id: 17, status: "pending", host_name: "Sala 12" },
  { id: 4, status: "active", host_mac: "AA:BB:CC:DD:EE:FF", image_name: "Windows 11" },
  { id: 1, status: "completed", active_mac: "12:34:56:78:90:AB" },
];

test("open work first without reordering the source, separate errors and cancellations", () => {
  const { rows, counts } = taskQueue(tasks, "", "all");
  assert.deepEqual(rows.map(t => t.id), [4, 17, 20, 18, 1]);
  assert.equal(tasks[0].id, 20);
  assert.equal(counts.all, 5);
  assert.deepEqual(taskQueue(tasks, "pc-", "failed").rows, [tasks[1]]);
  assert.deepEqual(taskQueue(tasks, "pc-", "cancelled").rows, [tasks[0]]);
  assert.equal(taskQueue(tasks, "pc-", "active").counts.all, 2);
});

test("exact task ID and searches for image, main and active MACs", () => {
  for (const [q, id] of [["#1", 1], ["windows", 4], ["aa-bb-cc", 4], ["7890ab", 1], [" sala ", 17]]) {
    assert.deepEqual(taskQueue(tasks, q, "all").rows.map(t => t.id), [id]);
  }
});

test("decimal network speed with local formatting", () => {
  assert.equal(transferSpeed(80_000_000, "MB/s", "en"), "80 MB/s");
  assert.equal(transferSpeed(80_000_000, "GB/min", "pl"), "4,8 GB/min");
  assert.equal(transferSpeed(125_000_000, "GB/min", "en"), "7.5 GB/min");
  assert.equal(transferSpeed(0, "GB/min", "en"), "—");
});
