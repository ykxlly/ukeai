// Bland 型の決定的 pathway。会話の分岐をプロンプト任せにせず、
// 状態機械として管理する。音声モデルは各段階の発話生成だけを担い、
// 段階遷移・終了・転送の判断はここが決める。
//
// 段階: gatekeeper（受付）→ decision_maker（担当者）→ booking（日時確定）→ done
// 設計書: docs/outbound-cascade-design.md

export const STAGES = ["gatekeeper", "decision_maker", "booking", "done"];

export const OUTCOMES = [
  "voicemail",
  "absent",
  "gatekeeper_blocked",
  "refused",
  "do_not_call",
  "callback_requested",
  "appointment_booked",
  "transferred_to_human",
  "no_answer",
  "wrong_number"
];

// 相手の発話を分類する。順序が重要で、拒否と留守電を最優先で拾う。
const PATTERNS = [
  ["do_not_call", /(二度と|もう).{0,6}(電話|かけ)|電話.{0,4}(してこないで|不要)|勧誘.{0,4}(お断り|不要)|リストから(外|消)して/],
  ["voicemail", /留守番電話|留守電|メッセージを(どうぞ|お残し)|発信音の後|ただいま電話に出ることができません/],
  ["wrong_number", /番号(が|を)間違|おかけ間違い|そのような(者|もの)はおりません|在籍しておりません/],
  ["absent", /(席を外して|不在|外出して|会議中|打ち合わせ中|本日は(休み|お休み)|明日(以降|から))/],
  ["transferring", /(お繋ぎします|おつなぎします|少々お待ちください|担当(者)?に代わります|転送します)/],
  ["identity_confirmed", /(私です|わたしです|本人です|はい、?.{0,12}です$)/],
  ["refused", /(結構です|間に合って(い)?ます|必要ありません|興味(が)?ありません|お断りします|今は忙しい|忙しいので)/],
  ["callback_requested", /(折り返し|かけ直して|後で(電話|かけて)|メールで(送って|お願い)|資料(を)?送って)/],
  ["human_needed", /(責任者|上司|クレーム|苦情|人間に代わって|担当者と直接|価格|料金|見積もり|契約条件)/],
  ["purpose_asked", /(どのようなご用件|ご用件(は|を)|要件(は|を)お聞かせ|どちら様|お名前(を|は)|会社名(を|は))/],
  ["interested", /(いいですよ|大丈夫です|お願いします|聞きましょう|詳しく|その日で|その時間で|空いて(い)?ます)/]
];

export function classifyUtterance(text = "") {
  const normalized = String(text).trim();
  if (!normalized) return "silence";
  for (const [label, pattern] of PATTERNS) {
    if (pattern.test(normalized)) return label;
  }
  return "unknown";
}

// Twilio の AnsweredBy など、回線側の判定を pathway の入力へ写像する。
export function classifyAnsweredBy(answeredBy = "") {
  const value = String(answeredBy).toLowerCase();
  if (value.startsWith("machine")) return "voicemail";
  if (value === "fax") return "wrong_number";
  if (value === "human") return "human_answered";
  return "unknown";
}

// 標準のテレアポは企業の代表電話へかける。名指しの担当者がいない場合は、
// 代表者か特定部門への取り次ぎを頼む形が既定になる。
export function targetLabel({ contactName = "", department = "", targetType = "" } = {}) {
  if (contactName) return `${contactName}様`;
  if (department) return `${department}のご担当者様`;
  if (targetType === "representative") return "代表者様";
  return "ご担当者様";
}

export function openingLine({ companyName = "", callerName = "", contactName = "", department = "", targetType = "representative" } = {}) {
  const who = callerName ? `${callerName}のAIアシスタント` : "AIアシスタント";
  const target = targetLabel({ contactName, department, targetType });
  return `お世話になっております。${companyName}の${who}です。通話内容は記録されます。${target}はいらっしゃいますでしょうか。`;
}

// 受付に用件を聞かれたときの一文。営業トークはせず、取り次ぎの判断材料だけ渡す。
export function purposeLine({ context = "", offer = "", contactName = "", department = "", targetType = "representative" } = {}) {
  const target = targetLabel({ contactName, department, targetType });
  const reason = context || offer || "業務改善のご提案";
  return `${reason}の件で、${target}へご連絡しました。短いご案内ですので、お繋ぎいただけますでしょうか。`;
}

