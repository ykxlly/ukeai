# ukeai — an AI phone receptionist that hands the call to a person before it goes wrong

ukeai answers a small shop's phone, takes bookings against the shop's Google Calendar, and
hands the call to a human the moment it stops being a booking. Two things are kept away from
the language model: **who gets the call**, decided by rules plus a small trained classifier in
`src/handoff/`, and **what may be promised**, checked against the record before the agent says
it. Held out: 75% of the calls that need a person reach one, while 10% of ordinary calls pull
the shop in; one decision takes 36 microseconds and no network call.
Run `npm run demo:handoff` to watch one call, or `npm run eval:handoff` for the numbers.

# ukeai — AI電話受付

既存の電話番号にかかってくる電話を、AIが自然会話で受付するMVPです。
従来の「1を押してください」型IVRではなく、利用者が普通に話すだけで、予約、FAQ回答、担当者転送、折り返し依頼を処理できます。

**技術スタック**: Node.js / Cloud Run / Firestore / Google Calendar / Dialogflow CX / Gemini Live API / Twilio Media Streams

**対話層は2系統**（どちらも同じ業務ロジックにつながります）

- **Gemini Live経路**: Twilio Media Streams → 音声ブリッジ → Gemini Live API → 業務ロジック。照会系（空き確認・店舗情報）は会話を止めずに裏で実行し、約束系（予約確定・折り返し）は保存確認まで待つ設計。設計書は [docs/gemini-live-design.md](docs/gemini-live-design.md)
- **Dialogflow CX経路**: 電話接続なしでも回せる無料最小構成。Webhook経由で同じ予約・FAQ・転送処理を呼ぶ

**状態**: 業務ロジックと対話層はローカル実装・lint確認済み。実電話接続とデプロイはこれから。

---

以下はMVP仕様の詳細です。

# AI Phone Receptionist MVP Specification

## 1. Product Summary

### Objective

店舗や事業者の既存電話番号をAI受付化し、電話対応の取りこぼしを減らします。

MVPでは、1店舗向けに以下を実現します。

- AIが電話に応答する
- 予約希望を聞き取る
- 空き枠を確認する
- Google Calendarに予約を登録する
- 営業時間、アクセス、料金などのFAQに答える
- 担当者へ転送する
- 転送できない場合は折り返し依頼を保存する
- 通話履歴、要約、予約履歴を管理画面で確認する

### Target Users

最初の対象は、予約や問い合わせの型が比較的決まっている小規模事業者です。

- 美容室
- 整体、整骨院
- 歯科
- クリニック
- 士業事務所
- 飲食店
- 修理、清掃、水道、鍵などのホームサービス

MVPでは、整体または美容室のような「サービス種別 + 日時 + 顧客情報」で予約が成立する業種を想定します。

## 2. System Architecture

### Free-Minimal GCP Architecture

```text
Cloud Run
  -> Firestore
  -> Google Calendar
  -> Admin UI
  -> Dialogflow-compatible webhook stub
```

This is the first implementation target. It keeps the business logic, booking records, FAQ data, and webhook contract in place while avoiding paid telephony during early development.

### Phone-Enabled Architecture

```text
Existing phone number
  -> call forwarding
Twilio or Telnyx
  -> Dialogflow CX or compatible voice agent
Cloud Run
  -> Firestore
  -> Google Calendar
  -> Email or LINE notification
```

Phone integration is added after the free-minimal MVP works locally and on Cloud Run.

### Components

| Component | Role |
| --- | --- |
| Cloud Run | Webhook、業務ロジック、管理画面 |
| Firestore | 店舗情報、予約、通話履歴、FAQ保存 |
| Google Calendar API | 空き枠確認、予約登録、変更、キャンセル |
| Dialogflow CX | 後続フェーズの音声会話、用件分類、会話フロー管理 |
| Twilio or Telnyx | 後続フェーズの電話番号、着信転送、通話接続 |
| Email or LINE | 後続フェーズの予約完了、折り返し依頼、エラー通知 |

