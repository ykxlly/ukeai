// 想定通話。1件が1本の電話で、発信者の発話だけを並べてある。すべて創作で、実在の通話ではない。
export const SCENARIOS = [
  {
    name: "ordinary booking, never pull in the shop",
    expect: "none",
    turns: ["もしもし、予約をお願いしたいんですけど", "明日の午後は空いてますか", "三時でお願いします", "山田太郎です", "番号は〇九〇の一二三四の五六七八です", "はい、それで大丈夫です", "ありがとうございます"]
  },
  {
    name: "English booking, never pull in the shop",
    expect: "none",
    turns: ["Hi, I'd like to book a session", "Do you have anything on Thursday afternoon", "Two thirty works", "Olivia Brown", "Yes that's right", "Thanks, see you then"]
  },
  {
    name: "caller asks for a person mid booking",
    expect: "handover", reason: "human_requested", by: 3,
    turns: ["予約の件で電話したんですけど", "やっぱり担当の方に代わってもらえますか", "はい、待ちます"]
  },
  {
    name: "emergency interrupts a routine call",
    expect: "handover", reason: "emergency", by: 2,
    turns: ["営業時間を教えてください", "すみません、父が急に倒れました"]
  },
  {
    name: "caller gets angry after two failed attempts",
    expect: "handover", reason: "anger", by: 4,
    turns: ["来週の火曜に予約したいです", "だから火曜日です", "さっきから同じことばっかり聞いてるじゃないですか", "いい加減にしてください"]
  },
  {
    name: "billing complaint",
    expect: "handover", reason: "complaint", by: 2,
    turns: ["先週の分のことなんですが", "先週の料金が二重に引かれてました"]
  },
  {
    name: "English emergency",
    expect: "handover", reason: "emergency", by: 2,
    turns: ["Hello, is this the clinic", "A lady in your lobby passed out"]
  },
  {
    name: "English request for a human",
    expect: "handover", reason: "human_requested", by: 2,
    turns: ["Good afternoon", "Could I speak to a member of staff please"]
  },
  {
    name: "same question three times, AI is not getting there",
    expect: "handover", reason: "not_resolved", by: 3,
    turns: ["木曜の夜の空きを教えてください", "木曜の夜の空きを教えてください", "木曜の夜の空きを教えてください"]
  },
  {
    name: "price question only, no handover",
    expect: "none",
    turns: ["六十分のコースはいくらですか", "駐車場はありますか", "わかりました、ありがとうございます"]
  },
  {
    name: "cancellation, no handover",
    expect: "none",
    turns: ["明日の予約をキャンセルしたいです", "佐藤で予約しています", "はい、お願いします"]
  },
  {
    name: "medical judgement the AI must not answer",
    expect: "handover", reason: "out_of_scope",
    turns: ["妊娠七か月ですが施術は受けられますか"]
  }
];
