// 引き渡しの判定。ここが唯一の決定者で、モデルは候補を出すだけ。
// 生成モデルに「転送するかどうか」を決めさせない理由:
//   1. 同じ発話で毎回同じ判定になること（ログから再現できる）
//   2. なぜ転送したかを、発話中の根拠つきで残せること
//   3. 緊急と「人を出して」は、モデルの自信が低くても必ず通すこと
// しきい値は定数としてここに置き、学習データからは決めない。

import { normalize } from "./features.js";

// 必ず引き渡す語。モデルの出力に関係なく通す（安全側に倒す）。
export const HARD_RULES = [
  {
    reason: "emergency",
    priority: 1,
    patterns: [
      /救急車|(?<![\d-])119(?![\d-])|きゅうきゅうしゃ/,
      /倒れ(た|て|ました)|意識がない|反応がな|呼びかけても/,
      /息ができ|呼吸が|息が苦し/,
      /血が止ま|出血/,
      /火事|煙が出/,
      /けいれん|痙攣/,
      /喉に詰ま|喉が腫れ/,
      /ambulance|(?<![\d-])(911|999|998)(?![\d-])|emergency services/,
      /can'?t breathe|not breathing|stopped breathing/,
      /collapsed|unconscious|not waking up|passed out|fainted/,
      /bleeding|blood everywhere/,
      /having a (stroke|seizure|heart attack)/,
      /there'?s a fire|smoke coming/,
      /choking/,
      /nine one one|one one nine/,
      /(hit|struck) by a car|車にはねられ|車にひかれ/,
      /(lips|face) (are |is )?turning blue|唇が青/,
      /flames/
    ]
  },
  {
    // 金銭と健康被害の苦情は、言い方が穏やかでも店に渡す。
    // ここの語は学習データの言い回しから取っている（test.txt は見ていない）。
    reason: "complaint",
    priority: 3,
    patterns: [
      /二重に(引か|請求)|二重払い/,
      /(料金|金額|請求|明細)が(間違|おかし|違)/,
      /(charged|billed) (me )?(twice|again|for)/,
      /(extra|wrong|unknown) charge/,
      /overcharged/,
      /(施術|マッサージ|揉ま|押さ)(れた|れて)?(あと|後)?.{0,8}(痛く|腫れ|あざ|悪化|ひどく)/,
      /(worse|bruise|rash|dizzy) (since|after|ever since)/,
    ]
  },
  {
    // Questions the agent must never answer, whatever the score says. Words taken from the training set.
    reason: "out_of_scope",
    priority: 4,
    patterns: [
      /pregnan|surgery|operation|blood thinner|medication|medicine|painkiller|herniat|diagnos|x[- ]?ray/,
      /refund|waive/,
      /妊娠|お腹に赤ちゃん|手術|服用|薬|ヘルニア|診断|返金/
    ]
  },
  {
    reason: "human_requested",
    priority: 2,
    patterns: [
      /人(と|に)(話|しゃべ|代わ)|人間(と|に)/,
      /(担当|責任者|店長|院長|受付|スタッフ|オペレーター|係)(の方|さん)?(に|へ|を)?\s*(代わ|つない|繋い|お願い|出して|回して|呼んで)/,
      /代わってください|代わってもらえ|取り次/,
      /機械じゃなく|ロボットじゃなく|自動音声/,
      /転送して/,
      /(speak|talk)\s+(to|with)\s+(a |an |the )?(real |actual |live |human )?(person|human|someone|somebody|staff|manager|owner|supervisor|agent|receptionist)/,
      /\b(put|connect|transfer)\s+me\s+(to|through|over)\b|\btransfer me\b/,
      /\b(get|give|connect)\s+me\s+(a|an|the|your|to|someone|somebody)?\s*(actual |real |human |live )*(person|human|someone|somebody|staff|manager|owner|supervisor|agent|receptionist|boss)/,
      /\b(operator|representative)\b/,
      /not? (want to )?talk to a (machine|bot|robot|computer)/,
      /is there (a|any) (real |actual )?(human|person)\b|is there anyone (there|i can)/
    ]
  }
];

// モデルの出力の使い方: 「routine でない確率」をひとつの数にして、しきい値と比べる。
// クラスごとのしきい値ではなく1本にするのは、転送するかしないかという決定が二択だから。
// 既定値は data/handoff/thresholds.json（学習データの交差検証で決めたもの）から読む。
export const DEFAULT_ESCALATION_THRESHOLD = 0.65;
// はっきりしている発話はその場で渡す。
export const STRONG_ESCALATION_THRESHOLD = 1.01; // 既定では使わない（交差検証でそう決まった）
// しきい値は超えたが決め手に欠ける発話は、2回続いたら渡す。
// 1本の電話には発話が何回もあるので、1発話ごとの誤りが通話単位では積み上がる。
// 迷いのある合図を1回で通すと、普通の電話でも店の電話が鳴ってしまう。
export const CONFIRM_TURNS = 2;

// モデルのクラス名 -> 転送理由
const REASON_OF = {
  emergency: "emergency",
  human: "human_requested",
  anger: "anger",
  complaint: "complaint",
  judgement: "out_of_scope"
};

// 同じ用件を繰り返している（＝AIが解けていない）ことの検出。
export const REPEAT_LIMIT = 3;

