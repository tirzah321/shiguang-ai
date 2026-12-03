export const runtime = "nodejs";

export async function POST(request) {
  try {
    if (!process.env.OPENAI_API_KEY) {
      return Response.json({ error: "尚未設定 OPENAI_API_KEY，請先完成部署設定。" }, { status: 503 });
    }
    const { imageData, description = "" } = await request.json();
    if (!imageData || !imageData.startsWith("data:image/")) {
      return Response.json({ error: "請先上傳 PNG、JPG 或 WEBP 物品照片。" }, { status: 400 });
    }

    const prompt = `你是校園失物招領助手。請觀察圖片並參考使用者補充描述：${description || "無"}。
只回傳 JSON，不要 Markdown，欄位必須包含：
{"category":"物品類別","color":"主要顏色","appearance":"外觀描述","keywords":["特徵詞"],"confidence_note":"辨識限制或不確定處"}
不要猜測品牌、所有權或照片中看不到的細節。若無法判斷，請明確寫「不確定」。`;

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        input: [{
          role: "user",
          content: [
            { type: "input_text", text: prompt },
            { type: "input_image", image_url: imageData, detail: "high" }
          ]
        }]
      })
    });

    const payload = await response.json();
    if (!response.ok) {
      return Response.json({ error: payload?.error?.message || "AI 圖片辨識服務暫時無法使用。" }, { status: response.status });
    }
    const text = (payload.output || [])
      .flatMap(item => item.content || [])
      .filter(part => part.type === "output_text")
      .map(part => part.text)
      .join("\n");
    const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    let analysis;
    try { analysis = JSON.parse(cleaned); }
    catch { return Response.json({ error: "AI 回傳格式無法解析，請重新辨識或補充描述。", raw: text }, { status: 502 }); }

    return Response.json({ analysis, model: "gpt-4.1-mini" });
  } catch (error) {
    return Response.json({ error: error.message || "伺服器發生錯誤。" }, { status: 500 });
  }
}
