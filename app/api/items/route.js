import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";

// 判斷是否為包含個資的高敏感證件類
function isSensitiveItem(item) {
  const text = `${item.title || ""} ${item.analysis?.category || ""}`;
  return /證|卡|身分|護照|駕照|健保|學生證|金融|信用/.test(text);
}

// 過濾掉機密資訊（隱藏特徵、聯絡方式、認領者驗證答案、證件類照片），不讓公開查詢看到
function sanitizePublicItem(item) {
  if (!item) return item;
  const { contact_info, claim_request, thumbnail, ...publicAnalysis } = item.analysis || {};
  const sensitive = isSensitiveItem(item);
  return {
    ...item,
    analysis: {
      ...publicAnalysis,
      // 非證件類才公開顯示縮圖；證件類自動遮罩保護隱私
      thumbnail: sensitive ? "" : (thumbnail || ""),
      is_sensitive: sensitive,
      has_claim: Boolean(claim_request?.claim_detail)
    }
  };
}

export async function GET() {
  try {
    const db = getSupabase();
    const { data, error } = await db.from("lost_found_items")
      .select("id,kind,title,description,location,event_time,analysis,status,created_at")
      .order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return Response.json({ items: (data || []).map(sanitizePublicItem) });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 503 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const required = ["kind", "title", "location"];
    for (const field of required) {
      if (!body[field]) return Response.json({ error: `請填寫${field === "kind" ? "登記類型" : field === "title" ? "物品名稱" : "地點"}。` }, { status: 400 });
    }
    if (!["lost", "found"].includes(body.kind)) {
      return Response.json({ error: "登記類型不正確。" }, { status: 400 });
    }

    const db = getSupabase();
    // 確保縮圖大小安全（限制在 180KB 以內）
    const safeThumbnail = typeof body.thumbnail === "string" && body.thumbnail.startsWith("data:image/") && body.thumbnail.length < 250000
      ? body.thumbnail
      : "";

    const enrichedAnalysis = {
      ...(body.analysis || {}),
      thumbnail: safeThumbnail,
      cabinet_slot: String(body.cabinet_slot || "").slice(0, 50),
      contact_info: String(body.contact_info || "").slice(0, 120)
    };

    const row = {
      kind: body.kind,
      title: String(body.title).slice(0, 100),
      description: String(body.description || "").slice(0, 1000),
      location: String(body.location).slice(0, 120),
      event_time: body.event_time || null,
      analysis: enrichedAnalysis,
      hidden_detail: String(body.hidden_detail || "").slice(0, 500),
      status: "待媒合"
    };

    const { data, error } = await db.from("lost_found_items").insert(row)
      .select("id,kind,title,description,location,event_time,analysis,status,created_at").single();
    if (error) throw error;

    // 雙向智慧媒合（加權比對：類別、顏色、外觀語意關鍵字、地點與時間）
    const opposite = body.kind === "lost" ? "found" : "lost";
    const { data: candidates } = await db.from("lost_found_items")
      .select("id,kind,title,description,location,event_time,analysis,status,created_at")
      .eq("kind", opposite)
      .neq("status", "已歸還")
      .limit(100);

    const terms = [
      String(body.title).toLowerCase(),
      String(body.description || "").toLowerCase(),
      String(body.analysis?.category || "").toLowerCase(),
      String(body.analysis?.color || "").toLowerCase(),
      ...(body.analysis?.keywords || []).map(x => String(x).toLowerCase())
    ].filter(t => t && t.length > 1);

    const matches = (candidates || []).map(item => {
      const haystack = [
        item.title,
        item.description,
        item.location,
        item.analysis?.category,
        item.analysis?.color,
        item.analysis?.appearance,
        ...(item.analysis?.keywords || [])
      ].join(" ").toLowerCase();

      let hits = terms.filter(term => haystack.includes(term)).length;
      if (body.location && item.location && (item.location.includes(body.location) || body.location.includes(item.location))) {
        hits += 1.5;
      }
      if (body.analysis?.category && item.analysis?.category && body.analysis.category === item.analysis.category) {
        hits += 1.5;
      }

      const rawScore = Math.round((hits / Math.max(terms.length + 1, 1)) * 100);
      return {
        ...sanitizePublicItem(item),
        score: Math.min(98, Math.max(rawScore, hits > 0 ? 35 : 0))
      };
    }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);

    return Response.json({ item: sanitizePublicItem(data), matches }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error.message || "新增資料失敗。" }, { status: 500 });
  }
}

// 失主提出認領申請並填寫「隱藏特徵驗證答案」
export async function PATCH(request) {
  try {
    const { id, claim_detail, claim_contact } = await request.json();
    if (!id || !claim_detail?.trim() || !claim_contact?.trim()) {
      return Response.json({ error: "請完整填寫「隱藏特徵說明」與「聯絡方式」以供管理員核對。" }, { status: 400 });
    }

    const db = getSupabase();
    const { data: existing, error: fetchErr } = await db.from("lost_found_items")
      .select("id,analysis,status").eq("id", id).single();
    if (fetchErr || !existing) {
      return Response.json({ error: "找不到該筆物品紀錄。" }, { status: 404 });
    }

    const updatedAnalysis = {
      ...(existing.analysis || {}),
      claim_request: {
        claim_detail: String(claim_detail).trim().slice(0, 500),
        claim_contact: String(claim_contact).trim().slice(0, 120),
        submitted_at: new Date().toISOString()
      }
    };

    const { data, error } = await db.from("lost_found_items")
      .update({ status: "待認領確認", analysis: updatedAnalysis })
      .eq("id", id)
      .select("id,kind,title,description,location,event_time,analysis,status,created_at").single();
    if (error) throw error;

    return Response.json({ item: sanitizePublicItem(data) });
  } catch (error) {
    return Response.json({ error: error.message || "認領申請送出失敗。" }, { status: 500 });
  }
}
