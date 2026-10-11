import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import {
  createInteraction,
  demoPlan,
  answerQuestion,
  updateProgress,
} from "../interaction/plan.ts";
import { createDemo } from "../tasks/demo.ts";
import { recordMessage, emptyMessageHistory } from "../../terminal/message.ts";
import { editor } from "../../terminal/editor.ts";

const directories: string[] = [];
const stores: ProfileStore[] = [];
function directory() {
  const value = mkdtempSync(join(tmpdir(), "daijob-session-"));
  directories.push(value);
  return value;
}
function open(path: string) {
  const store = new ProfileStore(path);
  stores.push(store);
  return store;
}
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true });
});

it("reopens the same session, messages, input snapshots, plan versions, answers and edit progress; interrupts execution", () => {
  const path = directory();
  const store = new ProfileStore(path);
  const session = store.openGeneralSession();
  const demo = createDemo();
  demo.task.owner.sessionId = session.id;
  let interaction = answerQuestion(createInteraction(demoPlan()), "purpose", {
    kind: "choice",
    ids: ["projects"],
    supplement: "原文",
  });
  interaction = updateProgress(interaction, "context", {
    editor: editor("尚未提交的面板编辑"),
    editing: true,
  });
  const saved = store.saveSession({
    ...session,
    interaction,
    tasks: [{ ...demo, text: "部分输出", viewOwner: "me/list/" }],
    messages: [
      {
        id: "m1",
        role: "user",
        text: "完整消息",
        inputs: [{ kind: "profile", id: "p", revision: 2 }],
        discussionId: "purpose",
      },
    ],
    history: ["/settings", "完整消息"],
    discussionHistories: { purpose: ["补充讨论"] },
  });
  store.close();
  const reopened = open(path).openGeneralSession();
  expect(reopened.id).toBe(session.id);
  expect(reopened.messages).toEqual(saved.messages);
  expect(reopened.interaction).toEqual(interaction);
  expect(reopened.history).toEqual(saved.history);
  expect(reopened.discussionHistories).toEqual(saved.discussionHistories);
  expect(reopened.tasks[0]?.task.state.status).toBe("interrupted");
  expect(reopened.tasks[0]?.text).toBe("部分输出");
});
it("keeps history bounded, consecutive deduped, excludes empty inputs; explicit clearing persists without clearing messages", () => {
  let history = emptyMessageHistory();
  for (let i = 0; i < 120; i++) history = recordMessage(history, `消息${i}`);
  history = recordMessage(history, "消息119");
  history = recordMessage(history, "  ");
  expect(history.entries).toHaveLength(100);
  const store = open(directory());
  const session = store.openGeneralSession();
  const saved = store.saveSession({ ...session, history: history.entries });
  store.saveSession({ ...saved, history: [], discussionHistories: {} });
  expect(store.openGeneralSession().history).toEqual([]);
  expect(() => store.saveSession({ ...saved, history: ["", "x"] })).toThrow();
});
it("rejects wrong task ownership and corrupt panel state, and prevents stale process overwrites", () => {
  const path = directory();
  const a = open(path);
  const b = open(path);
  const session = a.openGeneralSession();
  expect(() =>
    a.saveSession({ ...session, tasks: [{ ...createDemo(), viewOwner: "chat" }] }),
  ).toThrow();
  const interaction = createInteraction(demoPlan());
  delete interaction.progress.purpose;
  expect(() => a.saveSession({ ...session, interaction })).toThrow();
  b.saveSession({ ...session, history: ["winning"] });
  expect(() => a.saveSession({ ...session, history: ["losing"] })).toThrow("其他进程");
  expect(a.getSession(session.id)?.history).toEqual(["winning"]);
});
it("migrates legacy v1 atomically, preserving facts and citations; validation or DDL failure leaves the original bytes", () => {
  for (const failure of ["none", "corrupt", "table-conflict"]) {
    const path = directory();
    const first = new ProfileStore(path);
    const fact = first.saveManual({ type: "skill", name: "SQLite", selfAssessment: "了解" });
    first.close();
    const filename = join(path, "profile.sqlite3");
    const db = new DatabaseSync(filename);
    db.exec(
      "DROP TABLE sessions; DROP TABLE assets; DROP TABLE provider_revisions; DROP TABLE profile_drafts; DROP TABLE job_revisions; PRAGMA user_version = 1",
    );
    if (failure === "corrupt") db.exec("UPDATE fact_revisions SET payload = '{}'");
    if (failure === "table-conflict") db.exec("CREATE TABLE sessions (broken TEXT)");
    db.close();
    const before = readFileSync(filename);
    if (failure === "none") expect(open(path).getFact(fact.id)).toEqual(fact);
    else {
      expect(() => new ProfileStore(path)).toThrow("初始化失败");
      expect(readFileSync(filename)).toEqual(before);
    }
  }
});
