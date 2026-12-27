// しきい値は学習データだけで決める。train.txt を5分割し、各分割で学習→残りで判定して、
// 「渡すべきときに渡せた率」を最大化しつつ「渡さなくてよいのに渡した率」を上限以下に抑える。
// test.txt はここでは読まない。
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HandoffClassifier } from "../src/handoff/classifier.js";
import { matchHardRule } from "../src/handoff/policy.js";
import { readDataset, trainBoth } from "./train-handoff.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ESCALATE = new Set(["human", "anger", "complaint", "emergency", "judgement"]);
// 店の電話を鳴らしすぎない上限。これは製品の決めごとで、データからは決めない。
const MAX_FALSE_ESCALATION = 0.10;
const GRID = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95];
const FOLDS = 5;

function folds(rows, k) {
  const byLabel = {};
  for (const r of rows) (byLabel[r.label] ??= []).push(r);
  const out = Array.from({ length: k }, () => []);
  for (const list of Object.values(byLabel)) list.forEach((r, i) => out[i % k].push(r));
  return out;
}

export function crossValidatedPredictions(rows) {
  const parts = folds(rows, FOLDS);
  const preds = [];
  for (let i = 0; i < FOLDS; i += 1) {
    const clf = HandoffClassifier.fromJSON(trainBoth(parts.filter((_, j) => j !== i).flat()));
    for (const row of parts[i]) {
      preds.push({
        truth: row.label,
        text: row.text,
        escalation: clf.escalationScore(row.text),
        hard: Boolean(matchHardRule(row.text))
      });
    }
  }
  return preds;
}

export function score(preds, threshold) {
  let tp = 0, fn = 0, fp = 0, tn = 0;
  for (const p of preds) {
    const handed = p.hard || p.escalation >= threshold;
    const should = ESCALATE.has(p.truth);
    if (should && handed) tp += 1;
    else if (should) fn += 1;
    else if (handed) fp += 1;
    else tn += 1;
  }
  return { recall: tp / (tp + fn), falseRate: fp / (fp + tn), tp, fn, fp, tn };
}

function main() {
  const rows = readDataset(join(ROOT, "data/handoff/train.txt"));
  const preds = crossValidatedPredictions(rows);

  // しきい値ごとの取りこぼしと誤転送を全部出す。選んだ点だけでなく曲線ごと残す。
  const curve = GRID.map((t) => {
    const s = score(preds, t);
    return {
      threshold: t,
      recallPct: Number((s.recall * 100).toFixed(1)),
      falseEscalationPct: Number((s.falseRate * 100).toFixed(1))
    };
  });
  // 上限を守るもののうち、取りこぼしが最も少ないものを選ぶ
  const allowed = curve.filter((c) => c.falseEscalationPct <= MAX_FALSE_ESCALATION * 100);
  if (allowed.length === 0) throw new Error("no threshold meets the false-escalation cap");
  const chosen = allowed.reduce((a, b) => (b.recallPct > a.recallPct ? b : a));

  // 第2段: 1本の電話として見たときの設定を選ぶ。
  // 1発話ごとの誤りは、発話が何回もある通話では積み上がるので、通話で測って決める。
  const byText = new Map(preds.map((p) => [p.text, p]));
  const calls = buildTrainingCalls(preds);
  const combos = [];
  for (const threshold of GRID) {
    for (const confirmTurns of [1, 2]) {
      for (const strong of [threshold, 0.95, 1.01]) {
        if (strong < threshold) continue;
        let tp = 0, fn = 0, fp = 0, tn = 0;
        for (const call of calls) {
          let handed = false;
          let streak = 0;
          for (const text of call.turns) {
            const p = byText.get(text);
            const above = p.escalation >= threshold;
            streak = above ? streak + 1 : 0;
            if (p.hard || p.escalation >= strong || (above && streak >= confirmTurns)) { handed = true; break; }
          }
          if (call.needsShop) { if (handed) tp += 1; else fn += 1; }
          else if (handed) fp += 1; else tn += 1;
        }
        combos.push({
          threshold,
          strongThreshold: strong,
          confirmTurns,
          callRecallPct: Number((100 * tp / (tp + fn)).toFixed(1)),
          callFalseEscalationPct: Number((100 * fp / (fp + tn)).toFixed(1))
        });
      }
    }
  }
  const allowedCombos = combos.filter((c) => c.callFalseEscalationPct <= MAX_FALSE_ESCALATION * 100);
  const chosenCombo = (allowedCombos.length ? allowedCombos : combos)
    .reduce((a, b) => (b.callRecallPct > a.callRecallPct ? b : a));

  const out = {
    threshold: chosenCombo.threshold,
    strongThreshold: chosenCombo.strongThreshold,
    confirmTurns: chosenCombo.confirmTurns,
    callLevelCrossValidation: chosenCombo,
    callLevelCandidates: combos,
    chosenBy: "5-fold cross-validation on data/handoff/train.txt only; data/handoff/test.txt is never read here",
    maxFalseEscalationRate: MAX_FALSE_ESCALATION,
    utteranceCurve: curve,
    crossValidation: chosen
  };
  writeFileSync(join(ROOT, "data/handoff/thresholds.json"), JSON.stringify(out, null, 1));
  console.log(`  chosen on calls: threshold ${chosenCombo.threshold}, strong ${chosenCombo.strongThreshold}, confirm ${chosenCombo.confirmTurns} -> call recall ${chosenCombo.callRecallPct}%, false ${chosenCombo.callFalseEscalationPct}%`);
  for (const c of curve) console.log(`  threshold ${c.threshold}  recall ${c.recallPct}%  false escalation ${c.falseEscalationPct}%${c.threshold === chosen.threshold ? "   <- chosen" : ""}`);
}

// 学習データの発話から通話を組み立てる。test.txt は使わない。
function buildTrainingCalls(preds) {
  let a = 2026;
  const random = () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; };
  const routine = preds.filter((p) => p.truth === "routine");
  const escalating = preds.filter((p) => ESCALATE.has(p.truth));
  const pick = (list) => list[Math.floor(random() * list.length)];
  const calls = [];
  // 店に渡すべき電話では、同じ種類の発話を1〜3回入れる。
  // 怒っている人は1回で機嫌が直らないし、苦情も言い直される。
  for (const p of escalating) {
    const sameKind = escalating.filter((q) => q.truth === p.truth);
    const extra = Math.floor(random() * 3); // 0〜2回の追加
    const turns = Array.from({ length: 2 + Math.floor(random() * 3) }, () => pick(routine).text);
    let at = 1 + Math.floor(random() * turns.length);
    turns.splice(at, 0, p.text);
    for (let k = 0; k < extra; k += 1) {
      at += 1;
      turns.splice(Math.min(at, turns.length), 0, pick(sameKind).text);
    }
    calls.push({ needsShop: true, turns });
  }
  for (let i = 0; i < 80; i += 1) {
    const n = 3 + Math.floor(random() * 4);
    calls.push({ needsShop: false, turns: Array.from({ length: n }, () => pick(routine).text) });
  }
  return calls;
}

if (process.argv[1] && process.argv[1].endsWith("tune-handoff.js")) main();
