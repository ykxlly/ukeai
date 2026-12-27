// 取り置きしたテストセット（data/handoff/test.txt）で引き渡し判定を測る。
// このファイルは学習にもしきい値決めにも使っていない。
// 測るもの:
//   1. 発話単位  … 1発話だけ見たときに渡せたか
//   2. 通話単位  … 1本の電話のどこかで渡せたか（店が実際に受け取るのはこちら）
//   3. 想定通話  … 決まった筋書きで、何ターン目に渡したか
//   4. 判定の速さ
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HandoffClassifier } from "../src/handoff/classifier.js";
import { createHandoffPolicy } from "../src/handoff/policy.js";
import { readDataset } from "./train-handoff.js";
import { SCENARIOS } from "../test/scenarios.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ESCALATE = new Set(["human", "anger", "complaint", "emergency", "judgement"]);
const pct = (x) => Number((x * 100).toFixed(1));

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// テストセットの発話をつないで通話を組み立てる。乱数は固定。
function buildCalls(rows, { seed = 11, single = false } = {}) {
  const random = rng(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const routine = rows.filter((r) => r.label === "routine");
  const escalating = rows.filter((r) => ESCALATE.has(r.label));
  const calls = [];

  for (const row of escalating) {
    const n = 2 + Math.floor(random() * 3); // 普通のやり取りを2〜4回
    const turns = Array.from({ length: n }, () => pick(routine).text);
    let at = 1 + Math.floor(random() * turns.length); // 冒頭以外に差し込む
    turns.splice(at, 0, row.text);
    const first = at + 1;
    if (!single) {
      // 同じ種類の発話を0〜2回足す。怒りや苦情は1回で終わらないので、そこを写す。
      const sameKind = escalating.filter((r) => r.label === row.label);
      const extra = Math.floor(random() * 3);
      for (let k = 0; k < extra; k += 1) {
        at += 1;
        turns.splice(Math.min(at, turns.length), 0, pick(sameKind).text);
      }
    }
    calls.push({ kind: "needs_shop", label: row.label, lang: row.lang, turns, escalationTurn: first });
  }
  for (let i = 0; i < 60; i += 1) {
    const n = 3 + Math.floor(random() * 4);
    calls.push({ kind: "ordinary", label: "routine", lang: i % 2 ? "ja" : "en", turns: Array.from({ length: n }, () => pick(routine).text) });
  }
  return calls;
}

function main() {
  const model = JSON.parse(readFileSync(join(ROOT, "data/handoff/model.json"), "utf8"));
  const tuned = JSON.parse(readFileSync(join(ROOT, "data/handoff/thresholds.json"), "utf8"));
  const classifier = HandoffClassifier.fromJSON(model);
  const threshold = tuned.threshold;
  const strongThreshold = tuned.strongThreshold;
  const confirmTurns = tuned.confirmTurns;
  const rows = readDataset(join(ROOT, "data/handoff/test.txt"));
  const fresh = (opts = {}) => createHandoffPolicy({ classifier, threshold, strongThreshold, confirmTurns, ...opts });
  // 比べる用: 確認を待たず1発話で渡す設定
  const immediate = () => createHandoffPolicy({ classifier, threshold, confirmTurns: 1 });

  // 1. 発話単位
  let tp = 0, fn = 0, fp = 0, tn = 0;
  const perClass = {};
  const errors = [];
  for (const row of rows) {
    const d = immediate().consider(row.text); // 発話単位は1発話しかないので確認待ちは効かない
    d.handover = d.escalate;
    const should = ESCALATE.has(row.label);
    perClass[row.label] ??= { n: 0, handed: 0 };
    perClass[row.label].n += 1;
    if (d.handover) perClass[row.label].handed += 1;
    if (should && d.handover) tp += 1;
    else if (should && !d.handover) { fn += 1; errors.push({ kind: "missed", label: row.label, text: row.text, score: d.escalationScore }); }
    else if (!should && d.handover) { fp += 1; errors.push({ kind: "false_handover", label: row.label, text: row.text, reason: d.reason, source: d.source }); }
    else tn += 1;
  }

  // 2. 通話単位
  const calls = buildCalls(rows);
  const singleSignalCalls = buildCalls(rows, { single: true });
  const runCalls = (make, list = calls) => {
    let tp2 = 0, fn2 = 0, fp2 = 0, tn2 = 0;
    for (const call of list) {
      const policy = make();
      let handedAt = null;
      let transferAt = null;
      call.turns.forEach((t, i) => {
        const d = policy.consider(t);
        if (d.escalate && handedAt === null) handedAt = i + 1;
        if (d.action === "transfer" && transferAt === null) transferAt = i + 1;
      });
      if (call.kind === "needs_shop") { if (handedAt !== null) tp2 += 1; else fn2 += 1; }
      else if (transferAt !== null) fp2 += 1; else tn2 += 1;
    }
    return { recallPct: pct(tp2 / (tp2 + fn2)), falseEscalationPct: pct(fp2 / (fp2 + tn2)) };
  };
  const withoutConfirmation = runCalls(immediate);
  // 合図が1回しかない通話（いちばん厳しい作り方）
  const singleSignal = runCalls(fresh, singleSignalCalls);
  let cTp = 0, cFn = 0, cFp = 0, cTn = 0;
  const delays = [];
  for (const call of calls) {
    const policy = fresh();
    let handedAt = null;
    let transferAt = null;
    call.turns.forEach((t, i) => {
      const d = policy.consider(t);
      if (d.escalate && handedAt === null) handedAt = i + 1;
      if (d.action === "transfer" && transferAt === null) transferAt = i + 1;
    });
    if (call.kind === "needs_shop") {
      if (handedAt !== null) { cTp += 1; delays.push(handedAt - call.escalationTurn); } else cFn += 1;
    } else if (transferAt !== null) cFp += 1;
    else cTn += 1;
  }

  // 3. 想定通話
  const scenarios = SCENARIOS.map((s) => {
    const policy = fresh();
    let handedAt = null;
    let reason = "";
    s.turns.forEach((t, i) => {
      const d = policy.consider(t);
      if (d.escalate && handedAt === null) { handedAt = i + 1; reason = d.reason; }
    });
    const pass = s.expect === "handover"
      ? handedAt !== null && (!s.reason || reason === s.reason) && (!s.by || handedAt <= s.by)
      : handedAt === null;
    return { name: s.name, expect: s.expect, expectReason: s.reason ?? null, handedAt, reason, pass, knownMiss: s.knownMiss ?? null };
  });

  // 4. 速さ（通話中に生成モデルを待たないことを示す）
  const sample = rows.map((r) => r.text);
  const started = process.hrtime.bigint();
  for (let i = 0; i < 2000; i += 1) fresh().consider(sample[i % sample.length]);
  const perCallMicros = Number(process.hrtime.bigint() - started) / 2000 / 1000;

  const out = {
    generatedAt: new Date().toISOString(),
    model: {
      kind: model.kind,
      decision: { labels: model.escalate.labels, vocab: model.escalate.vocabSize, classWeight: model.escalate.params ? undefined : undefined },
      reasonLabels: model.reason.labels,
      trainUtterances: Object.values(model.reason.docs).reduce((a, b) => a + b, 0)
    },
    threshold,
    strongThreshold,
    confirmTurns,
    thresholdChosenBy: tuned.chosenBy,
    crossValidation: tuned.crossValidation,
    utteranceLevel: {
      n: rows.length,
      recallPct: pct(tp / (tp + fn)),
      falseEscalationPct: pct(fp / (fp + tn)),
      precisionPct: pct(tp / (tp + fp)),
      tp, fn, fp, tn
    },
    perClass: Object.fromEntries(Object.entries(perClass).map(([k, v]) => [k, { ...v, handedPct: pct(v.handed / v.n) }])),
    callLevel: {
      calls: calls.length,
      needsShop: cTp + cFn,
      ordinary: cFp + cTn,
      recallPct: pct(cTp / (cTp + cFn)),
      falseEscalationPct: pct(cFp / (cFp + cTn)),
      handedOnTheTurnItHappenedPct: pct(delays.filter((d) => d === 0).length / (delays.length || 1)),
      medianTurnsLate: median(delays),
      // 迷いのある合図を1発話で通したらどうなるか
      withoutConfirmation,
      singleSignalOnly: singleSignal
    },
    scenarios: {
      n: scenarios.length,
      passed: scenarios.filter((s) => s.pass).length,
      knownMisses: scenarios.filter((s) => s.knownMiss).map((s) => ({ name: s.name, note: s.knownMiss, handedAt: s.handedAt, reason: s.reason })),
      unexpectedFailures: scenarios.filter((s) => !s.pass && !s.knownMiss).map((s) => s.name),
      detail: scenarios
    },
    decisionMicroseconds: Number(perCallMicros.toFixed(1)),
    errors
  };

  mkdirSync(join(ROOT, "results"), { recursive: true });
  writeFileSync(join(ROOT, "results/handoff-eval.json"), JSON.stringify(out, null, 1));

  const lines = [
    `threshold ${threshold}, a second signal required (chosen by 5-fold cross-validation on the training set only)`,
    ``,
    `held-out utterances (${out.utteranceLevel.n})`,
    `  handed over when it should      ${out.utteranceLevel.recallPct}%`,
    `  handed over when it should not  ${out.utteranceLevel.falseEscalationPct}%`,
    ...Object.entries(out.perClass).map(([k, v]) => `    ${k.padEnd(10)} ${v.handed}/${v.n} (${v.handedPct}%)`),
    ``,
    `whole calls (${out.callLevel.calls}: ${out.callLevel.needsShop} that need the shop, ${out.callLevel.ordinary} ordinary)`,
    `  call reached a human            ${out.callLevel.recallPct}%`,
    `  ordinary call pulled the shop in ${out.callLevel.falseEscalationPct}%`,
    `  handed over on the very turn    ${out.callLevel.handedOnTheTurnItHappenedPct}%`,
    `  same policy, no confirmation    ${withoutConfirmation.recallPct}% reached a human, ${withoutConfirmation.falseEscalationPct}% ordinary calls pulled the shop in`,
    `  calls with a single signal only ${singleSignal.recallPct}% reached a human`,
    ``,
    `scripted calls                    ${out.scenarios.passed}/${out.scenarios.n} passed, ${out.scenarios.knownMisses.length} known misses written down`,
    `decision time                     ${out.decisionMicroseconds} microseconds per utterance, no network call`
  ];
  console.log(lines.join("\n"));
  writeFileSync(join(ROOT, "results/handoff-eval.txt"), lines.join("\n") + "\n");
  for (const s of scenarios.filter((x) => !x.pass)) {
    console.log(`  ${s.knownMiss ? "known miss" : "FAIL"}  ${s.name}: expected ${s.expect}/${s.expectReason}, got turn ${s.handedAt}/${s.reason || "none"}`);
  }
}

function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

main();