### Free-Minimal GCP Services

Start with only these Google Cloud services:

| Service | Required Now | Purpose |
| --- | --- | --- |
| Cloud Run | Yes | Node.js app hosting |
| Firestore | Yes | MVP data store |
| Google Calendar API | Yes | Booking calendar integration |
| Cloud Build | Deploy only | Build container during deploy |
| Artifact Registry | Deploy only | Store Cloud Run container image |

Delay these until phone testing:

| Service | Required Later | Reason |
| --- | --- | --- |
| Dialogflow CX | Later | Voice conversation and call flow |
| Secret Manager | Later | Production secret storage |
| Twilio or Telnyx | Later | Real phone calls are not free |
| LINE or SMTP | Later | Notifications can be skipped during MVP0 |
| Cloud Logging / Monitoring custom setup | Later | Default Cloud Run logs are enough at first |
 
### Cost Control

- Keep Cloud Run `min-instances=0`.
- Use one region, preferably `asia-northeast1`.
- Use Firestore Native mode with the default database.
- Avoid Twilio/Telnyx until webhook and booking logic work.
- Do not enable Dialogflow CX until the phone conversation flow is ready to test.
- Use local `.env` during development. Move to Secret Manager only before production-like deploys.

### Design Principle

無料最小構成では、Cloud Runに会話Webhook、業務ロジック、簡易管理画面を同居させます。
Dialogflow CXやTwilioは後続フェーズで接続します。

```text
Cloud Run
  - Dialogflow互換Webhookを受ける
  - 空き枠を確認する
  - 予約を作成する
  - FAQを検索する
  - 折り返し依頼を保存する
  - 転送先を決める
  - 通知を送る

Firestore
  - 店舗設定
  - FAQ
  - 予約履歴
  - 通話履歴
  - 顧客情報
```

## 3. MVP Scope

### In Scope

- AI電話応答
- 用件分類
- 予約受付
- 空き枠確認
- Google Calendar予約登録
- FAQ回答
- 担当者転送
- 転送失敗時の折り返し依頼
- 通話要約保存
- 通話履歴保存
- 予約履歴管理
- 簡易管理画面
- メールまたはLINE通知

### Out of Scope

- 決済
- 複雑なクレーム対応
- 医療判断
- 法律判断
- キャンセル料請求
- 複数店舗管理
- 高度なCRM連携
- 完全自動の例外対応

## 4. Admin Screen Design

管理画面はCloud Run上に同居させ、最初は最小限の画面で運用します。

```text
/admin
/admin/bookings
/admin/calls
/admin/faqs
/admin/settings
```

### Dashboard

表示項目:

- 本日の着信数
- 本日の予約数
- 未対応の折り返し件数
- AI対応成功率
- 直近の通話履歴
- 直近の予約

操作:

- 通話詳細を見る
- 予約詳細を見る
- 未対応折り返しを確認する

### Bookings

表示項目:

- 予約日時
- 顧客名
- 電話番号
- サービス種別
- 人数
- ステータス
- 作成元通話
- メモ

ステータス:

- `confirmed`
- `pending`
- `cancelled`
- `needs_follow_up`

操作:

- 予約詳細を見る
- ステータス変更
- Google Calendarを開く
- メモ追加

### Calls

表示項目:

- 着信日時
- 発信者番号
- 用件
- 対応結果
- 通話要約
- 予約ID
- 録音URL
- 文字起こし

対応結果:

- `booked`
- `answered_faq`
- `transferred`
- `callback_requested`
- `failed`
- `spam`

操作:

- 通話詳細を見る
- 折り返し済みにする
- 予約に紐づける

### FAQs and Business Info

編集項目:

- 店舗名
- 営業時間
- 定休日
- 住所
- アクセス
- 料金
- サービスメニュー
- 予約ルール
- キャンセルポリシー
- よくある質問

FAQ例:

