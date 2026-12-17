# conference-checkin

> **可操作網址：** https://conference-checkin-rho.vercel.app
>
> **GitHub repository：** https://github.com/wuleoeluw/conference-checkin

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
- 已登入的 staff 與 admin 帳號可以發布場次異動；講者需先通知工作人員，不能自行發布。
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
3. **異動發布**：已登入的 staff 與 admin 帳號可以發布異動；講者需通知工作人員，不能自行發布。需支援換廳、時間調整、講者更換及場次取消。午餐、停車等一般公告優先級較低。
4. **場次安排與人數**：自由入場，不需預約或候補。主廳約 800 人、小廳約 150 人；客戶希望參加者能得知各廳是否接近滿場。個人收藏議程有幫助，但不是必要功能。
5. **報到查詢與現場設備**：以掃描 QR code 報到為主；找不到時可用姓名或手機末三碼查詢。同名者需顯示公司名稱供辨識。工作人員使用自己的手機或主辦方租用的平板。去年會場 Wi-Fi 不穩，人數增加時容易中斷。

#### 假設與刻意不做的項目

已採用的假設與範圍取捨：

- QR code 憑證可於櫃台預覽、下載 PNG、列印，並可由工作人員觸發 Email 寄送。
- 現場報名必填姓名、公司名稱與手機；Email 選填。
- 更換參加者會保留原報名資料，並新增 `attendee_replacements` 稽核紀錄；原參加者標示為已更換。
- 各廳達容量 85% 時標示「接近滿場」，達 100% 標示「已滿場」；人數由現場工作人員更新。
- Wi-Fi 中斷時，議程可由 Service Worker 與 localStorage 快取顯示；報到請求只會標示為「待同步／未確認」，恢復連線後自動送出核對，但伺服器確認前不算完成報到。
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
- 後端：Nuxt Nitro Server API，提供短請求 REST API。
- 資料庫：PostgreSQL（建議搭配 Prisma ORM）。
- 離線支援：PWA Service Worker、議程 localStorage 與報到佇列。
- 部署方式：單一服務部署（例如 Vercel / Render / Fly.io），資料庫使用託管 PostgreSQL。
- 主要資料流：
  1. 主辦方匯入報名名單（Excel 轉 CSV）至參加者資料表。
  2. 櫃台掃碼或查詢參加者，呼叫 check-in API 完成報到。
  3. 工作人員發布場次異動，更新場次資料並寫入 `session_updates`。
  4. 參加者端每 3 秒以 `since` 游標查詢新異動，並同步最新廳別人數。
  5. 離線或背景分頁回到前景時立即補抓資料，更新最後同步時間。

### 即時機制

- 選用方式：短請求輪詢，不使用長時間 SSE 連線。
- 選擇理由：
  - Vercel Function 有執行時間上限，長時間 SSE 連線會逾時中斷。
  - 輪詢使用短請求，適合目前以 Vercel Functions 提供 API 的部署方式。
  - 場次異動以 `session_updates.id` 游標補抓；廳別人數每次同步取得完整最新快照，避免離線期間漏掉狀態。
- 同步與斷線處理：
  - 參加者端每 3 秒查詢 `GET /api/session-updates?since=<id>` 與 `GET /api/venues/occupancy`。
  - 請求失敗時保留目前畫面並顯示重試狀態；網路恢復或分頁回到前景時立即同步。
  - API 不由 Service Worker 快取；離線議程由 localStorage 快取提供。
  - 報到佇列只存在目前裝置的 localStorage；斷線期間的掃描不代表報到成功，也不允許據此交付正式識別證。恢復連線後會逐筆送出並保留成功、重複、無效票券或待重試結果，待工作人員確認後才可清除結果。
- 「最後更新時間」顯示最近一次成功同步時間。
- 網路不穩時查看議程的處理方式：
  - Service Worker 快取 App Shell，首次載入成功後將議程與場地資料快取於 localStorage。
  - 弱網或離線時先顯示快取議程，並標示「目前為離線資料」。
  - 網路恢復後背景同步最新議程與異動。
  - 櫃台在網路中斷時提交的報到會保留於 localStorage，恢復連線後依序核對；完成同步不等於每筆都成功。

