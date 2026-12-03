import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET() {
  try {
    const db = getSupabase();
    const { data, error } = await db.from("lost_found_items")
      .select("id,kind,title,description,location,event_time,analysis,status,created_at")
      .order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return Response.json({ items: data || [] });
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
    const row = {
      kind: body.kind,
      title: String(body.title).slice(0, 100),
      description: String(body.description || "").slice(0, 1000),
      location: String(body.location).slice(0, 120),
      event_time: body.event_time || null,
      analysis: body.analysis || {},
      hidden_detail: String(body.hidden_detail || "").slice(0, 500),
      status: "待媒合"
    };
    const { data, error } = await db.from("lost_found_items").insert(row)
      .select("id,kind,title,description,location,event_time,analysis,status,created_at").single();
    if (error) throw error;

    const opposite = body.kind === "lost" ? "found" : "lost";
    const { data: candidates } = await db.from("lost_found_items")
      .select("id,kind,title,description,location,event_time,analysis,status,created_at")
      .eq("kind", opposite).limit(100);

    const terms = [
      String(body.title).toLowerCase(),
      String(body.description || "").toLowerCase(),
      String(body.analysis?.category || "").toLowerCase(),
      String(body.analysis?.color || "").toLowerCase(),
      ...(body.analysis?.keywords || []).map(x => String(x).toLowerCase())
    ].filter(Boolean);
    const matches = (candidates || []).map(item => {
      const haystack = [item.title, item.description, item.location, item.analysis?.category, item.analysis?.color, ...(item.analysis?.keywords || [])].join(" ").toLowerCase();
      const hits = terms.filter(term => term.length > 1 && haystack.includes(term)).length;
      return { ...item, score: Math.min(98, Math.round((hits / Math.max(terms.length, 1)) * 100)) };
    }).filter(item => item.score > 0).sort((a,b) => b.score-a.score).slice(0,5);

    return Response.json({ item: data, matches }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error.message || "新增資料失敗。" }, { status: 500 });
  }
}
