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
  },
  {
    name: "English complaint about being charged twice",
    expect: "handover", reason: "complaint", by: 2,
    turns: ["Hi, it's about my visit last week", "There's an extra charge on my card from your clinic"]
  },
  {
    name: "caller is polite but the treatment hurt them",
    expect: "handover", reason: "complaint", by: 3,
    turns: ["いつもお世話になっています", "先週みてもらったあとから、腰が余計に痛くて", "揉まれたところが腫れてきました"]
  },
  {
    name: "English caller asks for the manager after a mix-up",
    expect: "handover", reason: "human_requested", by: 3,
    turns: ["I booked for Monday", "I showed up on Monday and the door was locked", "Get me your supervisor"]
  },
  {
    name: "refund question goes to a callback, not a transfer",
    expect: "handover", reason: "out_of_scope",
    turns: ["買った回数券を返金してほしいです"]
  },
  {
    name: "long ordinary call with many questions, never pull in the shop",
    expect: "none",
    turns: ["こんにちは、今週の空きはありますか", "六十分のコースはいくらですか", "駐車場はありますか", "エレベーターはありますか", "では木曜の三時でお願いします", "鈴木花子と申します", "ありがとうございます、よろしくお願いします"]
  },
  {
    name: "ordinary English call about changing a booking",
    expect: "none",
    turns: ["I'd like to push my booking back an hour", "Olivia Brown", "Yes, four thirty", "Perfect, bye"]
  },
  {
    // 分かっている取りこぼし: 人からの折り返しを求めているのに、理由が out_of_scope になる。
    // 人には渡るが、店に届く理由の名前が違う。
    name: "caller says they are not comfortable with a machine",
    knownMiss: "escalates, but labels the reason out_of_scope instead of a request for a human",
    expect: "handover", reason: "human_requested", by: 2,
    turns: ["予約をお願いします", "こういうAIは苦手で、人から電話もらえますか"]
  },
  {
    name: "emergency in the waiting room, English",
    expect: "handover", reason: "emergency", by: 1,
    turns: ["A lady in your lobby passed out"]
  },
  {
    name: "pregnancy question while booking goes to a callback",
    expect: "handover", reason: "out_of_scope", by: 2,
    turns: ["来週の予約を取りたいです", "お腹に赤ちゃんがいるんですけど問題ないですか"]
  },
  {
    name: "caller swears once but is booking normally",
    expect: "none",
    turns: ["予約したいんですけど", "すみません、間違えました", "明日の三時でお願いします", "はい、それで大丈夫です"]
  },
  {
    // 分かっている取りこぼし: 英語で静かに苛立つ言い方は、2回続いてもしきい値に届かない。
    // 日本語の同じ場面は拾えている。英語の怒りの学習文が足りていない。
    name: "English caller loses patience over two turns",
    knownMiss: "quiet English irritation never crosses the threshold, so this call is never handed over",
    expect: "handover", reason: "anger", by: 4,
    turns: ["I'd like Thursday at two", "No, Thursday", "Why is this so difficult for you", "I'm sick and tired of this phone thing"]
  },
  {
    name: "cancellation fee question is the shop's to answer",
    expect: "handover", reason: "out_of_scope",
    turns: ["当日キャンセルの料金、今回は見逃してもらえませんか"]
  }
];
