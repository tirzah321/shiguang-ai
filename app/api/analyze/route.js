export const runtime = "nodejs";

export async function POST(request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json({ error: "尚未設定 GEMINI_API_KEY 環境變數。" }, { status: 500 });
    }

    const { imageData, description } = await request.json();
    if (!imageData || !imageData.startsWith("data:image/")) {
      return Response.json({ error: "請提供有效的圖片檔案。" }, { status: 400 });
    }

    const matches = imageData.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!matches) {
      return Response.json({ error: "圖片編碼格式錯誤。" }, { status: 400 });
    }
    const mimeType = matches[1];
    const base64Data = matches[2];

    const prompt = `你是一個校園失物招領系統的 AI 物品辨識助手。請分析這張物品照片${description ? `（使用者補充描述：${description}）` : ""}，並嚴格只回傳純 JSON 格式（不要包含 markdown 標記或任何額外文字），包含以下五個欄位：
{
  "category": "物品類別（例如：皮夾、水壺、耳機、雨傘、證件、3C配件等）",
  "color": "主要顏色（例如：深藍色、黑色、米白色等）",
  "appearance": "簡潔客觀的外觀與材質描述（約 15-30 字）",
  "keywords": ["特徵關鍵字1", "特徵關鍵字2", "特徵關鍵字3"],
  "confidence_note": "辨識備註（提醒人工確認的簡短說明）"
}`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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

    const geminiData = await geminiRes.json();
    if (!geminiRes.ok) {
      throw new Error(geminiData.error?.message || "Gemini API 呼叫失敗");
    }

    const rawText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const analysis = JSON.parse(rawText);

    return Response.json({ analysis });
  } catch (error) {
    return Response.json({ error: error.message || "AI 圖片辨識失敗。" }, { status: 500 });
  }
}
