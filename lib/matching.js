// lib/matching.js

// 校園失物招領常用同義詞群組
export const SYNONYM_GROUPS = [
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

function normalizeText(text) {
  let s = String(text || "").toLowerCase().replace(/[\s,，.。、・；;：:()（）]/g, "");
  for (const group of SYNONYM_GROUPS) {
    const canonical = group[0];
    const sorted = [...group].sort((a, b) => b.length - a.length);
    for (const word of sorted) {
      if (s.includes(word)) {
        s = s.replaceAll(word, `|${canonical}|`);
      }
    }
  }
  return s;
}

function getBigrams(text) {
  const norm = normalizeText(text);
  const tokens = new Set();
  const rawMatches = norm.match(/\|[^|]+\|/g) || [];
  rawMatches.forEach(m => tokens.add(m));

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
export function computePairScore(foundItem, lostItem) {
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
  const score = Math.round((weightedScore / totalWeight) * 100);

  if (titleSim < 0.1 && descSim < 0.1 && locSim < 0.5) {
    return 0;
  }

  return Math.min(98, Math.max(0, score));
}
