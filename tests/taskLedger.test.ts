import { test } from "node:test";
import assert from "node:assert/strict";
import { addLedgerTask, emptyTaskLedger, parseTaskLedger, replaceLedgerTask, TASK_LEDGER_LIMIT, TASK_LEDGER_MAX_BYTES } from "../src/lib/ide/taskLedger";
import { addTaskNote, completeTask, transitionTask, TASK_EVENT_LIMIT } from "../src/lib/ide/tasks";

test("ledger creates tasks and rejects duplicate ids",()=>{const ledger=addLedgerTask(emptyTaskLedger(),"t1","First task","a");assert.equal(ledger.tasks[0].status,"queued");assert.throws(()=>addLedgerTask(ledger,"t1","Duplicate","b"),/already exists/);});
test("ledger schema rejects corrupted and unsupported payloads",()=>{assert.throws(()=>parseTaskLedger("not-json"));assert.throws(()=>parseTaskLedger(JSON.stringify({schemaVersion:2,tasks:[]})),/Unsupported/);const duplicate={schemaVersion:1,tasks:[{id:"x",title:"a",status:"queued",createdAt:"a",updatedAt:"a",events:[]},{id:"x",title:"b",status:"queued",createdAt:"a",updatedAt:"a",events:[]}]};assert.throws(()=>parseTaskLedger(JSON.stringify(duplicate)),/unique/);});
test("ledger limits retained tasks and replaces an existing task",()=>{let ledger=emptyTaskLedger();for(let i=0;i<TASK_LEDGER_LIMIT+5;i++)ledger=addLedgerTask(ledger,"t"+i,"Task "+i,String(i));assert.equal(ledger.tasks.length,TASK_LEDGER_LIMIT);assert.equal(ledger.tasks[0].id,"t"+(TASK_LEDGER_LIMIT+4));const changed=transitionTask(ledger.tasks[0],"planning","later");const next=replaceLedgerTask(ledger,changed);assert.equal(next.tasks[0].status,"planning");assert.throws(()=>replaceLedgerTask(next,{...changed,id:"missing"}),/not found/);});
test("ledger validates task events and evidence shape",()=>{const bad={schemaVersion:1,tasks:[{id:"x",title:"a",status:"queued",createdAt:"a",updatedAt:"a",events:[{type:"validation",at:"a",detail:"bad",evidence:{at:"a",checks:[{name:3,passed:true}]}}]}]};assert.throws(()=>parseTaskLedger(JSON.stringify(bad)),/evidence/);});
test("imported completed tasks without passing evidence are downgraded to blocked",()=>{const raw=JSON.stringify({schemaVersion:1,tasks:[{id:"x",title:"task",status:"completed",createdAt:"a",updatedAt:"b",events:[{type:"created",at:"a",detail:"task",status:"queued"}]}]});const ledger=parseTaskLedger(raw);assert.equal(ledger.tasks[0].status,"blocked");assert.ok(ledger.tasks[0].events.at(-1)?.detail.includes("downgraded"));});
test("ledger event retention remains bounded after replacement",()=>{let task=addLedgerTask(emptyTaskLedger(),"x","task","a").tasks[0];for(let i=0;i<TASK_EVENT_LIMIT+5;i++)task=addTaskNote(task,"note "+i,String(i));const ledger=replaceLedgerTask({schemaVersion:1,tasks:[task]},task);assert.equal(ledger.tasks[0].events.length,TASK_EVENT_LIMIT);});
test("oversized task ledger imports are rejected",()=>{assert.throws(()=>parseTaskLedger(" ".repeat(TASK_LEDGER_MAX_BYTES+1)),/1 MB/);});
test("completed tasks with passing evidence survive import",()=>{let task=addLedgerTask(emptyTaskLedger(),"x","task","a").tasks[0];task=transitionTask(task,"planning","b");task=transitionTask(task,"executing","c");task=transitionTask(task,"validating","d");task=completeTask(task,{at:"e",checks:[{name:"tests",passed:true}]});const ledger=parseTaskLedger(JSON.stringify({schemaVersion:1,tasks:[task]}));assert.equal(ledger.tasks[0].status,"completed");});