### 離線報到操作規則與演練

- 離線掃描只建立此裝置的待確認項目；畫面會明確顯示「待同步／未確認」。工作人員須告知參加者稍候核對，**伺服器回覆成功前不可視為完成報到，也不可交付正式識別證**。
- 網路恢復後系統會自動逐筆核對，也可按「同步待處理項目」。每筆結果保留於清單：伺服器確認成功、已由先前操作報到（可能是其他櫃台）、無效票券，或同步失敗待重試。重複與無效結果須由工作人員核對名單及櫃台／人員稽核紀錄，再按「確認結果並移除」；同步失敗可逐筆重試。
- 此佇列僅存於單一瀏覽器／裝置，不會在離線時與其他櫃台共享；清除瀏覽器資料也會清除未同步項目。多台裝置同時離線時，不能據此保證同票只核發一次。若現場不能讓參加者等待，應暫停離線核發並導流至可連線櫃台，或另建可離線共享、恢復後可稽核的現場服務。預分配票券範圍只有在票券嚴格指定給單一櫃台且其他櫃台會導流時才有防重效果。
- 建議活動前及演練時逐項驗證：
  1. 多台裝置離線時掃描同一張票，確認兩端均顯示未確認且不交付識別證。
  2. 同一裝置離線重複掃描，確認清單避免產生重複待處理項目。
  3. 先由一個櫃台成功報到，再讓另一台離線掃描該票並重連；確認第二筆明確顯示「已由先前操作報到」，並核對資料庫的櫃台／操作人員稽核紀錄。
  4. 測試無效票券、重連時伺服器錯誤及逐筆重試；確認原因和嘗試次數留在清單。
  5. 離線建立待處理項目後關閉並重新開啟瀏覽器，確認同一瀏覽器仍看得到佇列；另提醒工作人員不要清除網站資料。

## 已實作功能

### 參加者端

- 手機優先議程頁、日期分組、場次狀態及講者／廳別資訊。
- 即時場次異動：換廳、時間調整、講者更換、取消及一般公告。
- 定期輪詢、`since` 漏訊補抓、最後更新時間與離線快取。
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
- 工作人員更新各廳人數，參加者端透過輪詢取得最新人數。
- 網路中斷時，報到請求進入裝置本地待確認佇列；恢復連線後逐筆核對，保留結果、錯誤原因、嘗試次數與伺服器稽核紀錄 ID，並提供逐筆重試／確認移除。

### 測試與品質

- **並發正確性**：8 個櫃台透過 API 同時報到同一張票，僅允許一筆成功，其餘明確回傳重複結果；Prisma 整合測試驗證原子更新、逐筆稽核結果及最終資料庫狀態。
- **效能門檻**：八櫃台同時送出報到請求的 burst 測試須在 3 秒內完成。
- PostgreSQL/Prisma 原子更新整合測試，可在提供測試資料庫後執行。
- 包含場次異動 `since` 游標補抓、權限矩陣（401/403）、換人、取消、CSV、重匯同步、密碼與人數更新測試。
- 包含跨櫃台 API 併發報到測試、Prisma 資料庫稽核整合測試，以及 UI E2E 的離線待確認、重連成功、重複報到衝突呈現與查詢後報到流程。
- GitHub Actions 執行格式、Lint、測試及 production build。

## 資料表與 API

### 資料表設計

| 資料表                | 用途                       | 主要欄位                                                                                                                            |
| --------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| attendees             | 參加者主檔                 | id, registration_code, name, company_name, mobile, email, status(registered/cancelled/replaced), ticket_qr_code, checkin_at         |
| attendee_replacements | 記錄同公司更換參加者       | id, original_attendee_id, new_attendee_id, reason, replaced_by_staff_id, replaced_at                                                |
| checkin_logs          | 每次報到請求與結果稽核     | id, attendee_id, channel(qr/name/mobile), result(success/duplicate/not_found), counter_id, operator_id, created_at                  |
| venues                | 廳別、容量與目前人數       | id, name, capacity, occupied                                                                                                        |
| sessions              | 場次主檔                   | id, title, speaker_name, venue_id, start_at, end_at, status(scheduled/changed/cancelled)                                            |
| session_updates       | 場次異動紀錄與輪詢補抓來源 | id, session_id, update_type(room_change/time_change/speaker_change/cancelled/notice), payload_json, created_by_staff_id, created_at |
| staff_users           | 後台工作人員帳號           | id, name, role(admin/staff), email, password_hash, is_active                                                                        |

