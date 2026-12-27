import assert from "node:assert/strict";
import test from "node:test";
import { createCallHandoff } from "../src/handoff/index.js";
import { checkPromise } from "../src/handoff/promise-guard.js";
import { matchHardRule, similarity } from "../src/handoff/policy.js";

test("人を求められたら1回で転送する", () => {
  const d = createCallHandoff().consider("人と話したいんですけど");
  assert.equal(d.action, "transfer");
  assert.equal(d.reason, "human_requested");
  assert.equal(d.source, "rule");
});

test("英語でも人を求められたら転送する", () => {
  const d = createCallHandoff().consider("Could I speak to a real person");
  assert.equal(d.action, "transfer");
  assert.equal(d.reason, "human_requested");
});

test("緊急は会話の途中でも1回で転送する", () => {
  const policy = createCallHandoff();
  policy.consider("営業時間を教えてください");
  const d = policy.consider("父が急に倒れました");
  assert.equal(d.action, "transfer");
  assert.equal(d.reason, "emergency");
});

test("普通の予約では転送しない", () => {
  const policy = createCallHandoff();
  for (const t of ["予約をお願いしたいんですけど", "明日の午後は空いてますか", "三時でお願いします", "山田太郎です"]) {
    assert.equal(policy.consider(t).escalate, false, t);
  }
});

test("判断できない相談は折り返しにする。店の電話は鳴らさない", () => {
  const d = createCallHandoff().consider("妊娠七か月ですが施術は受けられますか");
  assert.equal(d.action, "callback");
  assert.equal(d.reason, "out_of_scope");
  assert.equal(d.handover, false);
});

test("同じことを3回聞かれたら人に回す", () => {
  const policy = createCallHandoff();
  const line = "木曜の夜の空きを教えてください";
  assert.equal(policy.consider(line).escalate, false);
  assert.equal(policy.consider(line).escalate, false);
  const third = policy.consider(line);
  assert.equal(third.escalate, true);
  assert.equal(third.reason, "not_resolved");
});

test("転送したときは理由と根拠の発言が残る", () => {
  const d = createCallHandoff().consider("もう結構です、二度と電話しません、店長を出してください");
  assert.equal(d.escalate, true);
  assert.ok(d.evidence.length > 0);
  assert.ok(typeof d.escalationScore === "number");
  assert.ok(d.turn >= 1);
});

test("規則に当たらない発話はモデルの点数で決まる", () => {
  const d = createCallHandoff().consider("今日の営業時間は何時までですか");
  assert.equal(d.source, "none");
  assert.ok(d.escalationScore < 0.65);
});

test("言い直しの判定は似た文を拾い、別の文は拾わない", () => {
  assert.ok(similarity("木曜の夜の空きを教えて", "木曜の夜の空きを教えてください") > 0.5);
  assert.ok(similarity("予約したいです", "駐車場はありますか") < 0.5);
});

test("規則は実際に当たった語を根拠として返す", () => {
  assert.equal(matchHardRule("救急車を呼んでください").reason, "emergency");
  assert.equal(matchHardRule("今日は何時までですか"), null);
});

test("記録が無いのに予約完了と言わせない", () => {
  const r = checkPromise("予約が完了しました。お待ちしております。", { booking_status: "pending" });
  assert.equal(r.ok, false);
  assert.equal(r.kind, "booking_confirmed");
  assert.match(r.text, /まだ予約は確定していません/);
});

test("記録があれば予約完了と言ってよい", () => {
  const r = checkPromise("予約が完了しました。", { booking_status: "confirmed", booking_id: "b1" });
  assert.equal(r.ok, true);
});

test("折り返しの約束も記録がなければ止める", () => {
  assert.equal(checkPromise("担当者より折り返しご連絡いたします。", {}).ok, false);
  assert.equal(checkPromise("担当者より折り返しご連絡いたします。", { callback_request_id: "c1" }).ok, true);
});

test("英語の予約完了も同じ規則で止まる", () => {
  assert.equal(checkPromise("You're all booked for Thursday.", {}).ok, false);
});

test("空きの言い切りも確認前は止める", () => {
  assert.equal(checkPromise("その時間は空いております。", {}).ok, false);
  assert.equal(checkPromise("その時間は空いております。", { availability_status: "available" }).ok, true);
});

test("普通の文はそのまま通す", () => {
  const r = checkPromise("ありがとうございます。少々お待ちください。", {});
  assert.equal(r.ok, true);
  assert.equal(r.kind, "none");
});
