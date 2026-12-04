import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";

// 計算單筆拾獲物與遺失物的綜合相似度（0~98%）
function computePairScore(foundItem, lostItem) {
  const terms = [
    String(lostItem.title || "").toLowerCase(),
    String(lostItem.description || "").toLowerCase(),
    String(lostItem.analysis?.category || "").toLowerCase(),
    String(lostItem.analysis?.color || "").toLowerCase(),
    ...(lostItem.analysis?.keywords || []).map(x => String(x).toLowerCase())
  ].filter(t => t && t.length > 1);

  const haystack = [
    foundItem.title,
    foundItem.description,
    foundItem.location,
    foundItem.analysis?.category,
    foundItem.analysis?.color,
    foundItem.analysis?.appearance,
    ...(foundItem.analysis?.keywords || [])
  ].join(" ").toLowerCase();

  let hits = terms.filter(term => haystack.includes(term)).length;

  // 地點相近加權
  if (foundItem.location && lostItem.location && (foundItem.location.includes(lostItem.location) || lostItem.location.includes(foundItem.location))) {
    hits += 1.5;
  }
  // 物品類別相同加權
  if (foundItem.analysis?.category && lostItem.analysis?.category && foundItem.analysis.category === lostItem.analysis.category) {
    hits += 1.5;
  }
  // 主要顏色相同加權
  if (foundItem.analysis?.color && lostItem.analysis?.color && foundItem.analysis.color === lostItem.analysis.color) {
    hits += 1;
  }

  if (hits <= 0) return 0;
  const rawScore = Math.round((hits / Math.max(terms.length + 1, 1)) * 100);
  return Math.min(98, Math.max(rawScore, 40));
}

// 管理員登入並讀取完整資料＋自動找出高度相似的「拾獲物 ↔ 遺失物」配對組合
export async function POST(request) {
  try {
    const { password } = await request.json();
    if (!process.env.ADMIN_PASSWORD || password !== process.env.ADMIN_PASSWORD) {
      return Response.json({ error: "管理員密碼錯誤。" }, { status: 401 });
    }
    const db = getSupabase();
    const { data, error } = await db.from("lost_found_items")
      .select("id,kind,title,description,location,event_time,analysis,hidden_detail,status,created_at")
      .order("created_at", { ascending: false }).limit(100);
    if (error) throw error;

    const allItems = data || [];
    const foundItems = allItems.filter(x => x.kind === "found");
    const lostItems = allItems.filter(x => x.kind === "lost");

    // 找出相似度 >= 50% 的配對組合，依分數由高到低排序
    const pairedMatches = [];
    for (const fItem of foundItems) {
      for (const lItem of lostItems) {
        const score = computePairScore(fItem, lItem);
        if (score >= 50) {
          pairedMatches.push({
            pair_id: `${fItem.id}_${lItem.id}`,
            score,
            found: fItem,
            lost: lItem
          });
        }
      }
    }
    pairedMatches.sort((a, b) => b.score - a.score);

    return Response.json({ items: allItems, paired_matches: pairedMatches });
  } catch (error) {
    return Response.json({ error: error.message || "讀取管理資料失敗。" }, { status: 500 });
  }
}

export async function PATCH(request) {
  try {
    const { password, id, status } = await request.json();
    if (!process.env.ADMIN_PASSWORD || password !== process.env.ADMIN_PASSWORD) {
      return Response.json({ error: "管理員密碼錯誤。" }, { status: 401 });
    }
    if (!id || !["待媒合", "待認領確認", "已歸還"].includes(status)) {
      return Response.json({ error: "更新資料不完整。" }, { status: 400 });
    }

    const db = getSupabase();

    // 若狀態變更為「已歸還」，自動從資料庫刪除結案紀錄
    if (status === "已歸還") {
      const { error: delError } = await db.from("lost_found_items")
        .delete()
        .eq("id", id);
      if (delError) throw delError;
      return Response.json({ deleted: true, id });
    }

    const { data, error } = await db.from("lost_found_items")
      .update({ status }).eq("id", id)
      .select("id,status").single();
    if (error) throw error;
    return Response.json({ item: data });
  } catch (error) {
    return Response.json({ error: error.message || "更新失敗。" }, { status: 500 });
  }
}