- 駐車場はありますか？
- 当日予約できますか？
- 支払い方法は何がありますか？
- 子ども連れでも大丈夫ですか？

### Settings

設定項目:

- AI受付の名前
- 挨拶文
- 転送先電話番号
- 営業時間外の動作
- 無応答時の動作
- 通知先メール
- LINE通知Webhook
- Google Calendar連携
- 通話録音ON/OFF

## 5. Conversation Design

### Main Flow

```text
Incoming call
  -> greeting
  -> intent classification
  -> booking / FAQ / transfer / callback / other
  -> collect required information
  -> confirmation
  -> execute action
  -> closing message
```

### Opening Message

```text
お電話ありがとうございます。{businessName}です。
ご予約、営業時間の確認、アクセス、担当者へのおつなぎなどを承れます。
ご用件をお話しください。
```

### Intents

| Intent | Description |
| --- | --- |
| `make_booking` | 新規予約 |
| `change_booking` | 予約変更 |
| `cancel_booking` | 予約キャンセル |
| `ask_hours` | 営業時間確認 |
| `ask_location` | 場所、アクセス確認 |
| `ask_price` | 料金確認 |
| `ask_service` | サービス内容確認 |
| `request_human` | 担当者転送 |
| `request_callback` | 折り返し依頼 |
| `other` | その他 |

### Booking Flow

Required parameters:

- `name`
- `phone`
- `date`
- `time`
- `people_count`
- `service_type`
- `memo`

Example:

```text
AI:
ご予約ですね。ご希望の日にちはいつですか？

User:
明日の午後で。

AI:
ありがとうございます。ご希望の時間帯はありますか？

User:
15時くらい。

AI:
15時で空き状況を確認します。お名前をフルネームでお願いします。

User:
山田太郎です。

AI:
ありがとうございます。山田太郎様、明日15時、整体60分で予約をお取りしてよろしいですか？
```

Confirmation success:

```text
予約が完了しました。
明日15時にお待ちしております。
変更やキャンセルの場合は、こちらの番号へ再度お電話ください。
```

No availability:

```text
申し訳ありません。その時間は埋まっています。
15時30分、または16時でしたら空きがあります。どちらがよろしいですか？
```

### FAQ Flow

Example:

```text
User:
営業時間を教えて。

AI:
営業時間は平日10時から20時、土日祝日は10時から18時です。
定休日は水曜日です。
```

### Transfer Flow

```text
User:
人につないで。

AI:
承知しました。担当者におつなぎします。
つながらない場合は折り返し依頼として承ります。
```

Transfer failure:

```text
ただいま担当者が電話に出られません。
折り返しをご希望の場合は、お名前とご用件をお伺いします。
```

### Callback Flow

Required parameters:

- `name`
- `phone`
- `reason`
- `preferred_time`

Completion:

```text
承知しました。担当者より折り返しご連絡いたします。
```

## 6. API Design

Cloud RunにAPIと管理画面をまとめます。

### Dialogflow Webhook

```text
POST /webhook/dialogflow
```

Webhook tags:

- `check_availability`
- `create_booking`
- `update_booking`
- `cancel_booking`
- `get_business_info`
- `create_callback_request`
- `transfer_call`
- `save_call_summary`

Example request:

```json
{
  "fulfillmentInfo": {
    "tag": "create_booking"
  },
  "sessionInfo": {
    "session": "projects/example/locations/global/agents/example/sessions/abc",
    "parameters": {
      "name": "山田太郎",
      "phone": "09012345678",
      "date": "2026-10-10",
      "time": "15:00",
      "service_type": "整体60分",
      "people_count": 1
    }
  }
}
```

Example response:

```json
{
  "fulfillment_response": {
    "messages": [
      {
        "text": {
          "text": [
            "予約が完了しました。明日15時にお待ちしております。"
          ]
        }
      }
    ]
  },
  "sessionInfo": {
    "parameters": {
      "booking_status": "confirmed"
    }
  }
}
```