export function pitchLine({ context = "", offer = "" } = {}) {
  const lead = context ? `${context}の件でご連絡しました。` : "ご連絡しました。";
  return `${lead}${offer}15分ほど、オンラインでご説明の時間をいただけないでしょうか。`;
}

function finish(outcome, say, extra = {}) {
  return { stage: "done", outcome, say, action: "hangup", ...extra };
}

// 現在の段階と相手の発話から、次の段階と発話を決める。
// 戻り値 action: speak / hangup / transfer / book
export function advancePathway({ stage = "gatekeeper", utterance = "", answeredBy = "", context = {} } = {}) {
  const signal = answeredBy ? classifyAnsweredBy(answeredBy) : classifyUtterance(utterance);

  if (signal === "voicemail") {
    return finish("voicemail", "", { leaveMessage: Boolean(context.leaveVoicemail) });
  }
  if (signal === "do_not_call") {
    return finish("do_not_call", "承知しました。今後お電話いたしません。失礼いたします。", {
      addToDoNotCall: true
    });
  }
  if (signal === "wrong_number") {
    return finish("wrong_number", "失礼いたしました。お電話番号を間違えたようです。", {
      addToDoNotCall: true
    });
  }

  if (stage === "gatekeeper") {
    switch (signal) {
      case "transferring":
        return { stage: "decision_maker", action: "speak", say: "", awaitingIdentity: true };
      case "absent":
        return finish("absent", "承知しました。お戻りの時刻を教えていただけますでしょうか。", {
          action: "speak_then_hangup",
          askReturnTime: true
        });
      case "refused":
        return finish("gatekeeper_blocked", "承知しました。失礼いたします。");
      case "callback_requested":
        return finish("callback_requested", "承知しました。改めてご連絡いたします。");
      case "purpose_asked":
        return { stage: "gatekeeper", action: "speak", say: purposeLine(context) };
      case "identity_confirmed":
        return {
          stage: "decision_maker",
          action: "speak",
          say: pitchLine(context),
          identityConfirmed: true
        };
      default:
        return { stage: "gatekeeper", action: "speak", say: purposeLine(context) };
    }
  }

  if (stage === "decision_maker") {
    switch (signal) {
      case "identity_confirmed":
        return { stage: "decision_maker", action: "speak", say: pitchLine(context), identityConfirmed: true };
      case "interested":
        return {
          stage: "booking",
          action: "speak",
          say: context.slotOptions?.length
            ? `ありがとうございます。${context.slotOptions.join("、または")}のどちらがご都合よろしいでしょうか。`
            : "ありがとうございます。ご都合のよい日時を教えていただけますでしょうか。"
        };
      case "refused":
        return finish("refused", "承知しました。お時間いただきありがとうございました。", {
          askReasonOnce: true
        });
      case "callback_requested":
        return finish("callback_requested", "承知しました。改めてご連絡いたします。");
      case "human_needed":
        return {
          stage: "done",
          outcome: "transferred_to_human",
          action: "transfer",
          say: "担当者にお繋ぎいたします。少々お待ちください。"
        };
      case "absent":
        return finish("absent", "承知しました。改めてご連絡いたします。");
      default:
        return { stage: "decision_maker", action: "speak", say: pitchLine(context) };
    }
  }

  if (stage === "booking") {
    switch (signal) {
      case "interested":
        return { stage: "booking", action: "book", say: "" };
      case "refused":
        return finish("refused", "承知しました。お時間いただきありがとうございました。");
      case "human_needed":
        return {
          stage: "done",
          outcome: "transferred_to_human",
          action: "transfer",
          say: "担当者にお繋ぎいたします。少々お待ちください。"
        };
      default:
        return {
          stage: "booking",
          action: "speak",
          say: context.slotOptions?.length
            ? `${context.slotOptions.join("、または")}のどちらがよろしいでしょうか。`
            : "ご都合のよい日時を教えていただけますでしょうか。"
        };
    }
  }

  return finish("no_answer", "");
}
