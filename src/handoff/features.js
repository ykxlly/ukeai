// 日本語と英語が混ざる短い発話を同じ関数で特徴量にする。
// 日本語は分かち書きしないので文字 n-gram、英語は語も使う。学習時と推論時で同じ関数を使う。

const ASCII_WORD = /[a-z][a-z']*/g;

export function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    // 全角英数を半角に寄せる
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\s\u3000]+/g, " ")
    .trim();
}

export function featurize(text) {
  const s = normalize(text);
  const feats = [];
  // 文字 bigram / trigram。日本語の「代わって」「倒れ」などを分かち書きなしで拾う。
  const padded = `\u0002${s}\u0003`;
  for (let n = 2; n <= 3; n += 1) {
    for (let i = 0; i + n <= padded.length; i += 1) {
      feats.push(`c${n}:${padded.slice(i, i + n)}`);
    }
  }
  // 英語の語 unigram / bigram
  const words = s.match(ASCII_WORD) ?? [];
  for (let i = 0; i < words.length; i += 1) {
    feats.push(`w:${words[i]}`);
    if (i + 1 < words.length) feats.push(`w2:${words[i]}_${words[i + 1]}`);
  }
  return feats;
}