### Admin APIs

```text
GET    /admin/dashboard
GET    /admin/bookings
GET    /admin/bookings/:id
PATCH  /admin/bookings/:id
GET    /admin/calls
GET    /admin/calls/:id
PATCH  /admin/calls/:id
GET    /admin/business
PATCH  /admin/business
GET    /admin/faqs
POST   /admin/faqs
PATCH  /admin/faqs/:id
DELETE /admin/faqs/:id
GET    /admin/settings
PATCH  /admin/settings
```

## 7. Database Design

Firestoreを利用します。

```text
businesses/{businessId}
businesses/{businessId}/faqs/{faqId}
businesses/{businessId}/bookings/{bookingId}
businesses/{businessId}/calls/{callId}
businesses/{businessId}/callbackRequests/{callbackId}
businesses/{businessId}/settings/{settingId}
```

### businesses

```json
{
  "name": "サンプル整体院",
  "phone": "0312345678",
  "address": "東京都渋谷区...",
  "timezone": "Asia/Tokyo",
  "calendarId": "primary",
  "transferPhone": "09012345678",
  "businessHours": {
    "mon": [{"open": "10:00", "close": "20:00"}],
    "tue": [{"open": "10:00", "close": "20:00"}],
    "wed": [],
    "thu": [{"open": "10:00", "close": "20:00"}],
    "fri": [{"open": "10:00", "close": "20:00"}],
    "sat": [{"open": "10:00", "close": "18:00"}],
    "sun": [{"open": "10:00", "close": "18:00"}]
  },
  "createdAt": "2026-10-09T10:00:00+09:00",
  "updatedAt": "2026-10-09T10:00:00+09:00"
}
```

### faqs

```json
{
  "question": "駐車場はありますか？",
  "answer": "近隣のコインパーキングをご利用ください。",
  "category": "access",
  "enabled": true,
  "createdAt": "2026-10-09T10:00:00+09:00",
  "updatedAt": "2026-10-09T10:00:00+09:00"
}
```

### bookings

```json
{
  "customerName": "山田太郎",
  "customerPhone": "09012345678",
  "date": "2026-10-10",
  "startTime": "15:00",
  "endTime": "16:00",
  "serviceType": "整体60分",
  "peopleCount": 1,
  "status": "confirmed",
  "calendarEventId": "abc123",
  "callId": "call_001",
  "memo": "腰痛相談",
  "createdAt": "2026-10-09T10:00:00+09:00",
  "updatedAt": "2026-10-09T10:00:00+09:00"
}
```

### calls

```json
{
  "callerPhone": "09012345678",
  "startedAt": "2026-10-09T10:00:00+09:00",
  "endedAt": "2026-10-09T10:03:00+09:00",
  "intent": "make_booking",
  "result": "booked",
  "summary": "山田太郎様から整体60分の予約。10月10日15時で確定。",
  "transcript": "...",
  "recordingUrl": "https://example.com/recordings/call_001.mp3",
  "bookingId": "booking_001",
  "needsFollowUp": false,
  "createdAt": "2026-10-09T10:00:00+09:00",
  "updatedAt": "2026-10-09T10:03:00+09:00"
}
```

### callbackRequests

```json
{
  "customerName": "佐藤花子",
  "customerPhone": "08012345678",
  "reason": "料金について詳しく聞きたい",
  "preferredTime": "本日18時以降",
  "status": "open",
  "callId": "call_002",
  "createdAt": "2026-10-09T11:00:00+09:00",
  "updatedAt": "2026-10-09T11:00:00+09:00"
}
```

### settings

```json
{
  "assistantName": "AI受付",
  "greetingMessage": "お電話ありがとうございます。サンプル整体院です。",
  "afterHoursMode": "callback",
  "noAnswerMode": "ai_reception",
  "notificationEmail": "owner@example.com",
  "lineWebhookUrl": "",
  "recordingEnabled": true,
  "createdAt": "2026-10-09T10:00:00+09:00",
  "updatedAt": "2026-10-09T10:00:00+09:00"
}
```