### API 清單

| 方法  | 路徑                            | 用途                                   | 權限                  |
| ----- | ------------------------------- | -------------------------------------- | --------------------- |
| POST  | /api/auth/login                 | 工作人員登入，建立 HttpOnly session    | public                |
| GET   | /api/auth/me                    | 取得目前登入工作人員                   | session               |
| POST  | /api/auth/logout                | 登出並清除 session                     | session               |
| POST  | /api/import/attendees/preview   | 驗證 CSV，回傳新增／更新／衝突預覽     | admin                 |
| POST  | /api/import/attendees           | 新增或同步報名名單（CSV）              | admin                 |
| GET   | /api/attendees                  | Admin 名單查閱（可依狀態/報到篩選）    | admin                 |
| GET   | /api/attendees/search?q=        | 依姓名或手機末三碼查詢參加者           | staff                 |
| POST  | /api/checkins                   | 報到（防重複）                         | staff                 |
| POST  | /api/attendees/on-site          | 現場臨時報名                           | staff                 |
| POST  | /api/attendees/:id/ticket-email | 寄送該參加者的 QR 憑證 Email           | staff                 |
| POST  | /api/attendees/:id/replace      | 同公司更換參加者                       | staff                 |
| POST  | /api/attendees/:id/cancel       | 取消尚未報到的參加者                   | staff                 |
| GET   | /api/sessions                   | 取得議程列表                           | public                |
| GET   | /api/venues/occupancy           | 取得各廳人數狀態（未滿/接近滿場/已滿） | public                |
| PATCH | /api/venues/:id/occupancy       | 更新各廳目前人數                       | staff                 |
| POST  | /api/session-updates            | 發布場次異動                           | 已登入 staff 或 admin |
| GET   | /api/session-updates?since=     | 補抓指定 id 之後的異動                 | public                |

## 本機啟動與測試

### 1. 本機啟動

```bash
pnpm install
pnpm dev
```

預設使用記憶體示範資料，可直接在本機啟動與操作，無需設定 Vercel 環境變數或資料庫。

本機記憶體模式的示範登入：

```text
工作人員：
- staff-001@local.invalid / staff1234
- staff-002@local.invalid / staff1234
- staff-003@local.invalid / staff1234

管理員：
admin@conference.local / admin1234
```

以上帳密只適用假資料與作業展示，不可直接用於正式活動。登入介面預設填入工作人員電子郵件以方便展示，正式上線前需移除。

### 2. 自動化測試

本機可執行以下檢查：

```bash
pnpm format:check
pnpm lint
pnpm test
pnpm test -- domain
pnpm test -- api-http.integration
pnpm test:ui
pnpm build
```

`pnpm test -- domain` 執行 `domain.test.ts` 中的 domain 測試。`api-http.integration` 會在本機預設使用 `nuxt dev` 啟動測試伺服器；在 CI（`CI=true`）則使用 `nuxt build + nuxt preview`。`test:ui` 使用 Playwright Chromium mobile viewport 驗證登入、重複報到防呆與查詢同名時的公司顯示，並以 `nuxt build + nuxt preview` 啟動全新測試伺服器。

需要 PostgreSQL 的 Prisma 整合測試是選用的本機設定；未設定時可略過。請使用獨立的測試資料庫，不要連正式資料庫。在未提交的本機 `.env` 設定以下變數後，先套用 migration，再執行測試：

```text
PERSISTENCE_MODE=prisma
POSTGRES_PRISMA_URL=postgresql://...
POSTGRES_URL_NON_POOLING=postgresql://...
```

