import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";

// 管理員登入並讀取包含「隱藏特徵」與「認領者驗證答案」的完整紀錄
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
    return Response.json({ items: data || [] });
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
    const { data, error } = await db.from("lost_found_items")
      .update({ status }).eq("id", id)
      .select("id,status").single();
    if (error) throw error;
    return Response.json({ item: data });
  } catch (error) {
    return Response.json({ error: error.message || "更新失敗。" }, { status: 500 });
  }
}