## 8. Implementation Plan

### Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

PowerShellで現在のターミナルに `.env` を読み込む場合:

```powershell
Copy-Item .env.example .env
.\scripts\load-env.ps1 .env
npm run dev
```

Required local environment variables:

```env
GOOGLE_CLOUD_PROJECT=your-gcp-project-id
ADMIN_USERNAME=admin
ADMIN_PASSWORD=your-local-password
```

Health check:

```bash
curl http://localhost:8080/healthz
```

Dialogflow CX webhook endpoint:

```text
POST /webhook/dialogflow
```

Admin screen:

```text
GET /admin
```

Cloud Run expects the app to listen on `PORT`, which defaults to `8080` locally.

Seed Firestore with sample business data and FAQs:

```bash
npm run seed
```

Test the Dialogflow-compatible booking webhook locally:

```bash
curl -X POST http://localhost:8080/webhook/dialogflow \
  -H "Content-Type: application/json" \
  -d '{
    "fulfillmentInfo": { "tag": "create_booking" },
    "sessionInfo": {
      "parameters": {
        "name": "山田太郎",
        "phone": "09012345678",
        "date": "2026-10-11",
        "time": "15:00",
        "service_type": "整体60分",
        "people_count": 1,
        "memo": "テスト予約",
        "duration_minutes": 60
      }
    }
  }'
```

If `GOOGLE_CALENDAR_ID` is configured but Calendar API is disabled or the service account is not shared on the calendar, the MVP still saves the booking to Firestore and marks Calendar creation as skipped.

Cloud Run deployment instructions live in [docs/deployment.md](docs/deployment.md).
Dialogflow CX setup lives in [docs/dialogflow-cx-blueprint.md](docs/dialogflow-cx-blueprint.md).
Phase 9-13 test and rollout checklist lives in [docs/phase-9-13-checklist.md](docs/phase-9-13-checklist.md).
Phase 8-15 rollout checklist lives in [docs/phase-8-15-rollout.md](docs/phase-8-15-rollout.md).
Phase 9 phone provider setup lives in [docs/phase-9-phone-provider-setup.md](docs/phase-9-phone-provider-setup.md).

Create the base Dialogflow CX intents and an isolated flow draft:

```bash
npm run setup:cx
```

Create/update the MVP CX pages, routes, no-input/no-match handlers, and webhook fulfillment tags:

```bash
npm run setup:cx:flow
```

Run the Phase 8 webhook verification against Cloud Run:

```bash
npm run verify:phase8
```

Run the Dialogflow CX form verification:

```bash
npm run verify:cx:form
```

Run the full one-store MVP verification:

```bash
npm run verify:mvp
```

### Phase 1: Foundation

- GCPプロジェクト作成
- Firestore作成
- Cloud Run用アプリ作成
- Google Calendar API有効化
- ローカル `.env` 設定
- Cloud Runへデプロイ

### Phase 1.5: Free-Minimal MVP

- `/healthz` 動作確認
- `/webhook/dialogflow` 動作確認
- `/admin` Basic認証確認
- Firestoreへの予約保存
- Firestoreへの折り返し依頼保存
- Google Calendarへの予約登録
- 管理画面で予約、通話、FAQを確認

### Phase 2: Dialogflow CX Conversation

- Dialogflow CX API有効化
- Dialogflow CX Agent作成
- 開始フロー作成
- 用件分類Intent作成
- 予約Intent作成
- FAQ Intent作成
- 転送Intent作成
- 折り返しIntent作成
- 予約パラメータ定義
- 確認フロー作成

### Phase 3: Webhook

- `POST /webhook/dialogflow` 実装
- `check_availability` 実装
- `create_booking` 実装
- `get_business_info` 実装
- `create_callback_request` 実装
- `save_call_summary` 実装

### Phase 4: Google Calendar

