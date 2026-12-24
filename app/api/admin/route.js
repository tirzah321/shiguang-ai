import crypto from "crypto";
import { getSupabase } from "@/lib/supabase";
import { computePairBreakdown } from "@/lib/matching";

export const runtime = "nodejs";

function verifyAdminPassword(inputPassword) {
  const expected = process.env.ADMIN_PASSWORD || "";
  const actual = String(inputPassword || "");
  if (!expected || !actual) return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request) {
  try {
    const { password } = await request.json();
    if (!verifyAdminPassword(password)) {
      return Response.json({ error: "管理員密碼錯誤。" }, { status: 401 });
    }

    const db = getSupabase();
    const { data, error } = await db
      .from("lost_found_items")
      .select("id,kind,title,description,location,event_time,analysis,hidden_detail,status,created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;

    const allItems = data || [];
    const activeItems = allItems.filter((x) => x.status !== "已歸還");
    const foundItems = activeItems.filter((x) => x.kind === "found");
    const lostItems = activeItems.filter((x) => x.kind === "lost");

    const pairedMatches = [];
    for (const fItem of foundItems) {
      for (const lItem of lostItems) {
        const { score, breakdown } = computePairBreakdown(fItem, lItem);
        if (score >= 50) {
          pairedMatches.push({
            pair_id: `${fItem.id}_${lItem.id}`,
            score,
            breakdown,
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
    if (!verifyAdminPassword(password)) {
      return Response.json({ error: "管理員密碼錯誤。" }, { status: 401 });
    }
    if (!id || !["待媒合", "待認領確認", "已歸還"].includes(status)) {
      return Response.json({ error: "更新資料不完整。" }, { status: 400 });
    }

    const db = getSupabase();

    if (status === "已歸還") {
      const { error: delError } = await db
        .from("lost_found_items")
        .delete()
        .eq("id", id);
      if (delError) throw delError;
      return Response.json({ deleted: true, id });
    }

    const { data, error } = await db
      .from("lost_found_items")
      .update({ status })
      .eq("id", id)
      .select("id,status")
      .single();
    if (error) throw error;
    return Response.json({ item: data });
  } catch (error) {
    return Response.json({ error: error.message || "更新失敗。" }, { status: 500 });
  }
}
