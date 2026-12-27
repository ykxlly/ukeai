// 引き渡し判定の入り口。学習済みの重みとしきい値を読んで、通話1本ぶんの判定器を作る。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HandoffClassifier } from "./classifier.js";
import { createHandoffPolicy } from "./policy.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

let cached;
function load() {
  if (!cached) {
    const model = JSON.parse(readFileSync(join(ROOT, "data/handoff/model.json"), "utf8"));
    const tuned = JSON.parse(readFileSync(join(ROOT, "data/handoff/thresholds.json"), "utf8"));
    cached = { classifier: HandoffClassifier.fromJSON(model), tuned };
  }
  return cached;
}

// 通話ごとに1つ作る。履歴を持つので使い回さない。
export function createCallHandoff() {
  const { classifier, tuned } = load();
  return createHandoffPolicy({
    classifier,
    threshold: tuned.threshold,
    strongThreshold: tuned.strongThreshold,
    confirmTurns: tuned.confirmTurns
  });
}

export { HandoffClassifier } from "./classifier.js";
export { createHandoffPolicy, ACTION_OF_REASON } from "./policy.js";
export { checkPromise } from "./promise-guard.js";
