# Gemini Live 対話層 設計

Dialogflow CX の対話層を Gemini Live（`gemini-3.8-live`）へ置き換えるための設計。
既存の業務ロジック（空き確認、予約作成、FAQ、折り返し、通話要約）はそのまま流用し、
関数呼び出しの受け口にする。既存の Dialogflow Webhook 経路は残す。

## 構成

```
発信者 ──電話── Twilio（番号・着信）
                  │  TwiML: <Connect><Stream url="wss://.../voice/stream"/>
                  │  Media Streams（WebSocket、μ-law 8kHz、base64、20msフレーム）
                  ▼
              ブリッジ（src/live/twilio-bridge.js）
                  │  μ-law ⇄ PCM16 変換、リサンプル 8kHz⇄16/24kHz
                  │  割り込み時は Twilio へ clear イベント
                  ▼
              Gemini Live API（WebSocket、v1beta BidiGenerateContent）
                  │  入力: PCM16 16kHz mono / 出力: PCM16 24kHz mono
                  │  toolCall / toolResponse
                  ▼
              関数実行（src/live/tools.js）
                  │  既存 webhookHandlers をそのまま呼ぶ
                  ▼
              calendar.js / firestore.js（既存、無変更）
```

- 着信 Webhook `POST /voice/incoming` が TwiML を返し、Media Streams の接続先を指示する。
- 通話1件につき WebSocket 2本（Twilio 側と Live API 側）をブリッジが中継する。
- Cloud Run は WebSocket 対応。ただし同時接続数とタイムアウト（最大60分）の制約がある。
  通話が長い場合はセッション再開（session resumption）でつなぎ直す。

## 音声形式の変換

| 区間 | 形式 |
|---|---|
| Twilio Media Streams | μ-law（G.711）8kHz mono、base64、20msごとに160バイト |
| Live API 入力 | PCM16（リトルエンディアン）16kHz mono、base64 |
| Live API 出力 | PCM16 24kHz mono、base64 |

変換は `src/live/audio.js` に純粋関数として実装した。外部依存なし。

- 上り: μ-law デコード → 8kHz→16kHz 線形補間アップサンプル
- 下り: 24kHz→8kHz ダウンサンプル（3サンプル平均の簡易ローパス付き）→ μ-law エンコード
- 電話音声は帯域が狭く、線形補間で十分。品質不足が実測で出たら
  ポリフェーズフィルタへの置き換えを検討する。

## 遅延の見積もり

| 要素 | 目安 |
|---|---|
| 電話網 → Twilio → ブリッジ | 50〜150ms |
| ブリッジ変換 | 数ms |
| Live API 応答開始 | 数百ms（モデル側 VAD 含む） |
| 関数呼び出し（Calendar/Firestore） | 200ms〜2秒。非同期実行で会話は止まらない |

Dialogflow CX 経路と違い、認識→対話→合成の直列待ちがない。
割り込み（バージイン）は Live API の VAD が検知し、`serverContent.interrupted` を返す。
ブリッジは即座に Twilio へ `clear` を送り、再生中の音声を止める。

## 切断と再接続

- Live API はセッション上限があり、終了前に `goAway` を送る。
  ブリッジは `sessionResumptionUpdate` のハンドルを保持し、切断時に再接続して継続する。
- 再接続に失敗した場合は、折り返し依頼を保存してから通話を終える。
  「折り返します」と言って記録を残さない失敗を再発させない。
- Twilio 側の切断（`stop` イベント）では、通話要約を保存してから Live セッションを閉じる。

## 録音告知と個人情報

- 冒頭の挨拶で「AIが対応すること」「通話内容を記録すること」を必ず伝える（システム指示に固定）。
- 保存するのは通話要約と予約・折り返しに必要な項目のみ。生の音声は保存しない。
- 文字起こし（transcript）は Live API の入出力文字起こしを有効化して取得し、
  `save_call_summary` で保存する。保持期間と削除方針は製品化前に決める（既存の未決事項）。
- API キーはサーバー側のみで保持し、クライアントへ渡さない。
  Twilio 着信 Webhook は署名検証（`X-Twilio-Signature`）を入れるまでは
  公開 URL を知る第三者が偽着信を送れる点に注意する。本番前に必須。

