import assert from "node:assert/strict";
import test from "node:test";
import { affectedTables, EMPTY_RULES, estimateWarmth, importGuests, importRules, moveTogether, seatIssues } from "./data.js";

test("CSV handles quoted cells, optional IDs, and clear validation", () => {
  const guests = importGuests('\uFEFFid,name,family,accessible,coldSensitive\r\n,"Mehta, Asha",Mehta,yes,0\r\ncsv-1,"Ravi ""RJ""",Mehta,0,true');
  assert.equal(guests[0].id, "csv-2");
  assert.equal(guests[0].name, "Mehta, Asha");
  assert.equal(guests[1].name, 'Ravi "RJ"');
  assert.throws(() => importGuests('name,accessible\nAsha,maybe'), /yes or no/);
  assert.throws(() => importGuests('id,name\ng1,Asha', ["g1"]), /Duplicate guest ID/);
  assert.throws(() => importGuests('name\n"Unclosed'), /unclosed/);
});

test("move groups are transitive and hard rules remain verifiable", () => {
  const assignment = { g1: "T1", g2: "T1", g3: "T1" };
  const pairs = [{ a: "g1", b: "g2" }, { a: "g2", b: "g3" }];
  const changed = moveTogether(assignment, "g1", "T2", pairs);
  assert.deepEqual(changed, { g1: "T2", g2: "T2", g3: "T2" });
  assert.equal(assignment.g1, "T1");
  const wedding = { guests: Object.keys(assignment).map((id) => ({ id, name: id })), edges: [],
    tables: [{ id: "T2", capacity: 2, available: true }] };
  assert.deepEqual(seatIssues(wedding, changed, {}), ["T2 would exceed its 2 seats."]);
});

test("rule CSV adds valid rules atomically", () => {
  const wedding = { guests: [{ id: "g1" }, { id: "g2" }] };
  const rules = { ...EMPTY_RULES, tableZones: { T1: "Quiet" } };
  const result = importRules("type,a,b,distance,zone\ntogether,g1,g2,,\nzone,g1,,,Quiet", wedding, rules);
  assert.deepEqual(result.together, [{ a: "g1", b: "g2" }]);
  assert.equal(result.zones.g1, "Quiet");
  assert.throws(() => importRules("type,a,b\ntogether,g1,g3", wedding, rules), /two different guests/);
  assert.deepEqual(rules.together, []);
});

test("thermal and occupancy changes appear in the impact view", () => {
  const wedding = { tables: [{ id: "T1", x: 10, y: 10, warmth: 60, available: true }] };
  const heated = estimateWarmth(wedding, [{ kind: "heater", enabled: true, x: 10, y: 10, radius: 100 }]);
  assert.equal(heated.tables[0].warmth, 100);
  const [impact] = affectedTables(wedding, { assignments: {} }, heated, { assignments: { g1: "T1" } });
  assert.deepEqual(impact.joined, ["g1"]);
  assert.equal(impact.oldTable.warmth, 60);
  assert.equal(impact.newTable.warmth, 100);
});