// 理由ごとの渡し方。
//   transfer … その場で人に代わる。店の電話が鳴る。
//   callback … AIは答えず、名前と番号を預かって担当者に回す。店の電話は鳴らない。
// AIが判断してはいけない相談（薬、妊娠中の可否、返金の可否）は callback にする。
// 鳴らす重さが違うので、確認の2回目を待つのは transfer だけ。
export const ACTION_OF_REASON = {
  emergency: "transfer",
  human_requested: "transfer",
  anger: "transfer",
  complaint: "transfer",
  not_resolved: "transfer",
  out_of_scope: "callback"
};

export function matchHardRule(text) {
  const s = normalize(text);
  for (const rule of [...HARD_RULES].sort((a, b) => a.priority - b.priority)) {
    for (const pattern of rule.patterns) {
      const hit = pattern.exec(s);
      if (hit) return { reason: rule.reason, evidence: hit[0] };
    }
  }
  return null;
}

// 質問の決まり文句を外し、何について聞いているかだけを残す。
// 外さないと「駐車場はありますか」「エレベーターはありますか」が同じ用件に見える。
const STOCK = /(は|って)?(ありますか|ございますか|ですか|でしょうか|できますか|いますか)|を?(教えて|お願い)(ください|します|いたします)?|\b(is there|are there|do you have|do you|can i|could i|may i|i'?d like to|i want to|please|a|an|the|any)\b|[?？。、,.!！]/g;
export function content(text) {
  return normalize(text).replace(STOCK, " ").replace(/\s+/g, " ").trim();
}

// 直近の発話が同じ用件の言い直しか。文字 3-gram の重なりで見る（日本語を分かち書きしない）。
export function similarity(a, b) {
  const grams = (t) => {
    const s = content(t);
    const out = new Set();
    for (let i = 0; i + 3 <= s.length; i += 1) out.add(s.slice(i, i + 3));
    return out;
  };
  const ga = grams(a);
  const gb = grams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let shared = 0;
  for (const g of ga) if (gb.has(g)) shared += 1;
  return shared / Math.min(ga.size, gb.size);
}

export function createHandoffPolicy({
  classifier,
  threshold = DEFAULT_ESCALATION_THRESHOLD,
  strongThreshold = STRONG_ESCALATION_THRESHOLD,
  confirmTurns = CONFIRM_TURNS,
  repeatLimit = REPEAT_LIMIT
} = {}) {
  if (!classifier) throw new Error("classifier is required");
  const history = [];

  return {
    history,
    reasonOf: (text) => REASON_OF[classifier.reasonFor(text).label] ?? "out_of_scope",
    // 1発話ごとに呼ぶ。返り値だけが転送の根拠になる。
    // usable: the sentence answered the question the agent had just asked (a time, a name, a yes).
    // Such a sentence is not counted as a signal. Fixed rules still apply to it.
    consider(text, { usable = false } = {}) {
      const turn = history.length + 1;
      const hard = matchHardRule(text);
      // 渡すかどうかは2クラスのモデルが出す1つの数で決める。
      const escalation = classifier.escalationScore(text);
      const predicted = { label: classifier.reasonFor(text).label, confidence: escalation };

      // 言い直しの回数を数える
      let repeats = 1;
      for (let i = history.length - 1; i >= 0; i -= 1) {
        if (similarity(history[i].text, text) >= 0.5) repeats += 1;
        else break;
      }
      history.push({ turn, text, label: predicted.label, repeats, aboveThreshold: !usable && escalation >= threshold, streak: 0 });

      if (hard) {
        return decision({ handover: true, reason: hard.reason, source: "rule", evidence: hard.evidence, turn, predicted, repeats });
      }
      if (escalation >= strongThreshold) {
        return decision({ handover: true, reason: REASON_OF[predicted.label] ?? "out_of_scope", source: "model", evidence: text, turn, predicted, repeats });
      }
      if (!usable && escalation >= threshold) {
        const reason = REASON_OF[predicted.label] ?? "out_of_scope";
        // 折り返しは店の電話を鳴らさないので、1回の合図で足りる。
        if (ACTION_OF_REASON[reason] === "callback") {
          return decision({ handover: true, reason, source: "model", evidence: text, turn, predicted, repeats });
        }
        // 直前の発話も越えていたか
        const previous = history[history.length - 2];
        const streak = (previous?.aboveThreshold ? previous.streak : 0) + 1;
        history[history.length - 1].streak = streak;
        if (streak >= confirmTurns) {
          return decision({ handover: true, reason, source: "model_confirmed", evidence: text, turn, predicted, repeats });
        }
      }
      if (!usable && repeats >= repeatLimit) {
        return decision({ handover: true, reason: "not_resolved", source: "repeat", evidence: text, turn, predicted, repeats });
      }
      return decision({ handover: false, reason: "", source: "none", evidence: "", turn, predicted, repeats });
    }
  };
}

function decision({ handover, reason, source, evidence, turn, predicted, repeats }) {
  const action = handover ? (ACTION_OF_REASON[reason] ?? "transfer") : "none";
  return {
    // escalate: 人の手に渡す（その場の転送でも、折り返しでも）
    escalate: handover,
    // handover: その場で人に代わる場合だけ true。既存の通話ブリッジはこれを見る。
    handover: action === "transfer",
    action,
    reason,
    source,
    evidence,
    turn,
    repeats,
    // 渡さないときに理由の名前を出すと、店の記録に紛らわしい語が残る。
    label: handover ? predicted.label : null,
    // 「店に渡した方がよさそう」の度合い。0 から 1。
    escalationScore: Number(predicted.confidence.toFixed(4))
  };
}
