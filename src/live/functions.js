// Gemini Live の関数宣言。既存 Dialogflow Webhook タグと同名にし、
// 実行は tools.js が既存ハンドラへ委譲する。
//
// 非同期方針:
// - 照会系（check_availability / get_business_info）は NON_BLOCKING。
//   会話を止めずに裏で照会し、結果は scheduling に従って伝える。
// - 約束系（create_booking / create_callback_request）は BLOCKING。
//   保存が確認できてから確定・折り返しを約束する。
// - 記録系（save_call_summary）は NON_BLOCKING + SILENT。

export const FUNCTION_SCHEDULING = {
  check_availability: "WHEN_IDLE",
  get_business_info: "INTERRUPTED",
  save_call_summary: "SILENT"
};

export const functionDeclarations = [
  {
    name: "check_availability",
    description:
      "指定した日時の空き状況を確認する。空きの有無を発信者へ伝える前に必ず呼ぶ。推測で空きを言わない。",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        date: { type: "STRING", description: "希望日。YYYY-MM-DD形式" },
        time: { type: "STRING", description: "希望時刻。HH:mm形式（24時間制）" },
        duration_minutes: { type: "INTEGER", description: "所要時間（分）。サービスの所要時間に合わせる" }
      },
      required: ["date", "time"]
    }
  },
  {
    name: "create_booking",
    description:
      "予約を確定する。日時・サービス・名前・電話番号を確認復唱し、発信者の同意を得てから呼ぶ。結果が返るまで予約完了と言わない。",
    parameters: {
      type: "OBJECT",
      properties: {
        date: { type: "STRING", description: "予約日。YYYY-MM-DD形式" },
        time: { type: "STRING", description: "予約時刻。HH:mm形式（24時間制）" },
        service_type: { type: "STRING", description: "サービス名。店舗のサービス一覧にある名称" },
        duration_minutes: { type: "INTEGER", description: "所要時間（分）" },
        name: { type: "STRING", description: "発信者の名前" },
        phone: { type: "STRING", description: "折り返し可能な電話番号。数字のみ" },
        people_count: { type: "INTEGER", description: "人数" },
        memo: { type: "STRING", description: "備考" }
      },
      required: ["date", "time", "name", "phone"]
    }
  },
  {
    name: "get_business_info",
    description: "営業時間、定休日、場所、料金などの店舗情報を取得する。",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        topic: { type: "STRING", description: "知りたい項目。例: 営業時間、場所、料金" }
      }
    }
  },
  {
    name: "create_callback_request",
    description:
      "担当者からの折り返し依頼を保存する。対応できない依頼、空き確認ができない場合に使う。保存結果が返ってから折り返しを約束する。",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING", description: "発信者の名前" },
        phone: { type: "STRING", description: "折り返し先の電話番号。数字のみ" },
        reason: { type: "STRING", description: "用件" },
        preferred_time: { type: "STRING", description: "折り返し希望時間帯" }
      },
      required: ["phone", "reason"]
    }
  },
  {
    name: "transfer_to_human",
    description:
      "担当者（人間）へ通話を転送する。発信者が人間との通話を求めた場合、怒っている場合、クレームや緊急の用件の場合に即座に呼ぶ。説得や引き止めをしない。",
    parameters: {
      type: "OBJECT",
      properties: {
        reason: { type: "STRING", description: "転送理由。例: 人間希望、クレーム、緊急" }
      },
      required: ["reason"]
    }
  },
  {
    name: "save_call_summary",
    description: "通話の要約を保存する。通話終了時に呼ぶ。発信者へは伝えない。",
    behavior: "NON_BLOCKING",
    parameters: {
      type: "OBJECT",
      properties: {
        intent: { type: "STRING", description: "用件の種別。例: 予約、問い合わせ、折り返し" },
        result: { type: "STRING", description: "結果。例: confirmed、callback、handled" },
        summary: { type: "STRING", description: "通話内容の要約" }
      },
      required: ["summary"]
    }
  }
];
