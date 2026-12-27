// data/handoff/train.txt から多クラスのロジスティック回帰を学習し、data/handoff/model.json に書く。
// 乱数は固定なので、同じデータなら同じ重みになる。test.txt はここでは読まない。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { vectorize } from "../src/handoff/classifier.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const HYPERPARAMS = { epochs: 120, lr: 0.5, l2: 1e-5, seed: 7 };

export function readDataset(path) {
  return readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const [label, lang, ...rest] = line.split("|");
      return { label, lang, text: rest.join("|") };
    });
}

// 再現できる疑似乱数（mulberry32）
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// labelOf で学習するラベルを決める（6クラスの理由づけと、渡すか渡さないかの2クラスを同じ関数で作る）。
// classWeight は、まちがいの重さが同じでないときに使う。
export function train(rows, { params = HYPERPARAMS, labelOf = (r) => r.label, classWeight = {} } = {}) {
  const labels = [...new Set(rows.map(labelOf))].sort();
  const index = Object.fromEntries(labels.map((l, i) => [l, i]));
  const samples = rows.map((r) => ({ ...vectorize(r.text), y: index[labelOf(r)], w: classWeight[labelOf(r)] ?? 1 }));

  const weights = labels.map(() => Object.create(null));
  const bias = new Array(labels.length).fill(0);
  const random = rng(params.seed);
  const order = samples.map((_, i) => i);

  for (let epoch = 0; epoch < params.epochs; epoch += 1) {
    // Fisher-Yates
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const lr = params.lr / (1 + epoch * 0.02);
    for (const idx of order) {
      const { feats, scale, y, w: weight } = samples[idx];
      const z = labels.map((_, k) => {
        let s = bias[k];
        const w = weights[k];
        for (const f of feats) { const v = w[f]; if (v !== undefined) s += v * scale; }
        return s;
      });
      const max = Math.max(...z);
      let sum = 0;
      const p = z.map((v) => { const e = Math.exp(v - max); sum += e; return e; });
      for (let k = 0; k < p.length; k += 1) p[k] /= sum;

      for (let k = 0; k < labels.length; k += 1) {
        const g = (p[k] - (k === y ? 1 : 0)) * weight;
        if (g === 0) continue;
        bias[k] -= lr * g;
        const w = weights[k];
        const step = lr * g * scale;
        for (const f of feats) {
          const current = w[f] ?? 0;
          w[f] = current - step - lr * params.l2 * current;
        }
      }
    }
  }

  const docs = {};
  for (const r of rows) { const l = labelOf(r); docs[l] = (docs[l] ?? 0) + 1; }
  const vocab = new Set();
  for (const s of samples) for (const f of s.feats) vocab.add(f);

  return {
    version: 2,
    kind: "logistic-regression",
    params,
    labels,
    docs,
    vocabSize: vocab.size,
    weights: Object.fromEntries(labels.map((l, i) => [l, weights[i]])),
    bias: Object.fromEntries(labels.map((l, i) => [l, bias[i]]))
  };
}

export const ESCALATE_LABELS = new Set(["human", "anger", "complaint", "emergency", "judgement"]);
export const escalateLabel = (row) => (ESCALATE_LABELS.has(row.label) ? "escalate" : "routine");
// 普通の電話を店に回してしまう方が、現場では重い。だから routine を重く学習する。
export const ESCALATE_CLASS_WEIGHT = { routine: 2.5, escalate: 1 };

export function trainBoth(rows) {
  return {
    version: 3,
    kind: "logistic-regression",
    // 渡すかどうかを決めるのはこちら（2クラス）
    escalate: train(rows, { labelOf: escalateLabel, classWeight: ESCALATE_CLASS_WEIGHT }),
    // 渡すと決まったあとで理由の名前をつけるだけ（6クラス）
    reason: train(rows)
  };
}

if (process.argv[1] && process.argv[1].endsWith("train-handoff.js")) {
  const rows = readDataset(join(ROOT, "data/handoff/train.txt"));
  const model = trainBoth(rows);
  writeFileSync(join(ROOT, "data/handoff/model.json"), JSON.stringify(model));
  console.log(`trained on ${rows.length} utterances; escalate vocab ${model.escalate.vocabSize}, reason labels ${model.reason.labels.length}`);
}