```bash
pnpm db:migrate:deploy
RUN_PRISMA_INTEGRATION=true pnpm test -- checkin-prisma.integration
```

CI（[ci.yml](.github/workflows/ci.yml)）會執行格式檢查、lint、unit/domain 測試、build、API HTTP 整合測試及 UI E2E；Prisma 整合測試則使用 CI 專用 PostgreSQL service 套用 migration 後執行，不需要 Vercel 環境變數，也不會連到正式資料庫。

### 3. 部署後手動驗收

請在 Vercel 的 Preview 部署手動驗收，建議連接獨立的測試資料庫，避免手動操作影響正式資料。部署資料庫 migration 時使用：

```bash
pnpm db:migrate:deploy
pnpm db:seed
```

若 Preview 使用 Vercel + Supabase，請在 Vercel Project Settings → Environment Variables 設定：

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

安全與密鑰注意事項：

- `.env`、`.env.local` 及 `.vercel` 已由 `.gitignore` 排除，不應加入 Git。
- Vercel CLI 產生的 OIDC token 及資料庫連線字串屬敏感憑證，不可貼到 README、issue 或截圖。
- 正式部署應設定強隨機 `AUTH_SESSION_SECRET`，並更換示範的初始管理員／工作人員密碼。
- 目前示範登入、固定種子帳號及舊密碼升級流程是作業展示取捨；正式使用前需改為安全的帳號佈建、密碼重設與 MFA 流程。
- 源碼或 Git 歷史若曾包含敏感值，應立即輪替對應憑證，而不只是刪除檔案。

部署後手動驗收可使用以下帳號登入：

```text
工作人員：
- staff-001@local.invalid / staff1234
- staff-002@local.invalid / staff1234
- staff-003@local.invalid / staff1234

管理員：
admin@conference.local / admin1234
```

使用管理員帳號登入後，可上傳 CSV，或查詢全部參加者清單及狀態。需要 CSV 範例時，可使用[這份檔案](https://drive.google.com/file/d/1aZab7X9XAxzQmGoIlcziS4Ws8-DLmGA-/view)。

目前開發者尚未擁有寄件網域，因此 `Resend` 只能成功寄送 QR code 憑證至開發者個人信箱；寄送至非開發者電子郵件時會發生錯誤。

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
- 離線報到會保留在單一瀏覽器 localStorage，恢復連線後以既有原子報到規則逐筆核對；伺服器確認成功前不算完成，重複／無效／失敗結果須由工作人員處理。離線裝置彼此不共享佇列。
- 刻意不做：個人行程收藏、預約／候補、完整身份與權限後台。

### AI 建議的錯誤與我的修正

AI 曾建議詢問是否需要 Email 或 LINE 通知，以及櫃台使用的設備與網路條件。我將這些建議與作業提供的工程要求逐項比對後，發現即時更新、手機優先及弱網查看議程已是明確要求，不適合當作待客戶決定的需求。我因此調整問題，改為確認異動發布權限、需要發布的異動類型，以及報到查找與核對方式。

### 人工判斷與 AI 使用界線

- **AI 協助範圍**：需求探索、候選問題發想、問法修訂與 README 紀錄整理。
- **由我做出的決定**：依四個維度篩選問題、對照工程硬需求、決定最終提問內容，以及根據客戶回覆整理業務規則。
- **程式碼協作**：AI 協助產生 Nuxt／Nitro 功能、Prisma 持久化、即時更新、PWA、測試及重構；所有需求取捨、功能範圍與交付結果由人工確認。即時更新曾採用 SSE；部署至 Vercel 後觀察到連線經過一段時間會中斷，因此改用短請求輪詢，並以 `session_updates.id` 游標補抓異動。

## 實際花費時間

| 項目           | 花費時間   |
| -------------- | ---------- |
| 需求釐清與規劃 | 1.5 hrs    |
| 設計與實作     | 3 hrs      |
| 測試與修正     | [待填]     |
| 文件與部署     | 1 hr       |
| **總計**       | **[待填]** |
