import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";

// 校園失物招領常用同義詞群組
const SYNONYM_GROUPS = [
  ["保溫瓶", "保溫杯", "水壺", "水瓶", "隨行杯", "杯子"],
  ["折疊傘", "摺疊傘", "雨傘", "洋傘", "長傘", "傘"],
  ["短夾", "長夾", "皮夾", "錢包", "卡夾", "零錢包", "票卡夾"],
  ["鑰匙串", "鑰匙圈", "鑰匙", "吊飾"],
  ["藍牙耳機", "無線耳機", "耳機", "earbuds", "airpods", "耳機盒"],
  ["亮藍", "亮藍色", "天藍", "天藍色", "深藍", "深藍色", "藍", "藍色"],
  ["灰", "灰色", "灰銀", "灰銀色", "銀", "銀色"],
  ["黑", "黑色", "透明黑", "半透明黑"],
  ["帆布", "布面", "布"],
  ["手機", "iphone", "智慧型手機"],
  ["悠遊卡", "一卡通", "學生證", "證件", "卡片"]
];

// 把文字做同義詞正規化＋移除多餘空白與標點
function normalizeText(text) {
  let s = String(text || "").toLowerCase().replace(/[\s,，.。、・；;：:()（）]/g, "");
  for (const group of SYNONYM_GROUPS) {
    const canonical = group[0];
    // 由長到短替換，避免短詞先蓋掉長詞
    const sorted = [...group].sort((a, b) => b.length - a.length);
    for (const word of sorted) {
      if (s.includes(word)) {
        s = s.replaceAll(word, `|${canonical}|`);
      }
    }
  }
  return s;
}

// 取得中文二元字詞集合（Bigram）＋同義詞標記，解決「黑握把 vs 黑色握把」差一字就歸零的問題
function getBigrams(text) {
  const norm = normalizeText(text);
  const tokens = new Set();
  // 先取出正規化的同義詞標記
  const rawMatches = norm.match(/\|[^|]+\|/g) || [];
  rawMatches.forEach(m => tokens.add(m));

  // 再把剩餘純文字切成 2 字一組（長度 1 就保留單字）
  const clean = norm.replace(/\|/g, "");
  if (clean.length === 1) {
    tokens.add(clean);
  } else {
    for (let i = 0; i < clean.length - 1; i++) {
      tokens.add(clean.slice(i, i + 2));
    }
  }
  return tokens;
}

// 計算兩段文字的 Dice 相似度 (0 ~ 1)
function textSimilarity(a, b) {
  const strA = String(a || "").trim();
  const strB = String(b || "").trim();
  if (!strA || !strB) return 0;
  if (strA.toLowerCase() === strB.toLowerCase()) return 1;

  const setA = getBigrams(strA);
  const setB = getBigrams(strB);
  if (setA.size === 0 || setB.size === 0) return 0;

  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap++;
  }
  return (2 * overlap) / (setA.size + setB.size);
}

// 計算單筆拾獲物與遺失物的綜合相似度（0~98%）
function computePairScore(foundItem, lostItem) {
  let weightedScore = 0;
  let totalWeight = 0;

  // 1. 物品名稱 + AI 類別 (權重 30)
  const titleA = `${foundItem.title || ""} ${foundItem.analysis?.category || ""}`;
  const titleB = `${lostItem.title || ""} ${lostItem.analysis?.category || ""}`;
  const titleSim = textSimilarity(titleA, titleB);
  weightedScore += titleSim * 30;
  totalWeight += 30;

  // 2. 描述 + 顏色 + 外觀 + 關鍵字 (權重 25)
  const descA = [
    foundItem.description,
    foundItem.analysis?.color,
    foundItem.analysis?.appearance,
    ...(foundItem.analysis?.keywords || [])
  ].filter(Boolean).join(" ");
  const descB = [
    lostItem.description,
    lostItem.analysis?.color,
    lostItem.analysis?.appearance,
    ...(lostItem.analysis?.keywords || [])
  ].filter(Boolean).join(" ");
  const descSim = textSimilarity(descA, descB);
  weightedScore += descSim * 25;
  totalWeight += 25;

  // 3. 地點相似度 (權重 20)
  const locA = String(foundItem.location || "").trim();
  const locB = String(lostItem.location || "").trim();
  let locSim = 0;
  if (locA && locB) {
    if (locA === locB) locSim = 1;
    else if (locA.includes(locB) || locB.includes(locA)) locSim = 0.85;
    else locSim = textSimilarity(locA, locB);
  }
  weightedScore += locSim * 20;
  totalWeight += 20;

  // 4. 隱藏特徵相似度 (權重 25，僅在雙方皆有填寫時納入分母)
  const hidA = String(foundItem.hidden_detail || "").trim();
  const hidB = String(lostItem.hidden_detail || "").trim();
  if (hidA && hidB) {
    const hidSim = textSimilarity(hidA, hidB);
    weightedScore += hidSim * 25;
    totalWeight += 25;
  }

  if (totalWeight === 0) return 0;
  let score = Math.round((weightedScore / totalWeight) * 100);

  // 如果名稱/描述完全沒關聯且地點也不同，避免誤配
  if (titleSim < 0.1 && descSim < 0.1 && locSim < 0.5) {
    return 0;
  }

  return Math.min(98, Math.max(0, score));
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