- Google Calendar API有効化
- サービスアカウント設定
- 空き枠確認
- イベント作成
- イベント更新
- イベントキャンセル

### Phase 5: Admin

- `/admin/dashboard`
- `/admin/bookings`
- `/admin/calls`
- `/admin/faqs`
- `/admin/settings`

### Phase 6: Phone Integration

- TwilioまたはTelnyx番号取得
- TwilioとDialogflow CXを接続
- Twilio番号へ発信テスト
- 日本語音声テスト
- 担当者転送テスト
- 通話ログ保存テスト
- 既存番号からの転送テスト

### Phase 7: Notifications

- 予約完了通知
- 折り返し依頼通知
- エラー通知
- 管理者向け日次サマリー

### Phase 8: Tests

- 予約成功
- 空きなし
- FAQ回答
- 担当者転送
- 転送失敗から折り返し
- 聞き取り失敗
- 無言
- 途中切断
- 営業時間外

## 9. MVP Completion Criteria

MVPは以下を満たしたら完成とします。

- 電話をかけるとAIが応答する
- AIが予約希望を聞き取れる
- AIが空き枠を確認できる
- 予約をGoogle Calendarに登録できる
- FAQに回答できる
- 担当者へ転送できる
- 担当者が出ない場合、折り返し依頼を保存できる
- 通話履歴が保存される
- 通話要約が保存される
- 管理画面で予約、通話、FAQ、設定を確認できる

## 10. Future Enhancements

- 複数店舗対応
- 業種別テンプレート
- LINE公式アカウント連携
- SMS確認
- CRM連携
- 顧客台帳
- 予約変更とキャンセルの完全自動化
- 通話品質分析
- FAQ自動改善
- 人間オペレーターへのエスカレーション管理
- 料金プラン管理
- Stripe決済


---

# ForgeHacks December 2026 — what was added during the hackathon

The reception pipeline above (Gemini Live, Dialogflow CX webhook, Firestore, Google Calendar)
existed before the event and is the base. What follows was built during the hackathon week
and lives in `src/handoff/`, `data/handoff/`, `scripts/*handoff*.js` and `test/handoff.test.js`.

## The problem with an AI answering a shop's phone

The AI is not the risk. The risk is the AI deciding. A generative model asked
"should I transfer this call?" answers differently on the same sentence from one run to the
next, and it will happily tell a caller "you're booked" before anything has been written down.
For a shop, both are worse than a missed call.

So the model keeps the part it is good at — understanding speech and writing a sentence —
and two things are taken away from it:

1. **Who gets the call.** A rule layer plus a small trained classifier decides, in code.
2. **What may be promised.** A sentence that claims a booking, a callback or an open slot is
   checked against the record before it stands.

## 1. The handover decision

`src/handoff/policy.js` is the only place a call is handed to a person.

- **Rules fire first and fire once.** Emergencies, a caller asking for a human, and complaints
  about money or being hurt transfer on the spot, whatever the model thinks. The pattern that
  matched is kept as the evidence.
- **Everything else is a number.** A two-class logistic regression gives one score: how much
  this call looks like one a person should take. Above 0.65 twice in a row, the call transfers.
- **A question the AI must not answer is not a transfer.** Medication, pregnancy, refunds:
  the AI stops answering and takes a name and number, so the shop gets a note instead of a
  ringing phone. One signal is enough for that, because it costs the shop less.
- **Going in circles counts.** The same request three times hands the call over by itself.

Every decision carries its reason, its source (rule, model, confirmed model, repetition),
the score and the caller's own sentence, and all of it is saved with the call.

## 2. The promise guard

`src/handoff/promise-guard.js` reads what the agent is about to say. If the sentence claims a
confirmed booking, a callback or an available slot and the record does not back it, the claim
is blocked and a replacement sentence is supplied. `npm run demo:handoff` shows this happening.

## How the models were trained

