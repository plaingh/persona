import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createSummaryStateStore, isAgentIntroducedHead } from "../lib/summary-db.js";

test("isAgentIntroducedHead distinguishes subagent openings from user openings", () => {
  assert.equal(isAgentIntroducedHead([{ type: "USER_INPUT", source: "USER_EXPLICIT", content: "hi" }]), false);
  assert.equal(isAgentIntroducedHead([{ type: "USER_INPUT", source: "", content: "hi" }]), false);
  assert.equal(isAgentIntroducedHead([{ type: "USER_INPUT", source: "SYSTEM", content: "wake" }]), false);
  assert.equal(isAgentIntroducedHead([{ type: "SYSTEM_MESSAGE", content: "[Message] sender=11111111-2222-3333-4444-555555555555" }]), true);
  assert.equal(isAgentIntroducedHead([{ type: "CORTEX_STEP_TYPE_SYSTEM_MESSAGE", content: "msg" }]), true);
  assert.equal(isAgentIntroducedHead([{ type: "USER_INPUT", source: "SUBAGENT", content: "task" }]), true);
});

test("summary-db reads optional parent_conversation_id and nesting_depth with legacy fallback", () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-summary-agent-intro-"));
  try {
    const modern = join(dir, "modern.db");
    const db = new DatabaseSync(modern);
    db.exec(`CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY, status TEXT, not_fully_idle INTEGER, killed INTEGER,
      step_count INTEGER, title TEXT, workspace_uris TEXT, last_modified_time TEXT,
      parent_conversation_id TEXT, nesting_depth INTEGER, agent_name TEXT
    )`);
    db.prepare(`INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      "child-1", "CASCADE_RUN_STATUS_IDLE", 0, 0, 2, "Worker", "[]", "2026-12-01T00:00:00Z", "parent-1", 1, "worker-1",
    );
    db.prepare(`INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      "root-1", "CASCADE_RUN_STATUS_IDLE", 0, 0, 2, "Main", "[]", "2026-12-01T00:00:00Z", "", 0, "",
    );
    db.close();

    const store = createSummaryStateStore(modern);
    const states = store.states();
    assert.equal(states.get("child-1").parent_conversation_id, "parent-1");
    assert.equal(states.get("child-1").nesting_depth, 1);
    assert.equal(states.get("root-1").parent_conversation_id, "");
    assert.equal(states.get("root-1").nesting_depth, 0);
    store.close();

    const legacy = join(dir, "legacy.db");
    const ldb = new DatabaseSync(legacy);
    ldb.exec(`CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY, status TEXT, not_fully_idle INTEGER, killed INTEGER,
      step_count INTEGER, title TEXT, workspace_uris TEXT, last_modified_time TEXT
    )`);
    ldb.prepare(`INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,?,?)`).run(
      "old-1", "CASCADE_RUN_STATUS_IDLE", 0, 0, 1, "Old", "[]", "2026-12-01T00:00:00Z",
    );
    ldb.close();

    const lstore = createSummaryStateStore(legacy);
    assert.equal(lstore.get("old-1").title, "Old");
    assert.equal(lstore.get("old-1").parent_conversation_id, undefined);
    lstore.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