## 関数定義と非同期方針

既存 Webhook タグをそのまま関数名にする。宣言は `src/live/functions.js`。

| 関数 | 実行方式 | scheduling | 理由 |
|---|---|---|---|
| `check_availability` | NON_BLOCKING | WHEN_IDLE | 照会中も会話を続け、結果は発話の切れ目で伝える |
| `create_booking` | BLOCKING | — | 確定結果を待ってから「予約が完了しました」と言う。約束の前に保存確認が要る |
| `get_business_info` | NON_BLOCKING | INTERRUPTED | 営業時間等の即答。割り込んで伝えてよい |
| `create_callback_request` | BLOCKING | — | 保存が確認できてから折り返しを約束する |
| `save_call_summary` | NON_BLOCKING | SILENT | 通話終了時の記録。発信者へ伝える必要がない |

- `create_booking` の冪等キーは既存実装のまま（セッションID＋日時＋電話番号＋サービス）。
  ブリッジは通話ごとに安定したセッションID（Twilio CallSid）を渡す。
- 関数の引数は既存ハンドラの parameters 形式に合わせる。
  日付は `YYYY-MM-DD`、時刻は `HH:mm` でモデルに渡させる（システム指示で固定）。
  相対表現（明日、来週の土曜、午後3時）はモデルが絶対日時に変換し、確認復唱する。

## システム指示

`src/live/prompt.js` が Firestore の店舗設定（店名、営業時間、サービス一覧、住所）から
組み立てる。店舗情報が取れない場合は汎用の受付文面にフォールバックする。

要点は、日本語で話すこと、冒頭でAI対応と記録を告知すること、
予約は日時・サービス・名前・電話番号を聞き取り確認復唱すること、
空き確認と予約確定は必ず関数を使うこと（推測で空きを言わない）、
対応できない場合は折り返しへ誘導すること。

## 検証計画

### 実電話なしで確認できる範囲

1. 音声変換の単体確認: μ-law⇄PCM16 の往復、8→16kHz と 24→8kHz のサンプル数。
   既知のテストベクタ（無音、最大振幅、正弦波）で確認する。
2. 関数呼び出しの単体確認: `tools.js` の各関数をモック入力で呼び、
   既存ハンドラと同じ結果形式が返ることを確認する。
   特に `create_booking` の冪等性（同一入力の再送で二重登録しない）と
   Calendar 失敗時の折り返し保存。
3. Live API 接続の確認: API キーを用意したうえで、テキスト入力のみのセッションを開き、
   setup → setupComplete、関数呼び出しの往復、toolResponse の scheduling 指定が
   通ることを確認する。音声なしでもここまでは検証できる。
4. ブリッジの疑似接続: Twilio Media Streams のイベント列（connected、start、media、stop）を
   ローカルで再生し、変換と clear 送信の経路を確認する。

### 実電話テストの手順と受入条件

前提: Twilio 番号、Gemini API キー、デプロイ済みブリッジ、署名検証の有効化。

1. テスト番号へ発信し、冒頭告知と挨拶が聞こえること。
2. FAQ（営業時間、場所、料金）に正しく答えること。
3. 予約が成立し、Calendar イベント、Firestore 予約、管理画面の3か所に反映されること。
4. 空きのない時間を指定したとき、別の時間を提案するか折り返しへ誘導すること。
5. 発話中に割り込んで訂正できること（バージイン）。
6. 対応できない依頼で折り返しが保存され、管理画面で追えること。
7. 通常予約10件中8件が人手なしで完了すること（既存 Phase 9 の受入条件を踏襲）。
8. 通話終了後に要約が保存されていること。

## 残る判断

- 電話事業者: Twilio 先行が既存 docs の推奨。Media Streams 前提の本設計も Twilio 基準。
  Telnyx でも同等の音声ストリームは可能だが、イベント形式が異なるためブリッジの差し替えが要る。
- Gemini API キーの用意と、無料枠か有料枠か（無料枠は入出力が製品改善に使われる）。
- 実電話テストの進め方: テスト番号の取得、既存店舗番号の転送開始時期。
- Dialogflow CX 経路の扱い: 並行運用か、Live 経路の安定後に廃止か。
