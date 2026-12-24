// lib/matching.js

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

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeText(text) {
  let s = String(text || "")
    .toLowerCase()
    .replace(/[\s,，.。、・；;：:()（）]/g, "");

  // 依長度由長到短替換，並用佔位符避免重複替換同義詞群組
  const entries = [];
  SYNONYM_GROUPS.forEach((group, idx) => {
    const sorted = [...group].sort((a, b) => b.length - a.length);
    for (const word of sorted) {
      entries.push({ word, token: `\u0000SYN${idx}\u0000` });
    }
  });
  entries.sort((a, b) => b.word.length - a.word.length);

  for (const { word, token } of entries) {
    if (!word) continue;
    s = s.replace(new RegExp(escapeRegExp(word), "g"), token);
  }
  return s.replace(/\u0000SYN(\d+)\u0000/g, "|G$1|");
}

function getBigrams(text) {
  const norm = normalizeText(text);
  const tokens = new Set();

  const groupMatches = norm.match(/\|G\d+\|/g) || [];
  groupMatches.forEach((m) => tokens.add(m));

  const clean = norm.replace(/\|G\d+\|/g, "");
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

export function computePairBreakdown(foundItem, lostItem) {
  const titleA = `${foundItem?.title || ""} ${foundItem?.analysis?.category || ""}`;
  const titleB = `${lostItem?.title || ""} ${lostItem?.analysis?.category || ""}`;
  const titleSim = textSimilarity(titleA, titleB);

  const descA = [
    foundItem?.description,
    foundItem?.analysis?.color,
    foundItem?.analysis?.appearance,
    ...(foundItem?.analysis?.keywords || [])
  ].filter(Boolean).join(" ");
  const descB = [
    lostItem?.description,
    lostItem?.analysis?.color,
    lostItem?.analysis?.appearance,
    ...(lostItem?.analysis?.keywords || [])
  ].filter(Boolean).join(" ");
  const descSim = textSimilarity(descA, descB);

  const locA = String(foundItem?.location || "").trim();
  const locB = String(lostItem?.location || "").trim();
  let locSim = 0;
  if (locA && locB) {
    if (locA === locB) locSim = 1;
    else if (locA.includes(locB) || locB.includes(locA)) locSim = 0.85;
    else locSim = textSimilarity(locA, locB);
  }

  const hidA = String(foundItem?.hidden_detail || "").trim();
  const hidB = String(lostItem?.hidden_detail || "").trim();
  const hasHidden = Boolean(hidA && hidB);
  const hidSim = hasHidden ? textSimilarity(hidA, hidB) : 0;

  let weightedScore = titleSim * 30 + descSim * 25 + locSim * 20;
  let totalWeight = 75;
  if (hasHidden) {
    weightedScore += hidSim * 25;
    totalWeight += 25;
  }

  let score = Math.round((weightedScore / totalWeight) * 100);
  if (titleSim < 0.1 && descSim < 0.1 && locSim < 0.5) {
    score = 0;
  } else {
    score = Math.min(98, Math.max(0, score));
  }

  return {
    score,
    breakdown: {
      title: Math.round(titleSim * 100),
      description: Math.round(descSim * 100),
      location: Math.round(locSim * 100),
      hidden_detail: hasHidden ? Math.round(hidSim * 100) : null
    }
  };
}

export function computePairScore(foundItem, lostItem) {
  return computePairBreakdown(foundItem, lostItem).score;
}
