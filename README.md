# conference-checkin

> **可操作網址：** https://conference-checkin-rho.vercel.app
>
> **GitHub repository：** https://github.com/wuleoeluw/conference-checkin
>
> **作業示範登入：**
>
> - 工作人員：`staff-001@local.invalid` / `staff1234`
> - 管理員：`admin@conference.local` / `admin1234`
>
> 以上帳密只供本機記憶體模式與作業展示；正式活動必須更換並改用安全的帳號佈建流程。

## 目錄

- [需求定義](#需求定義)
  - [業務背景](#業務背景)
  - [業務需求](#業務需求)
  - [軟體工程需求](#軟體工程需求)
  - [評分重點](#評分重點)
- [架構與即時機制選擇](#架構與即時機制選擇)
- [已實作功能](#已實作功能)
- [資料表與 API](#資料表與-api)
- [本機啟動與測試](#本機啟動與測試)
- [AI 協作紀錄](#ai-協作紀錄)
- [實際花費時間](#實際花費時間)

## 需求定義

### 業務背景

- 活動：年度產業研討會，為期 2 天。
- 議程規模：4 個廳同時進行，約 40 場次、60 位講者。
- 報名方式：使用 Google 表單，匯出 Excel 名單。
- 現場報到：8 個櫃台，過去使用紙本名單。
- 過往問題：去年講者臨時換場 5 次，透過廣播和白板公告。
- 客戶 IT 人力：1 人。
- 活動預計於 3 個月後舉行。

### 業務需求

#### 報名與報到

- 參加者報到一次即可參加兩天；第二天憑識別證入場，不需再次報到。
- 不接受他人代領識別證。
- 同公司可以更換參加者，現場需將名單更新為實際出席者姓名。
- 接受現場臨時報名；去年約有 80 位，今年也預期會有。現行做法是櫃台手寫。
- 報名表單於活動前一週關閉，主辦方屆時提供 Excel 名單。
- 關閉報名後，直到活動前兩天仍可能有人取消或更換參加者。
- 希望寄送 QR code 報到憑證；若參加者找不到憑證，現場也必須能以姓名或手機查詢。
- 櫃台以掃描 QR code 為主；找不到憑證時，可用姓名或手機末三碼查詢。
- 遇到同名同姓時，需顯示公司名稱協助辨識。
- 工作人員可能使用自己的手機，或主辦方租用的平板。

#### 議程與異動

- 場次採自由入場，不需預約或候補。
- 僅約 2–3 位大會工作人員可以發布異動；講者需先通知工作人員，不能自行發布。
- 需發布的場次異動包括換廳、時間調整、講者更換及場次取消。
- 午餐、停車等一般公告若能發布會有幫助，但優先級較低。
- 個人收藏議程有幫助，但不是必要功能。

#### 場地人數資訊

- 各廳容量不同：主廳約 800 人，小廳約 150 人。
- 去年曾發生小廳過度擁擠、走道站滿人的情況。
- 客戶希望參加者能得知各廳是否接近滿場。

#### 現場網路

- 去年會場 Wi-Fi 不穩定，人數增加時容易中斷。

#### 客戶回覆摘要

1. **報到規則**：報到一次即可參加兩天；第二天憑識別證入場，不需再次報到。不接受代領。同公司可更換參加者，現場需更新為實際出席者姓名。接受現場臨時報名，去年約 80 人，目前由櫃台手寫處理。
2. **名單與憑證**：報名表單於活動前一週關閉，主辦方會匯出 Excel 名單；名單仍可能在活動前兩天前因取消或換人而異動。希望寄送 QR code，但現場也必須支援以姓名或手機查詢。
3. **異動發布**：只有約 2–3 位大會工作人員可以發布異動；講者需通知工作人員，不能自行發布。需支援換廳、時間調整、講者更換及場次取消。午餐、停車等一般公告優先級較低。
4. **場次安排與人數**：自由入場，不需預約或候補。主廳約 800 人、小廳約 150 人；客戶希望參加者能得知各廳是否接近滿場。個人收藏議程有幫助，但不是必要功能。
5. **報到查詢與現場設備**：以掃描 QR code 報到為主；找不到時可用姓名或手機末三碼查詢。同名者需顯示公司名稱供辨識。工作人員使用自己的手機或主辦方租用的平板。去年會場 Wi-Fi 不穩，人數增加時容易中斷。

#### 假設與刻意不做的項目

已採用的假設與範圍取捨：

- QR code 憑證可於櫃台預覽、下載 PNG、列印，並可由工作人員觸發 Email 寄送。
- 現場報名必填姓名、公司名稱與手機；Email 選填。
- 更換參加者會保留原報名資料，並新增 `attendee_replacements` 稽核紀錄；原參加者標示為已更換。
- 各廳達容量 85% 時標示「接近滿場」，達 100% 標示「已滿場」；人數由現場工作人員更新。
- Wi-Fi 中斷時，議程可由 Service Worker 與 localStorage 快取顯示；報到請求會暫存，恢復連線後自動同步。
- 場次自由入場；不實作預約、候補及個人收藏。
- 此專案為作業展示與假資料流程；完整身份管理、密碼重設與 MFA 不在範圍內。

### 軟體工程需求

#### 場次異動即時送達現場

- 工作人員或講者發布異動後，參加者須能在手機上即時看到。
- 即時機制可自行選擇，例如 WebSocket、SSE 或輪詢，並在 README 說明選擇理由。
- 須處理斷線情境：重新連線後補回漏掉的異動，畫面並顯示「最後更新時間」。

#### 報到不可重複、不可卡住

- 8 個櫃台可能同時報到；同一張票若在兩個櫃台同時掃描，只能成功一次。
- 工作人員端一次報到流程須在 3 秒內完成。

#### 手機優先，現場仍能使用

- 參加者端以手機為主，操作須適合單手使用。
- 網路不穩時（例如 Chrome DevTools Slow 4G），仍須能開啟並查看議程。

#### 資料模型、API、測試與版本紀錄

- README 須附資料表設計與 API 清單。
- 至少為「場次異動」與「重複報到」撰寫自動化測試。
- 程式碼須放在 GitHub，並保留 commit 紀錄以呈現開發過程。

#### README 與交付內容

- README 最上方提供可操作網址。
- README 須包含需求定義、系統架構、即時機制選擇理由、資料表與 API 清單、AI 協作紀錄，以及實際花費時間。
- README 須說明如何在本機啟動及執行測試。
- 完成後提供 GitHub repository 連結。

#### 技術建議

- 前端建議使用 Vue。
- 後端、資料庫與部署方式可自行選擇。
- 鼓勵使用 AI，並在 README 誠實記錄協作方式。
- 可以使用假資料。
- 可以附上可操作網址。

### 評分重點

- **即時與失敗處理（25%）**：是否考慮斷線、重連、重複報到等情境，以及如何處理。
- **手機體驗與效能（20%）**：在會場排隊、訊號較差時是否仍好操作。
- **架構、資料與程式碼品質（20%）**：資料模型、API 設計、自動化測試及 commit 是否清楚。
- **需求探索（20%）**：問題是否切中要害，範圍取捨是否合理。
- **AI 協作（15%）**：是否善用 AI，並清楚記錄 AI 協助內容及自行做出的決定。

## 架構與即時機制選擇

### 系統架構

- 前端：Nuxt 4（Vue 3、TypeScript），以行動裝置優先設計。
- 後端：Nuxt Nitro Server API（同專案提供 REST API 與 SSE）。
- 資料庫：PostgreSQL（建議搭配 Prisma ORM）。
- 離線支援：PWA Service Worker、議程 localStorage 與報到佇列。
- 部署方式：單一服務部署（例如 Vercel / Render / Fly.io），資料庫使用託管 PostgreSQL。
- 主要資料流：
  1. 主辦方匯入報名名單（Excel 轉 CSV）至參加者資料表。
  2. 櫃台掃碼或查詢參加者，呼叫 check-in API 完成報到。
  3. 工作人員發布場次異動，寫入 session_updates，並透過 SSE 推送給參加者端。
  4. 參加者端斷線重連後以 `lastEventId` 或 `since` 參數補抓漏失異動，更新最後同步時間。
  5. 工作人員更新廳別人數後，SSE 以 `venue_update` 事件推送最新狀態。

### 即時機制

- 選用方式：SSE（Server-Sent Events）。
- 選擇理由：
  - 場次異動屬於「伺服器單向推播」情境，SSE 較 WebSocket 簡單且易維運。
  - 原生支援自動重連，實作成本低於長輪詢，適合 IT 人力有限情境。
  - 可配合事件流水號（event id）補回漏訊，符合題目要求。
- 重新連線及補回漏掉異動的方式：
  - 每筆異動寫入 `session_updates.id`（遞增）與 `created_at`。
  - 客戶端保存最後收到的 `lastEventId`。
  - SSE 重連時帶入 `Last-Event-ID`（或改用 `GET /api/session-updates?since=<id>`）補回漏失異動，再恢復串流。
- 「最後更新時間」的呈現方式：
  - 參加者端維護 `lastSyncedAt`，每次收到 SSE 訊息即更新。
  - UI 顯示格式範例：`最後更新：2026-12-14 19:12:11`。
- 網路不穩時查看議程的處理方式：
  - Service Worker 快取 App Shell，首次載入成功後將議程與場地資料快取於 localStorage。
  - 弱網或離線時先顯示快取議程，並標示「目前為離線資料」。
  - 網路恢復後背景同步最新議程與異動。
  - 櫃台在網路中斷時提交的報到會保留於 localStorage，恢復連線後依序同步。

## 已實作功能

### 參加者端

- 手機優先議程頁、日期分組、場次狀態及講者／廳別資訊。
- 即時場次異動：換廳、時間調整、講者更換、取消及一般公告。
- SSE 斷線重連、`since` 漏訊補抓、最後更新時間。
- 各廳容量、人數、剩餘位置、接近滿場與已滿狀態。
- PWA 安裝與 Service Worker；離線重新開啟後可查看快取議程。

### 櫃台與管理端

- 工作人員 Email／密碼登入、HttpOnly session cookie 及登出。
- Admin 可查閱完整名單（含報到狀態、QR code、Email），staff 維持查詢式作業。
- QR 相機掃描、報名編號輸入、姓名或手機查詢。
- 同名參加者顯示公司名稱，並防止同票重複報到。
- 現場臨時報名；報名後可直接報到。
- 同公司更換參加者、取消報名，並保留原報名及異動紀錄。
- 產生 QR 憑證、下載 PNG、列印、Email 寄送及現場補發。
- CSV 上傳、驗證與預覽；支援 UTF-8 BOM、Excel CRLF、引號及逗號。
- 重匯名單會區分新增、更新、未變更及衝突；優先以 `registration_code` 比對，其次使用手機。
- 工作人員發布場次異動並即時更新參加者畫面。
- 工作人員更新各廳人數，參加者端即時收到 `venue_update`。
- 網路中斷時，報到請求進入離線佇列並於恢復連線後同步。

### 測試與品質

- 8 個櫃台同時掃描同一張票，僅允許一次成功。
- 八櫃台報到 burst 驗證小於 3 秒。
- PostgreSQL/Prisma 原子更新整合測試，可在提供測試資料庫後執行。
- 包含場次補抓（含 SSE 斷線後 `last-event-id` 補漏）、權限矩陣（401/403）、換人、取消、CSV、重匯同步、密碼與人數更新測試。
- 包含離線報到佇列同步測試，以及 UI E2E 的查詢後報到與重複報到防呆流程。
- GitHub Actions 執行格式、Lint、測試及 production build。

## 資料表與 API

### 資料表設計

| 資料表                | 用途                    | 主要欄位                                                                                                                            |
| --------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| attendees             | 參加者主檔              | id, registration_code, name, company_name, mobile, email, status(registered/cancelled/replaced), ticket_qr_code, checkin_at         |
| attendee_replacements | 記錄同公司更換參加者    | id, original_attendee_id, new_attendee_id, reason, replaced_by_staff_id, replaced_at                                                |
| checkin_logs          | 每次報到請求與結果稽核  | id, attendee_id, channel(qr/name/mobile), result(success/duplicate/not_found), counter_id, operator_id, created_at                  |
| venues                | 廳別、容量與目前人數    | id, name, capacity, occupied                                                                                                        |
| sessions              | 場次主檔                | id, title, speaker_name, venue_id, start_at, end_at, status(scheduled/changed/cancelled)                                            |
| session_updates       | 場次異動事件（SSE來源） | id, session_id, update_type(room_change/time_change/speaker_change/cancelled/notice), payload_json, created_by_staff_id, created_at |
| staff_users           | 後台工作人員帳號        | id, name, role(admin/staff), email, password_hash, is_active                                                                        |

### API 清單

| 方法  | 路徑                            | 用途                                   | 權限             |
| ----- | ------------------------------- | -------------------------------------- | ---------------- |
| POST  | /api/auth/login                 | 工作人員登入，建立 HttpOnly session    | public           |
| GET   | /api/auth/me                    | 取得目前登入工作人員                   | session          |
| POST  | /api/auth/logout                | 登出並清除 session                     | session          |
| POST  | /api/import/attendees/preview   | 驗證 CSV，回傳新增／更新／衝突預覽     | admin            |
| POST  | /api/import/attendees           | 新增或同步報名名單（CSV）              | admin            |
| GET   | /api/attendees                  | Admin 名單查閱（可依狀態/報到篩選）    | admin            |
| GET   | /api/attendees/search?q=        | 依姓名或手機末三碼查詢參加者           | staff            |
| POST  | /api/checkins                   | 報到（防重複）                         | staff            |
| POST  | /api/attendees/on-site          | 現場臨時報名                           | staff            |
| POST  | /api/attendees/:id/ticket-email | 寄送該參加者的 QR 憑證 Email           | staff            |
| POST  | /api/attendees/:id/replace      | 同公司更換參加者                       | staff            |
| POST  | /api/attendees/:id/cancel       | 取消尚未報到的參加者                   | staff            |
| GET   | /api/sessions                   | 取得議程列表                           | public           |
| GET   | /api/venues/occupancy           | 取得各廳人數狀態（未滿/接近滿場/已滿） | public           |
| PATCH | /api/venues/:id/occupancy       | 更新各廳目前人數                       | staff            |
| POST  | /api/session-updates            | 發布場次異動                           | staff(限定2-3位) |
| GET   | /api/session-updates?since=     | 補抓指定 id 之後的異動                 | public           |
| GET   | /api/session-updates/stream     | SSE 即時異動串流                       | public           |

## AI 協作紀錄

### 使用方式

在需求探索階段，我請 ChatGPT 和 Gemini 分別以資深軟體工程師的角度，根據客戶提供的研討會背景，各提出最多五個需求釐清問題。AI 協助我發想可能影響系統範圍與設計的未知條件；最後寄給客戶的問題由我比較、篩選並修改。

我依照以下四個維度檢視候選問題：

1. **業務規則與報到流程**：兩天活動如何報到、是否接受臨時報名或更換參加者、是否允許代領，以及參加者如何查找與核對。
2. **資料源與整合邊界**：Google 表單匯出的 Excel 名單何時提供、何時定案，以及是否需要寄送或補發 QR code。
3. **即時通知的觸發與權限**：哪些場次異動需要發布、由誰確認與發布，以及講者能否自行發布。
4. **現場硬體與網路環境**：櫃台使用的設備與網路條件，以及這些條件是否會影響現場使用。

### 最終寄出的五個問題

1. **兩天活動的報到規則為何？**參加者第一天報到後即可通行兩天，還是每天都要重新報到？現場會接受臨時報名、更換參加者，或由他人代領識別證嗎？
2. **報名名單何時定案，報到憑證如何提供？**活動前會提供最終名單嗎？是否需要系統寄發或補發報到憑證，例如 QR code？
3. **場次異動由誰確認並發布？**異動由大會工作人員統一發布，還是講者也能直接發布？哪些異動需要發布，例如換教室、時間調整、講者更換或場次取消？
4. **參加者是否需要預約場次或建立個人行程？**場次有人數限制嗎？是否需要候補功能？
5. **報到時會如何查找並核對參加者？**工作人員會掃描 QR code，還是以姓名、報名編號等資料查詢？

### 問題篩選與修改過程

我先從 AI 建議中保留能釐清實際作業流程或系統範圍的問題，再對照作業提供的工程要求，避免把已明確規定的硬需求重新交由客戶決定。

- 曾考慮詢問參加者是否需要 Email 或 LINE 等額外通知。工程要求已明確指定場次異動須即時顯示於參加者手機，並處理重新連線後補回漏掉的異動，因此我將問題聚焦於異動發布權限與類型，不再詢問是否需要即時通知。
- 曾考慮詢問櫃台設備與網路狀況。工程要求已指定手機優先，且網路不穩時仍須能開啟並查看議程。我最後改問報到時如何查找與核對參加者，以釐清尚未明確的報到流程。
- 我將「選擇或收藏場次」的問法調整為「預約場次或建立個人行程」，避免把收藏、預約和行程管理混為一談。客戶回覆後確認場次採自由入場、不需預約或候補，個人收藏則屬非必要功能。
- 客戶希望參加者知道各廳是否接近滿場，但尚未指定「接近滿場」的判定門檻與人數來源；這些需要在實作時決定並記錄。

### 假設與刻意不做的項目

已記錄的實作決策：

- Email 寄送 QR code 可由工作人員手動觸發；本專案未實作批次寄送、排程重試與寄送監控後台。
- 現場報名必填姓名、公司名稱、手機；Email 選填。
- 名單總覽僅限 admin；staff 不提供全量瀏覽，避免非必要個資曝露。
- 換人保留原參加者並建立稽核紀錄；已更換、取消或報到者不得再次依原流程換人／取消。
- 「接近滿場」採 85% 門檻；場地人數由現場人員更新，不推導為全會場報到人數。
- 離線報到會保留在瀏覽器 localStorage，恢復連線後以既有原子報到規則同步。
- 刻意不做：個人行程收藏、預約／候補、完整身份與權限後台。

### AI 建議的錯誤與我的修正

AI 曾建議詢問是否需要 Email 或 LINE 通知，以及櫃台使用的設備與網路條件。我將這些建議與作業提供的工程要求逐項比對後，發現即時更新、手機優先及弱網查看議程已是明確要求，不適合當作待客戶決定的需求。我因此調整問題，改為確認異動發布權限、需要發布的異動類型，以及報到查找與核對方式。

### 人工判斷與 AI 使用界線

- **AI 協助範圍**：需求探索、候選問題發想、問法修訂與 README 紀錄整理。
- **由我做出的決定**：依四個維度篩選問題、對照工程硬需求、決定最終提問內容，以及根據客戶回覆整理業務規則。
- **程式碼協作**：AI 協助產生 Nuxt／Nitro 功能、Prisma 持久化、SSE、PWA、測試及重構；所有需求取捨、功能範圍與交付結果由人工確認。

## 實際花費時間

| 項目           | 花費時間   |
| -------------- | ---------- |
| 需求釐清與規劃 | [待填]     |
| 設計與實作     | [待填]     |
| 測試與修正     | [待填]     |
| 文件與部署     | [待填]     |
| **總計**       | **[待填]** |

## 本機啟動與測試

### 啟動方式

```bash
pnpm install
pnpm dev
```

預設使用記憶體資料，適合先在本機驗證 API。若要啟用 PostgreSQL：

```bash
cp .env.example .env
# 將 .env 的 PERSISTENCE_MODE 改為 prisma
# POSTGRES_PRISMA_URL 與 POSTGRES_URL_NON_POOLING 使用 Supabase 提供的值
pnpm db:migrate
pnpm db:seed
pnpm dev
```

本機記憶體模式的示範登入與 README 上方相同：

```text
工作人員：staff-001@local.invalid / staff1234
管理員：admin@conference.local / admin1234
```

以上帳密只適用假資料與作業展示，不可直接用於正式活動。

部署資料庫 migration 時使用：

```bash
pnpm db:migrate:deploy
pnpm db:seed
```

### Vercel + Supabase 環境變數

在 Vercel Project Settings → Environment Variables 設定：

| 變數                     | 來源                                      |
| ------------------------ | ----------------------------------------- |
| PERSISTENCE_MODE         | 固定設為 `prisma`                         |
| POSTGRES_PRISMA_URL      | Vercel + Supabase integration 自動提供    |
| POSTGRES_URL_NON_POOLING | Vercel + Supabase integration 自動提供    |
| AUTH_SESSION_SECRET      | 請設定為長度足夠的隨機密鑰                |
| RESEND_API_KEY           | Resend API Key（用於寄送 QR 憑證）        |
| TICKET_EMAIL_FROM        | 寄件者（例如 `Conference <noreply@...>`） |
| INITIAL_ADMIN_PASSWORD   | 舊資料首次登入升級時使用的管理員密碼      |
| INITIAL_STAFF_PASSWORD   | 舊資料首次登入升級時使用的工作人員密碼    |

此專案目前直接透過 PostgreSQL 使用 Supabase，不需要把 Supabase
`NEXT_PUBLIC_*`、service-role key 或 secret key 放到 Vercel。

### 安全與密鑰注意事項

- `.env`、`.env.local` 及 `.vercel` 已由 `.gitignore` 排除，不應加入 Git。
- Vercel CLI 產生的 OIDC token 及資料庫連線字串屬敏感憑證，不可貼到 README、issue 或截圖。
- 正式部署應設定強隨機 `AUTH_SESSION_SECRET`，並更換示範的初始管理員／工作人員密碼。
- 目前示範登入、固定種子帳號及舊密碼升級流程是作業展示取捨；正式使用前需改為安全的帳號佈建、密碼重設與 MFA 流程。
- 源碼或 Git 歷史若曾包含敏感值，應立即輪替對應憑證，而不只是刪除檔案。

### 測試方式

```bash
pnpm test
# 或僅跑重點測試
pnpm test -- checkin
pnpm test -- session-updates
pnpm test -- api-http.integration
RUN_PRISMA_INTEGRATION=true POSTGRES_PRISMA_URL="..." pnpm test -- checkin-prisma.integration
pnpm test:ui
```

`api-http.integration` 會在本機預設使用 `nuxt dev` 啟動測試伺服器；在 CI（`CI=true`）會自動改用 `nuxt build + nuxt preview`，降低環境差異造成的不穩定。

`test:ui` 使用 Playwright（Chromium mobile viewport）驗證登入、重複報到防呆與查詢同名時的公司顯示，並在每次執行時以 `nuxt build + nuxt preview` 啟動全新測試伺服器，降低資料與狀態殘留造成的不穩定。

### 程式碼品質檢查

```bash
pnpm format:check
pnpm lint
pnpm test
pnpm build
```

### Git Hook（Husky + lint-staged）

- `pre-commit` 會自動執行 `pnpm lint-staged`。
- staged 檔案會先跑 Prettier，再跑 ESLint（含自動修正）。

### CI

- 已在 [ci.yml](/Users/leo/Repos/conference-checkin/.github/workflows/ci.yml) 啟用 GitHub Actions。
- `quality` job 會執行：format check、lint、unit/domain tests（不含 HTTP integration）、build。
- `api-integration` job 會獨立執行 `pnpm test -- api-http.integration`（CI 模式下自動使用 `nuxt build + nuxt preview`）。
- `ui-e2e` job 會安裝 Playwright Chromium，並執行 `pnpm test:ui`。
- `prisma-integration` job 會啟動 CI 專用 PostgreSQL container，套用 migration 後執行 `checkin-prisma.integration`；不會連到 production DB。
