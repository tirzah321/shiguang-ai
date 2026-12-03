# 拾光 AI｜校園智慧失物招領系統

這是一個 Next.js 全端網站專案，包含 QR Code、遺失/拾獲登記、OpenAI Vision 圖片辨識、候選媒合及管理員狀態審核。

## 功能與限制
- QR Code 會在網站執行時自動指向目前網址；部署後即可掃描公開網址。
- AI 圖片辨識透過 OpenAI Responses API，使用 `gpt-4.1-mini` 分析照片。
- 資料儲存在 Supabase PostgreSQL。
- 媒合目前是依 AI 特徵欄位與文字線索進行候選排序，不是所有權判定；管理員仍須人工確認。
- 這是競賽原型。正式校園上線前，請補上使用者登入、管理員角色權限、個資告知、資料刪除流程、速率限制及圖片儲存政策。
- 隱藏特徵不會出現在公開查詢 API，但目前此原型的管理介面僅用密碼保護狀態更新；正式使用應加上完整身分驗證。

## 需要準備
1. OpenAI API Key（需自行建立並確認 API 帳務/額度）。
2. Supabase 專案 URL 與 Service Role Key。
3. Vercel 帳號（或其他支援 Next.js 的主機）。

## 本機啟動
```bash
npm install
cp .env.example .env.local
# 編輯 .env.local，填入三項環境變數
npm run dev
```
開啟 http://localhost:3000

## 建立 Supabase 資料庫
1. 建立 Supabase 專案。
2. 開啟 SQL Editor。
3. 貼上並執行 `supabase/schema.sql`。
4. 在 Project Settings / API 找到 Project URL 與 service_role key。
5. 將它們填入環境變數。Service Role Key 僅放伺服器環境變數，不可加 `NEXT_PUBLIC_`。

## 部署到 Vercel
1. 將此專案上傳到自己的 GitHub repository。
2. 登入 Vercel，選 Add New → Project，匯入該 repository。
3. 在 Project Settings → Environment Variables 設定：
   - `OPENAI_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_PASSWORD`（請換成強密碼）
4. Deploy，等待部署成功。
5. 開啟 Vercel 提供的 `https://....vercel.app` 網址。
6. 點首頁「顯示本網站 QR Code」，或使用手機直接掃描畫面上的 QR Code。

## 安全提醒
- 不要把 `.env.local`、API Key、Service Role Key 上傳 GitHub。
- 不要使用真實學生證號、電話、住址等敏感個資做競賽展示。
- 圖片辨識可能出錯；請由使用者確認辨識結果。
- 本系統不會自動確認物品所有權，也不應只依媒合分數交付物品。