test("task lifecycle supports blocked recovery and rejects invalid transitions", () => {
  let task = addLedgerTask(emptyTaskLedger(), "lifecycle", "Lifecycle", "created").tasks[0];
  assert.throws(() => transitionTask(task, "executing", "invalid"), /Invalid task transition/);
  task = transitionTask(task, "planning", "planned");
  task = transitionTask(task, "executing", "started");
  task = transitionTask(task, "blocked", "blocked", "Provider unavailable");
  task = transitionTask(task, "planning", "resumed-planning");
  task = transitionTask(task, "executing", "resumed-execution");
  task = transitionTask(task, "validating", "validating");
  task = completeTask(task, { at: "done", checks: [{ name: "tests", passed: true }] });
  assert.equal(task.status, "completed");
  assert.throws(() => transitionTask(task, "blocked", "terminal"), /Invalid task transition/);
});

test("task cancellation is terminal and blocked tasks can resume or cancel", () => {
  let queued = addLedgerTask(emptyTaskLedger(), "cancel", "Cancel", "created").tasks[0];
  queued = transitionTask(queued, "cancelled", "cancelled");
  assert.equal(queued.status, "cancelled");
  assert.throws(() => transitionTask(queued, "planning", "resume"), /Invalid task transition/);
  let blocked = addLedgerTask(emptyTaskLedger(), "blocked", "Blocked", "created").tasks[0];
  blocked = transitionTask(blocked, "planning", "plan");
  blocked = transitionTask(blocked, "blocked", "stop");
  blocked = transitionTask(blocked, "executing", "retry");
  assert.equal(blocked.status, "executing");
});

test("completion requires the validating state and bounded passing evidence", () => {
  let task = addLedgerTask(emptyTaskLedger(), "evidence", "Evidence", "created").tasks[0];
  task = transitionTask(task, "planning", "planned");
  task = transitionTask(task, "executing", "started");
  assert.throws(() => completeTask(task, { at: "early", checks: [{ name: "tests", passed: true }] }), /validating/);
  task = transitionTask(task, "validating", "validating");
  assert.throws(() => completeTask(task, { at: "bad", checks: [{ name: "tests", passed: false }] }), /passing/);
  assert.throws(() => completeTask(task, { at: "bad", checks: [] }), /passing/);
  assert.throws(() => completeTask(task, { at: "bad", checks: [{ name: "x".repeat(201), passed: true }] }), /limits/);
  assert.throws(() => completeTask(task, { at: "bad", checks: [{ name: "tests", passed: true, detail: "x".repeat(501) }] }), /limits/);
  assert.throws(() => completeTask(task, { at: "bad", checks: Array.from({ length: 21 }, (_, i) => ({ name: "check " + i, passed: true })) }), /1–20/);
});

test("validation summary is accepted at 500 characters and rejected above the limit", () => {
  let task = addLedgerTask(emptyTaskLedger(), "summary", "Summary", "created").tasks[0];
  task = transitionTask(task, "planning", "planned");
  task = transitionTask(task, "executing", "started");
  task = transitionTask(task, "validating", "validating");
  const accepted = completeTask(task, { at: "ok", checks: [{ name: "tests", passed: true }], summary: "x".repeat(500) });
  assert.equal(accepted.status, "completed");
  assert.throws(() => completeTask(task, { at: "too-long", checks: [{ name: "tests", passed: true }], summary: "x".repeat(501) }), /500/);
});

test("task notes and transition details enforce their declared limits", () => {
  let task = addLedgerTask(emptyTaskLedger(), "limits", "Limits", "created").tasks[0];
  assert.throws(() => addTaskNote(task, " ", "empty"), /empty/);
  assert.throws(() => addTaskNote(task, "x".repeat(1001), "too-long"), /1,000/);
  task = addTaskNote(task, " note ", "valid");
  assert.equal(task.events.at(-1)?.detail, "note");
  assert.throws(() => transitionTask(task, "planning", "too-long", "x".repeat(1001)), /1,000/);
});
