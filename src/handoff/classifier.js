// 引き渡し判定に使う小さな分類器（多クラスのロジスティック回帰）。
// 重みは scripts/train-handoff.js が data/handoff/model.json に書いたものを読むだけで、
// 実行時に学習しない。同じ発話なら必ず同じ出力になり、通話中に生成モデルを待たない。

import { featurize } from "./features.js";

export function vectorize(text) {
  // 素性は出現の有無だけ見る。長さで大きさが変わらないよう正規化する。
  const feats = [...new Set(featurize(text))];
  const scale = feats.length > 0 ? 1 / Math.sqrt(feats.length) : 0;
  return { feats, scale };
}

// ひとつの softmax 回帰。
class Softmax {
  constructor(model) {
    this.labels = model.labels;
    this.weights = model.weights;
    this.bias = model.bias;
  }

  scores(text) {
    const { feats, scale } = vectorize(text);
    const raw = {};
    for (const label of this.labels) {
      const w = this.weights[label];
      let z = this.bias[label];
      for (const f of feats) {
        const v = w[f];
        if (v !== undefined) z += v * scale;
      }
      raw[label] = z;
    }
    const max = Math.max(...Object.values(raw));
    let sum = 0;
    const out = {};
    for (const label of this.labels) {
      const e = Math.exp(raw[label] - max);
      out[label] = e;
      sum += e;
    }
    for (const label of this.labels) out[label] /= sum;
    return out;
  }

  predict(text) {
    const scores = this.scores(text);
    let best = this.labels[0];
    for (const label of this.labels) if (scores[label] > scores[best]) best = label;
    return { label: best, confidence: scores[best], scores };
  }
}

// 2つのモデルを持つ。
//   escalate … 店に渡すべき電話かどうかだけを決める（2クラス、routine を重く学習）
//   reason   … 渡すと決まったあとで理由の名前をつける（6クラス）
// 決定に使うのは escalate だけ。理由の名前が外れても、渡すかどうかの判断は変わらない。
export class HandoffClassifier {
  constructor(model) {
    this.version = model.version;
    this.escalate = new Softmax(model.escalate);
    this.reason = new Softmax(model.reason);
    this.labels = model.reason.labels;
  }

  static fromJSON(json) {
    return new HandoffClassifier(typeof json === "string" ? JSON.parse(json) : json);
  }

  // 0 から 1。店に渡した方がよさそうの度合い。
  escalationScore(text) {
    return this.escalate.scores(text).escalate ?? 0;
  }

  // 渡す理由の候補。routine は返さない。
  reasonFor(text) {
    const scores = this.reason.scores(text);
    let best = null;
    for (const [label, value] of Object.entries(scores)) {
      if (label === "routine") continue;
      if (best === null || value > scores[best]) best = label;
    }
    return { label: best, scores };
  }
}
