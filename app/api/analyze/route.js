export const runtime = "nodejs";

export async function POST(request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json({ error: "尚未設定 GEMINI_API_KEY，請先完成部署設定。" }, { status: 503 });
    }

    const { imageData, description = "" } = await request.json();
    if (!imageData || !imageData.startsWith("data:image/")) {
      return Response.json({ error: "請先上傳 PNG、JPG 或 WEBP 物品照片。" }, { status: 400 });
    }

    // 解析前端傳來的 Base64 圖片格式與編碼內容
    const matches = imageData.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!matches) {
      return Response.json({ error: "圖片格式無效，請重新上傳。" }, { status: 400 });
    }
    const mimeType = matches[1];
    const base64Data = matches[2];

    const prompt = `你是校園失物招領助手。請觀察圖片並參考使用者補充描述：${description || "無"}。
只回傳 JSON，不要 Markdown，欄位必須包含：
{"category":"物品類別","color":"主要顏色","appearance":"外觀描述","keywords":["特徵詞"],"confidence_note":"辨識限制或不確定處"}
不要猜測品牌、所有權或照片中看不到的細節。若無法判斷，請明確寫「不確定」。`;

    const modelName = "gemini-2.5-flash";
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: base64Data
                  }
                }
              ]
            }
          ],
          generationConfig: {
            responseMimeType: "application/json"
          }
        })
      }
    );

    const payload = await response.json();
    if (!response.ok) {
      return Response.json(
        { error: payload?.error?.message || "AI 圖片辨識服務暫時無法使用。" },
        { status: response.status }
      );
    }

    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

    let analysis;
    try {
      analysis = JSON.parse(cleaned);
    } catch {
      return Response.json(
        { error: "AI 回傳格式無法解析，請重新辨識或補充描述。", raw: text },
        { status: 502 }
      );
    }

    return Response.json({ analysis, model: modelName });
  } catch (error) {
    return Response.json({ error: error.message || "伺服器發生錯誤。" }, { status: 500 });
  }
}
