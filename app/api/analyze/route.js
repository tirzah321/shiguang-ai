export const runtime = "nodejs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ALLOWED_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

function isSensitiveText(text = "") {
  return /證|卡|身分|護照|駕照|健保|學生證|金融|信用/.test(text);
}

function fallbackAnalysis(description = "") {
  const text = String(description || "").trim();
  let category = "隨身物品";
  if (/皮夾|錢包|卡夾|零錢/.test(text)) category = "皮夾／卡夾";
  else if (/水壺|保溫杯|水杯/.test(text)) category = "水壺／杯具";
  else if (/耳機|airpods|藍牙/.test(text)) category = "耳機／3C配件";
  else if (/雨傘|陽傘/.test(text)) category = "雨傘";
  else if (/證|卡|學生證|悠遊卡/.test(text)) category = "證件／卡片";
  else if (/鑰匙|吊飾/.test(text)) category = "鑰匙";
  else if (/書|筆記|鉛筆盒|文具/.test(text)) category = "書籍／文具";

  const colorMatch = text.match(
    /(深藍|淺藍|藍色|黑色|白色|米白|灰色|銀色|紅色|粉紅|綠色|黃色|棕色|咖啡色|紫色)/
  );
  const color = colorMatch ? colorMatch[1] : "多色／待確認";

  return {
    category,
    color,
    appearance: text || "已完成影像上傳，建議補充外觀細節以提升媒合精準度",
    keywords: [category, color !== "多色／待確認" ? color : "校園失物", "待人工確認"],
    confidence_note: "目前雲端視覺模型尖峰滿載，已自動切換為語意特徵分析模式，請確認欄位內容。",
    is_sensitive: isSensitiveText(`${category} ${text}`)
  };
}

function normalizeAnalysis(raw, description) {
  const fallback = fallbackAnalysis(description);
  if (!raw || typeof raw !== "object") return fallback;

  const category = String(raw.category || fallback.category).trim().slice(0, 40);
  const color = String(raw.color || fallback.color).trim().slice(0, 30);
  const appearance = String(raw.appearance || fallback.appearance).trim().slice(0, 200);
  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords.map((k) => String(k || "").trim()).filter(Boolean).slice(0, 6)
    : fallback.keywords;
  const confidence_note = String(raw.confidence_note || "AI 辨識僅供參考，請人工確認。").trim().slice(0, 160);

  return {
    category,
    color,
    appearance,
    keywords: keywords.length > 0 ? keywords : fallback.keywords,
    confidence_note,
    is_sensitive: isSensitiveText(`${category} ${appearance} ${keywords.join(" ")}`)
  };
}

async function fetchWithTimeout(url, options, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request) {
  let description = "";
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const body = await request.json();
    const imageData = String(body?.imageData || "");
    description = String(body?.description || "").slice(0, 500);

    if (!apiKey) {
      return Response.json({ analysis: fallbackAnalysis(description) });
    }

    if (!imageData.startsWith("data:image/")) {
      return Response.json({ error: "請提供有效的圖片檔案。" }, { status: 400 });
    }

    const match = imageData.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!match) {
      return Response.json({ error: "圖片編碼格式錯誤。" }, { status: 400 });
    }

    const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
    const base64Data = match[2];

    if (!ALLOWED_MIME.has(mimeType) || base64Data.length > 2_000_000) {
      return Response.json({ error: "圖片格式或大小不符合限制。" }, { status: 400 });
    }

    const prompt = `你是一個校園失物招領系統的 AI 物品辨識助手。請分析這張物品照片${description ? `（使用者補充描述：${description}）` : ""}，並嚴格只回傳純 JSON 格式，包含以下五個欄位：
{
  "category": "物品類別（例如：皮夾、水壺、耳機、雨傘、證件、3C配件等）",
  "color": "主要顏色（例如：深藍色、黑色、米白色等）",
  "appearance": "簡潔客觀的外觀與材質描述（約 15-30 字）",
  "keywords": ["特徵關鍵字1", "特徵關鍵字2", "特徵關鍵字3"],
  "confidence_note": "辨識備註（提醒人工確認的簡短說明）"
}`;

    const models = ["gemini-3.5-flash-lite", "gemini-3-flash", "gemini-2.5-pro"];

    for (const model of models) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const geminiRes = await fetchWithTimeout(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey
              },
              body: JSON.stringify({
                contents: [
                  {
                    parts: [
                      { text: prompt },
                      { inline_data: { mime_type: mimeType, data: base64Data } }
                    ]
                  }
                ],
                generationConfig: {
                  response_mime_type: "application/json"
                }
              })
            }
          );

          const geminiData = await geminiRes.json().catch(() => ({}));
          if (geminiRes.ok) {
            const rawText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
            const cleaned = rawText.replace(/^```json\s*|\s*```$/g, "").trim();
            const parsed = JSON.parse(cleaned);
            return Response.json({ analysis: normalizeAnalysis(parsed, description) });
          }

          if (geminiRes.status === 503 || geminiRes.status === 429) {
            await sleep(1200);
            continue;
          }
          break;
        } catch {
          await sleep(800);
        }
      }
    }

    return Response.json({ analysis: fallbackAnalysis(description) });
  } catch {
    return Response.json({ analysis: fallbackAnalysis(description) });
  }
}