- 440 utterances for training, 160 held out for the test, half Japanese and half English,
  all written for this project. No real caller was recorded. `data/handoff/*.txt`.
- Features are character 2- and 3-grams plus English word n-grams, so Japanese needs no tokenizer.
- Two logistic regressions: one binary model that makes the decision (ordinary calls weighted
  2.5× because pulling a shop into an ordinary call is the costlier mistake), and a six-class
  model that only names the reason afterwards. Weights are checked in; nothing is trained at
  call time and no network call is made to decide.
- The threshold and the "confirm it twice" rule were chosen by 5-fold cross-validation on the
  training set alone (`npm run tune:handoff`), under a product cap: at most 10% of ordinary
  calls may reach the shop.

## Results

Held out: 160 utterances the models never saw, and 160 calls built from them.
Reproduce with `npm run train:handoff && npm run tune:handoff && npm run eval:handoff`
(`results/handoff-eval.json`, `results/handoff-eval.txt`).

| | |
| --- | --- |
| Utterance reaches a person when it should | 82% |
| Utterance reaches a person when it should not | 15% |
| **Call reaches a person when it should** | **75%** |
| **Ordinary call that pulls the shop in** | **10%** |
| Same policy without the second signal | 93% reached, 38.3% ordinary calls pulled in |
| Scripted calls passing | 22/24, with 2 known misses written down |
| Time to decide one utterance | 36 microseconds, no network call |

Per utterance: emergency 95%, anger 85%, complaint 85%, a caller asking for a human 80%,
out-of-scope questions 65%.

### One call it still gets wrong

```
caller: I'd like Thursday at two                 score 0.00   keep going
caller: No, Thursday                             score 0.04   keep going
caller: Why is this so difficult for you         score 0.04   keep going
caller: I'm sick and tired of this phone thing   score 0.97   still keep going
→ the call is never handed over
```

The last turn is as clear as it gets, and the policy still sits on it, because the rule asks
for two turns in a row above the line and the turn before it was calm. That rule is what holds
ordinary calls to 10%; letting a single turn above 0.95 fire on its own was measured during
tuning and gives 76.8% of calls reaching a person instead of 66.8%, at 23.8% of ordinary calls
pulling the shop in. At that price it is off. The same conversation in Japanese is handed over,
because the quieter turns there score 0.71 and 0.99 rather than 0.04 and 0.97, so the two-in-a-row
rule is satisfied. Both failing calls are in `test/scenarios.js`, marked as known misses, so they
stay in sight.

## What is honest about these numbers

- The data is synthetic. It was written to be hard (an angry caller and a complaint look alike)
  but it is not real traffic, and the split of call types is not a real shop's.
- The test set was measured once before the thresholds were tuned, and the tuning itself used
  only cross-validation on the training set. The numbers above are from the run after tuning.
- No phone line is connected. The decision layer is wired into the live bridge
  (`src/live/twilio-bridge.js`) and covered by tests, but it has never run on a real call.
- In the audio path the promise guard corrects the agent on the next turn; it cannot unsay
  audio that already played.

## What the shop gets afterwards

Every decision is stored with the call, so the shop can see why its phone rang.
`npm run demo:handoff -- --save` writes `results/sample-call-log.json`:

```json
{ "speaker": "caller",
  "text": "こちらに通ってから悪化してるんですけど、どうなってるんですか",
  "escalate": true, "action": "transfer", "reason": "anger",
  "source": "model_confirmed", "escalationScore": 0.89,
  "evidence": "こちらに通ってから悪化してるんですけど、どうなってるんですか",
  "turn": 3 }
```

`source` says what made the call: `rule` for the fixed patterns, `model_confirmed` for a score
over the line twice in a row, `repeat` for a caller going in circles. `evidence` is the
caller's own sentence, never a paraphrase.

## Try it

```bash
npm install
npm test              # 34 tests
npm run demo:handoff  # replay one call: scores, the decision, the blocked promise
npm run eval:handoff  # the table above, from the held-out data
```
