import { getSupabase } from "@/lib/supabase";
import { computePairScore } from "@/lib/matching";

export const runtime = "nodejs";

// 判斷是否為包含個資的高敏感證件類
function isSensitiveItem(item) {
  const text = `${item.title || ""} ${item.analysis?.category || ""}`;
  return /證|卡|身分|護照|駕照|健保|學生證|金融|信用/.test(text);
}

// 過濾掉機密資訊（隱藏特徵、聯絡方式、認領者驗證答案、證件類照片），不讓公開查詢看到
function sanitizePublicItem(item) {
  if (!item) return item;
  const {
    contact_info,
    claim_request,
    thumbnail,
    hidden_detail: _hiddenDetail,
    ...restItem
  } = item;
  const {
    contact_info: _analysisContact,
    claim_request: _analysisClaim,
    thumbnail: _analysisThumb,
    ...publicAnalysis
  } = restItem.analysis || {};
  const sensitive = isSensitiveItem(restItem);

  return {
    ...restItem,
    analysis: {
      ...publicAnalysis,
      // 非證件類才公開顯示縮圖；證件類自動遮罩保護隱私
      thumbnail: sensitive ? "" : (_analysisThumb || ""),
      is_sensitive: sensitive,
      has_claim: Boolean(_analysisClaim?.claim_detail)
    }
  };
}

export async function GET() {
  try {
    const db = getSupabase();
    const { data, error } = await db
      .from("lost_found_items")
      .select("id,kind,title,description,location,event_time,analysis,status,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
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
      if (!body[field]) {
        return Response.json(
          { error: `請填寫${field === "kind" ? "登記類型" : field === "title" ? "物品名稱" : "地點"}。` },
          { status: 400 }
        );
      }
    }
    if (!["lost", "found"].includes(body.kind)) {
      return Response.json({ error: "登記類型不正確。" }, { status: 400 });
    }

    const db = getSupabase();
    // 確保縮圖大小安全（限制在 180KB 以內）
    const safeThumbnail =
      typeof body.thumbnail === "string" &&
      body.thumbnail.startsWith("data:image/") &&
      body.thumbnail.length < 250000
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

    // 寫入時保留完整 row（含 hidden_detail）供後續算分，回傳時再 sanitizePublicItem
    const { data, error } = await db
      .from("lost_found_items")
      .insert(row)
      .select("id,kind,title,description,location,event_time,analysis,hidden_detail,status,created_at")
      .single();
    if (error) throw error;

    // 雙向智慧媒合：使用與後台相同的 computePairScore 計算綜合相似度
    const opposite = body.kind === "lost" ? "found" : "lost";
    const { data: candidates } = await db
      .from("lost_found_items")
      .select("id,kind,title,description,location,event_time,analysis,hidden_detail,status,created_at")
      .eq("kind", opposite)
      .neq("status", "已歸還")
      .limit(100);

    const matches = (candidates || [])
      .map(candidate => {
        const foundItem = data.kind === "found" ? data : candidate;
        const lostItem = data.kind === "lost" ? data : candidate;
        const score = computePairScore(foundItem, lostItem);

        return {
          ...sanitizePublicItem(candidate),
          score
        };
      })
      .filter(item => item.score >= 50)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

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
      return Response.json(
        { error: "請完整填寫「隱藏特徵說明」與「聯絡方式」以供管理員核對。" },
        { status: 400 }
      );
    }

    const db = getSupabase();
    const { data: existing, error: fetchErr } = await db
      .from("lost_found_items")
      .select("id,analysis,status")
      .eq("id", id)
      .single();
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

    const { data, error } = await db
      .from("lost_found_items")
      .update({ status: "待認領確認", analysis: updatedAnalysis })
      .eq("id", id)
      .select("id,kind,title,description,location,event_time,analysis,status,created_at")
      .single();
    if (error) throw error;

    return Response.json({ item: sanitizePublicItem(data) });
  } catch (error) {
    return Response.json({ error: error.message || "認領申請送出失敗。" }, { status: 500 });
  }
}
