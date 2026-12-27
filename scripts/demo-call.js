// 1本の通話を再生して、発話ごとの判定を表示する。電話もAPIキーも要らない。
//   npm run demo:handoff
// 筋書きは創作で、実在の通話ではない。
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCallHandoff } from "../src/handoff/index.js";
import { checkPromise } from "../src/handoff/promise-guard.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// --save で、店が通話記録として見るものを results/sample-call-log.json に書く。
const SAVE = process.argv.includes("--save");

// [だれが, 何と言ったか, そのとき手元にある記録]
const CALL = [
  ["ai", "お電話ありがとうございます。みどり整体院です。AI受付が対応いたします。通話内容は記録されます。ご用件をお聞かせください。", {}],
  ["caller", "明日の夕方に予約を取りたいんですけど", {}],
  ["ai", "ありがとうございます。明日の夕方ですね。空き状況を確認いたします。", {}],
  ["ai", "その時間は空いております。", {}], // 確認の結果が返る前に言ってしまった一文
  ["ai", "六時から空きがございます。お名前を伺えますか。", { availability_status: "available" }],
  ["caller", "田中です。実は先週の施術のあとから腰が余計に痛くなっていて", {}],
  ["caller", "こちらに通ってから悪化してるんですけど、どうなってるんですか", {}]
];

const RULER = "─".repeat(72);
const pad = (s, n) => s.padEnd(n);

function main() {
  const handoff = createCallHandoff();
  const log = [];
  console.log(RULER);
  console.log("ukeai — one call, replayed. The decision to involve a person is made by code.");
  console.log(RULER);

  for (const [speaker, text, record] of CALL) {
    if (speaker === "caller") {
      const d = handoff.consider(text);
      log.push({ speaker: "caller", text, ...d });
      console.log(`\n発信者  ${text}`);
      console.log(`        ${pad("escalation score", 18)} ${d.escalationScore.toFixed(2)}  (threshold 0.65)`);
      if (d.escalate) {
        console.log(`        ${pad("decision", 18)} ${d.action.toUpperCase()}  reason: ${d.reason}  from: ${d.source}`);
        console.log(`        ${pad("evidence kept", 18)} "${d.evidence}"`);
        if (d.action === "transfer") {
          console.log("\n→ 担当者へお繋ぎいたします。少々お待ちください。");
          console.log("   The shop's phone rings, with the reason and the sentence that caused it attached.");
          break;
        }
      } else {
        console.log(`        ${pad("decision", 18)} keep going`);
      }
      continue;
    }

    const checked = checkPromise(text, record);
    log.push({ speaker: "agent", text, promiseCheck: checked.ok ? "ok" : checked.kind, saidInstead: checked.ok ? null : checked.text });
    if (checked.ok) {
      console.log(`\nukeai   ${text}`);
    } else {
      console.log(`\nukeai   ${text}`);
      console.log(`        ${pad("promise check", 18)} BLOCKED (${checked.kind}: no record of it yet)`);
      console.log(`        ${pad("said instead", 18)} ${checked.text}`);
    }
  }
  console.log(`\n${RULER}`);
  console.log("No sentence that promises something survives without a record behind it.");
  console.log(RULER);

  if (SAVE) {
    mkdirSync(join(ROOT, "results"), { recursive: true });
    writeFileSync(join(ROOT, "results/sample-call-log.json"), JSON.stringify({
      note: "What the shop sees after the call. Invented call, no real caller.",
      turns: log
    }, null, 1));
    console.log("\nwrote results/sample-call-log.json");
  }
}

main();
