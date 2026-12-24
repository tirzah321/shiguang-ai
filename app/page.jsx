"use client";

import { useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";

const emptyForm = {
  kind: "lost",
  category: "",
  title: "",
  description: "",
  location: "",
  event_time: "",
  hidden_detail: "",
  cabinet_slot: "",
  contact_info: ""
};

const CATEGORIES = [
  "證件／卡片",
  "3C／耳機",
  "錢包／卡夾",
  "雨傘",
  "水壺／保溫瓶",
  "鑰匙／吊飾",
  "包包／衣物",
  "其他"
];

function maskPhone(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  if (/^09\d{8}$/.test(s)) return `${s.slice(0, 4)}***${s.slice(-3)}`;
  if (s.length <= 4) return "***";
  return `${s.slice(0, 2)}***${s.slice(-2)}`;
}

// 前端自動壓縮圖片（支援手機直接拍高畫質原圖，同時產生 AI 辨識圖與清單小縮圖）
function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("圖片讀取失敗"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("圖片格式不支援"));
      img.onload = () => {
        const maxAi = 960;
        const scaleAi = Math.min(1, maxAi / Math.max(img.width, img.height));
        const canvasAi = document.createElement("canvas");
        canvasAi.width = Math.round(img.width * scaleAi);
        canvasAi.height = Math.round(img.height * scaleAi);
        canvasAi.getContext("2d").drawImage(img, 0, 0, canvasAi.width, canvasAi.height);
        const aiDataUrl = canvasAi.toDataURL("image/jpeg", 0.82);

        const maxThumb = 360;
        const scaleThumb = Math.min(1, maxThumb / Math.max(img.width, img.height));
        const canvasThumb = document.createElement("canvas");
        canvasThumb.width = Math.round(img.width * scaleThumb);
        canvasThumb.height = Math.round(img.height * scaleThumb);
        canvasThumb.getContext("2d").drawImage(img, 0, 0, canvasThumb.width, canvasThumb.height);
        const thumbDataUrl = canvasThumb.toDataURL("image/jpeg", 0.68);

        resolve({ aiDataUrl, thumbDataUrl });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function Home() {
  const [tab, setTab] = useState("home");
  const [form, setForm] = useState(emptyForm);
  const [imageData, setImageData] = useState("");
  const [thumbData, setThumbData] = useState("");
  const [analysis, setAnalysis] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [items, setItems] = useState([]);
  const [adminItems, setAdminItems] = useState([]);
  const [pairedMatches, setPairedMatches] = useState([]);
  const [dismissedPairs, setDismissedPairs] = useState([]);
  const [revealContacts, setRevealContacts] = useState(false);
  const [matches, setMatches] = useState([]);
  const [adminPassword, setAdminPassword] = useState("");
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const [filterKind, setFilterKind] = useState("all");
  const [filterCategory, setFilterCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [claimingItem, setClaimingItem] = useState(null);
  const [claimDetail, setClaimDetail] = useState("");
  const [claimContact, setClaimContact] = useState("");

  const refresh = async () => {
    const res = await fetch("/api/items");
    const data = await res.json();
    if (res.ok) setItems(data.items || []);
  };

  const fetchAdminItems = async (pwd) => {
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pwd })
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || "管理員密碼錯誤。");
      return false;
    }
    setAdminItems(data.items || []);
    setPairedMatches(data.paired_matches || []);
    return true;
  };

  useEffect(() => {
    refresh();
    try {
      const savedDismissed = JSON.parse(
        sessionStorage.getItem("shiguang_dismissed_pairs") || "[]"
      );
      if (Array.isArray(savedDismissed)) setDismissedPairs(savedDismissed);
    } catch {
      // ignore storage parse errors
    }

    const savedPwd = sessionStorage.getItem("shiguang_admin_pwd");
    if (savedPwd) {
      setAdminPassword(savedPwd);
      fetchAdminItems(savedPwd).then((ok) => {
        if (ok) setAdminUnlocked(true);
        else sessionStorage.removeItem("shiguang_admin_pwd");
      });
    }
  }, []);

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleImage = async (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNotice("請上傳圖片檔案（JPG、PNG、WEBP 或手機拍攝照片）。");
      return;
    }
    try {
      setNotice("正在最佳化圖片大小…");
      const { aiDataUrl, thumbDataUrl } = await compressImageFile(file);
      setImageData(aiDataUrl);
      setThumbData(thumbDataUrl);
      setAnalysis(null);
      setNotice("");
    } catch (err) {
      setNotice(err.message || "圖片處理失敗，請換一張照片試試。");
    }
  };

  const analyze = async () => {
    if (!imageData) {
      setNotice("請先上傳物品照片。");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageData, description: form.description })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "辨識失敗");
      setAnalysis(data.analysis);

      setForm((prev) => ({
        ...prev,
        category: prev.category || data.analysis.category || "",
        title:
          prev.title ||
          `${data.analysis.color || ""}${data.analysis.category || ""}`.trim(),
        description: prev.description || data.analysis.appearance || ""
      }));
      setNotice("AI 圖片辨識完成，已自動帶入類別、名稱與外觀描述，請確認後送出。");
    } catch (e) {
      setNotice(`${e.message}（可改以手動填寫名稱與描述後送出）`);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice("");
    setMatches([]);
    try {
      const mergedAnalysis = {
        ...(analysis || {}),
        category: form.category || analysis?.category || ""
      };
      const res = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, analysis: mergedAnalysis, thumbnail: thumbData })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "登記失敗");
      setMatches(data.matches || []);
      setNotice(
        (data.matches || []).length > 0
          ? "登記成功！系統已比對出可能相符的紀錄並建立通知提醒，請查看下方候選清單。"
          : "登記成功！資料已存入資料庫，系統將持續為您進行雙向智慧媒合。"
      );
      setForm(emptyForm);
      setImageData("");
      setThumbData("");
      setAnalysis(null);
      await refresh();
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  };

  const submitClaim = async (e) => {
    e.preventDefault();
    if (!claimingItem || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: claimingItem.id,
          claim_detail: claimDetail,
          claim_contact: claimContact
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "認領申請送出失敗");
      setNotice(
        `已送出「${claimingItem.title}」的認領申請！狀態已更新為待認領確認，請至服務站由管理員核對隱藏特徵。`
      );
      setClaimingItem(null);
      setClaimDetail("");
      setClaimContact("");
      await refresh();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAdminUnlock = async () => {
    const trimmed = adminPassword.trim();
    if (!trimmed) {
      setNotice("請先輸入管理員密碼。");
      return;
    }
    setBusy(true);
    const ok = await fetchAdminItems(trimmed);
    setBusy(false);
    if (ok) {
      setAdminPassword(trimmed);
      sessionStorage.setItem("shiguang_admin_pwd", trimmed);
      setAdminUnlocked(true);
      setNotice("管理員驗證成功，已載入完整隱藏特徵與高相似度配對建議。");
    }
  };

  const handleAdminLogout = () => {
    sessionStorage.removeItem("shiguang_admin_pwd");
    setAdminPassword("");
    setAdminItems([]);
    setPairedMatches([]);
    setRevealContacts(false);
    setAdminUnlocked(false);
    setNotice("已鎖定管理介面。");
  };

  const updateStatus = async (id, status) => {
    setNotice(status === "已歸還" ? "正在結案並自動刪除已歸還資料…" : "更新狀態中…");
    const res = await fetch("/api/admin", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, password: adminPassword.trim() })
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || "更新失敗，請確認管理員密碼是否正確。");
      return;
    }
    setNotice(
      data.deleted ? "物品已完成歸還，系統已自動刪除該筆結案紀錄！" : "審核狀態已成功更新！"
    );
    await fetchAdminItems(adminPassword.trim());
    await refresh();
  };

  const dismissPair = (pairId) => {
    const next = Array.from(new Set([...dismissedPairs, pairId]));
    setDismissedPairs(next);
    sessionStorage.setItem("shiguang_dismissed_pairs", JSON.stringify(next));
    setNotice("已將該組標記為「非同一件」，已從建議配對移出。");
  };

  const resolvePair = async (foundId, lostId) => {
    if (busy) return;
    setBusy(true);
    setNotice("正在為雙方辦理歸還結案並自動清理紀錄…");
    try {
      const [r1, r2] = await Promise.all([
        fetch("/api/admin", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: foundId,
            status: "已歸還",
            password: adminPassword.trim()
          })
        }),
        fetch("/api/admin", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: lostId,
            status: "已歸還",
            password: adminPassword.trim()
          })
        })
      ]);
      if (!r1.ok || !r2.ok) {
        const d1 = !r1.ok ? await r1.json().catch(() => ({})) : {};
        const d2 = !r2.ok ? await r2.json().catch(() => ({})) : {};
        throw new Error(d1.error || d2.error || "部分紀錄歸還失敗，請檢查後台明細。");
      }
      setNotice("配對成功並完成物品交還！系統已自動刪除該組拾獲與遺失紀錄。");
      await fetchAdminItems(adminPassword.trim());
      await refresh();
    } catch (err) {
      setNotice(err.message);
      await fetchAdminItems(adminPassword.trim());
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const publicUrl =
    typeof window !== "undefined"
      ? window.location.href.split("?")[0]
      : "https://shiguang-ai-dusky.vercel.app";

  const openForm = (kind) => {
    setForm({ ...emptyForm, kind });
    setAnalysis(null);
    setImageData("");
    setThumbData("");
    setMatches([]);
    setNotice("");
    setTab("register");
  };

  const countLost = items.filter((x) => x.kind === "lost").length;
  const countFound = items.filter((x) => x.kind === "found").length;
  const visiblePairs = pairedMatches.filter((p) => !dismissedPairs.includes(p.pair_id));

  const filteredItems = items.filter((item) => {
    if (filterKind !== "all" && item.kind !== filterKind) return false;
    if (filterCategory !== "all" && (item.analysis?.category || "") !== filterCategory) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return [
      item.title,
      item.description,
      item.location,
      item.analysis?.category,
      item.analysis?.color,
      ...(item.analysis?.keywords || [])
    ]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });

  const adminClaimCount = adminItems.filter(
    (x) => x.status === "待認領確認" || x.analysis?.claim_request
  ).length;

  return (
    <main className="shell">
      <header className="topbar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setTab("home");
          }}
        >
          <span className="brand-mark">拾</span>
          <span>
            拾光 <b>AI</b>
            <small>校園智慧失物招領</small>
          </span>
        </a>
        <nav>
          <button onClick={() => setTab("home")}>首頁</button>
          <button onClick={() => openForm("lost")}>遺失登記</button>
          <button onClick={() => openForm("found")}>拾獲登記</button>
          <button onClick={() => setTab("items")}>物品查詢</button>
          <button
            onClick={() => {
              setTab("admin");
              if (adminUnlocked) fetchAdminItems(adminPassword);
            }}
          >
            管理員
          </button>
        </nav>
      </header>

      {tab === "home" && (
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">CAMPUS SMART LOST & FOUND</span>
            <h1>
              讓每一份遺失，
              <br />
              <em>都有機會被找到。</em>
            </h1>
            <p>
              結合 AI 圖片辨識、文字語意分析與雙向媒合，讓校園失物招領更快速、更便利，也更安心。
            </p>
            <div className="actions">
              <button className="primary" onClick={() => openForm("lost")}>
                我要登記遺失物
              </button>
              <button className="secondary" onClick={() => openForm("found")}>
                我要登記拾獲物
              </button>
            </div>
            <div className="stats">
              <div>
                <b>{countLost}</b>
                <span>遺失登記</span>
              </div>
              <div>
                <b>{countFound}</b>
                <span>拾獲登記</span>
              </div>
              <div>
                <b>{items.length}</b>
                <span>平台紀錄</span>
              </div>
            </div>
          </div>
          <div className="hero-panel">
            <div className="panel-head">
              <span>智慧媒合流程</span>
              <span className="live-dot">系統服務</span>
            </div>
            <div className="flow">
              <div className="flow-icon">⌕</div>
              <div>
                <b>上傳物品照片</b>
                <small>支援手機即時拍照壓縮</small>
              </div>
            </div>
            <div className="flow-line" />
            <div className="flow">
              <div className="flow-icon">✳</div>
              <div>
                <b>AI 特徵辨識</b>
                <small>類別・顏色・外觀自動預填</small>
              </div>
            </div>
            <div className="flow-line" />
            <div className="flow">
              <div className="flow-icon">⇄</div>
              <div>
                <b>雙向智慧媒合</b>
                <small>高度相似物品自動配對框選</small>
              </div>
            </div>
            <div className="flow-line" />
            <div className="flow">
              <div className="flow-icon">✓</div>
              <div>
                <b>隱藏特徵與結案</b>
                <small>確認歸還後自動清理紀錄</small>
              </div>
            </div>
          </div>
          <div className="hero-foot">
            <span>AI IMAGE RECOGNITION</span>
            <span>·</span>
            <span>BIDIRECTIONAL MATCHING</span>
            <span>·</span>
            <span>AUTO ARCHIVE ON RETURN</span>
          </div>
        </section>
      )}

      {tab === "register" && (
        <section className="content">
          <div className="section-title">
            <span className="eyebrow">ITEM REGISTRATION</span>
            <h2>{form.kind === "lost" ? "遺失物品登記" : "拾獲物品登記"}</h2>
            <p>填寫基本資訊並上傳照片，AI 將自動辨識物品特徵並預填欄位。</p>
          </div>
          <form className="form-card" onSubmit={submit}>
            <div className="kind-switch">
              <button
                type="button"
                className={form.kind === "lost" ? "selected" : ""}
                onClick={() => update("kind", "lost")}
              >
                我遺失了物品
              </button>
              <button
                type="button"
                className={form.kind === "found" ? "selected" : ""}
                onClick={() => update("kind", "found")}
              >
                我拾獲了物品
              </button>
            </div>
            <label className="upload">
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleImage(e.target.files?.[0])}
              />
              {imageData ? (
                <img src={imageData} alt="物品預覽" />
              ) : (
                <>
                  <span className="upload-icon">＋</span>
                  <b>上傳或拍攝物品照片</b>
                  <small>支援手機高畫質原圖自動壓縮（證件類將自動啟動隱私遮罩）</small>
                </>
              )}
            </label>
            <button
              type="button"
              className="secondary full"
              disabled={!imageData || busy}
              onClick={analyze}
            >
              {busy ? "辨識中…" : "✳ 使用 AI 辨識圖片（自動帶入特徵）"}
            </button>
            {analysis && (
              <div className="analysis">
                <b>AI 辨識結果</b>
                <div className="chips">
                  <span>{analysis.category}</span>
                  <span>{analysis.color}</span>
                </div>
                <p>{analysis.appearance}</p>
                <small>特徵：{(analysis.keywords || []).join("、")}</small>
                <small>{analysis.confidence_note}</small>
              </div>
            )}
            <div className="field-grid">
              <label>
                物品類別
                <select
                  value={form.category}
                  onChange={(e) => update("category", e.target.value)}
                >
                  <option value="">請選擇或由 AI 帶入</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                物品名稱
                <input
                  required
                  value={form.title}
                  onChange={(e) => update("title", e.target.value)}
                  placeholder="例如：深藍色皮夾"
                />
              </label>
              <label>
                {form.kind === "lost" ? "遺失地點" : "拾獲地點"}
                <input
                  required
                  value={form.location}
                  onChange={(e) => update("location", e.target.value)}
                  placeholder="例如：圖書館二樓"
                />
              </label>
              <label className="wide">
                補充描述
                <textarea
                  value={form.description}
                  onChange={(e) => update("description", e.target.value)}
                  placeholder="請描述外觀、品牌以外的可辨識特徵等"
                />
              </label>
              <label>
                發生日期時間
                <input
                  type="datetime-local"
                  value={form.event_time}
                  onChange={(e) => update("event_time", e.target.value)}
                />
              </label>
              <label>
                隱藏特徵（不公開・防冒領驗證用）
                <input
                  value={form.hidden_detail}
                  onChange={(e) => update("hidden_detail", e.target.value)}
                  placeholder="例如：內側有星星貼紙、鑰匙圈吊飾"
                />
              </label>
              {form.kind === "found" && (
                <label>
                  暫存櫃格位（選填・對應服務站實體櫃）
                  <input
                    value={form.cabinet_slot}
                    onChange={(e) => update("cabinet_slot", e.target.value)}
                    placeholder="例如：A1 櫃、B2 櫃"
                  />
                </label>
              )}
              <label>
                聯絡方式（選填・僅通知與管理員可見）
                <input
                  value={form.contact_info}
                  onChange={(e) => update("contact_info", e.target.value)}
                  placeholder="例如：學號或 Email"
                />
              </label>
            </div>
            <button className="primary full" disabled={busy}>
              {busy ? "處理中…" : "送出登記並啟動雙向智慧媒合"}
            </button>
            {notice && <p className="notice">{notice}</p>}
            {matches.length > 0 && (
              <div className="match-box">
                <b>可能符合的紀錄（AI 雙向媒合候選結果）</b>
                {matches.map((m) => (
                  <div className="match-row" key={m.id}>
                    <span>
                      {m.title}・{m.location}
                    </span>
                    <b>{m.score}% 綜合吻合</b>
                  </div>
                ))}
                <small>
                  系統已同步通知管理員後台進行配對比對，確認歸還後將自動結案移除。
                </small>
              </div>
            )}
          </form>
        </section>
      )}

      {tab === "items" && (
        <section className="content">
          <div className="section-title">
            <span className="eyebrow">LOST & FOUND BOARD</span>
            <h2>物品查詢與認領</h2>
            <p>查看目前尚未結案的失物與拾獲物品（已歸還物品系統會自動移除）。</p>
          </div>
          <div
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              marginBottom: "16px",
              alignItems: "center"
            }}
          >
            <button
              type="button"
              className={filterKind === "all" ? "primary" : "secondary"}
              onClick={() => setFilterKind("all")}
            >
              全部 ({items.length})
            </button>
            <button
              type="button"
              className={filterKind === "found" ? "primary" : "secondary"}
              onClick={() => setFilterKind("found")}
            >
              拾獲物 ({countFound})
            </button>
            <button
              type="button"
              className={filterKind === "lost" ? "primary" : "secondary"}
              onClick={() => setFilterKind("lost")}
            >
              遺失物 ({countLost})
            </button>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              style={{
                padding: "10px 12px",
                borderRadius: "10px",
                border: "1px solid #d5d9e2",
                background: "#fff"
              }}
            >
              <option value="all">所有類別</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜尋名稱、顏色、地點..."
              style={{
                flex: 1,
                minWidth: "180px",
                padding: "10px 14px",
                borderRadius: "10px",
                border: "1px solid #d5d9e2"
              }}
            />
          </div>

          {claimingItem && (
            <form
              className="form-card"
              onSubmit={submitClaim}
              style={{ marginBottom: "20px", border: "2px solid #1f6feb" }}
            >
              <b>
                提出認領申請：{claimingItem.title}（地點：{claimingItem.location}）
              </b>
              <p style={{ fontSize: "14px", color: "#555", margin: "6px 0 12px" }}>
                為防止冒領，請說明物品「未公開的隱藏特徵」，送出後將由管理員審核，確認歸還後系統將自動結案刪除。
              </p>
              <div className="field-grid">
                <label className="wide">
                  隱藏特徵自述（必填）
                  <input
                    required
                    value={claimDetail}
                    onChange={(e) => setClaimDetail(e.target.value)}
                    placeholder="請描述只有失主才知道的特徵細節"
                  />
                </label>
                <label className="wide">
                  認領人聯絡方式（必填）
                  <input
                    required
                    value={claimContact}
                    onChange={(e) => setClaimContact(e.target.value)}
                    placeholder="請輸入學號、姓名或 Email 以便通知領取"
                  />
                </label>
              </div>
              <div style={{ display: "flex", gap: "10px", marginTop: "12px" }}>
                <button type="submit" className="primary" disabled={busy}>
                  {busy ? "送出中…" : "確認送出認領驗證"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setClaimingItem(null)}
                >
                  取消
                </button>
              </div>
            </form>
          )}

          {notice && <p className="notice">{notice}</p>}

          <div className="item-grid">
            {filteredItems.map((item) => (
              <article className="item-card" key={item.id}>
                <span className={`tag ${item.kind}`}>
                  {item.kind === "lost" ? "遺失物" : "拾獲物"}
                </span>
                {item.analysis?.thumbnail ? (
                  <img
                    src={item.analysis.thumbnail}
                    alt={item.title}
                    style={{
                      width: "100%",
                      height: "150px",
                      objectFit: "cover",
                      borderRadius: "10px",
                      margin: "10px 0 6px"
                    }}
                  />
                ) : item.analysis?.is_sensitive ? (
                  <div
                    style={{
                      background: "#f0f4f8",
                      color: "#4a5568",
                      padding: "14px",
                      borderRadius: "10px",
                      margin: "10px 0 6px",
                      fontSize: "13px",
                      textAlign: "center"
                    }}
                  >
                    🛡️ 證件／個資敏感物品・已自動啟動照片隱私遮罩
                  </div>
                ) : null}
                <h3>{item.title}</h3>
                <p>{item.description || item.analysis?.appearance || "尚無補充描述"}</p>
                <div className="item-meta">地點：{item.location}</div>
                {item.analysis?.cabinet_slot && (
                  <div className="item-meta">暫存櫃位：{item.analysis.cabinet_slot}</div>
                )}
                <div className="item-meta">狀態：{item.status}</div>
                {item.analysis?.category && (
                  <div className="chips">
                    <span>{item.analysis.category}</span>
                    {item.analysis?.color && <span>{item.analysis.color}</span>}
                  </div>
                )}
                {item.kind === "found" && (
                  <button
                    type="button"
                    className="secondary full"
                    style={{ marginTop: "12px" }}
                    onClick={() => {
                      setClaimingItem(item);
                      setClaimDetail("");
                      setClaimContact("");
                      window.scrollTo({ top: 180, behavior: "smooth" });
                    }}
                  >
                    {item.analysis?.has_claim
                      ? "已有認領申請・補充特徵"
                      : "這是我遺失的・我要認領"}
                  </button>
                )}
              </article>
            ))}
          </div>
          {filteredItems.length === 0 && (
            <div className="empty">目前沒有符合條件的登記資料。</div>
          )}
        </section>
      )}

      {tab === "admin" && (
        <section className="content">
          <div className="section-title">
            <span className="eyebrow">ADMIN REVIEW</span>
            <h2>管理員審核中心</h2>
            <p>
              系統自動將高度相似的「拾獲物」與「遺失物」框選配對；切換為「已歸還」後將自動刪除結案資料。
            </p>
          </div>
          {!adminUnlocked ? (
            <div className="admin-login">
              <input
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAdminUnlock()}
                placeholder="管理員密碼"
              />
              <button className="primary" disabled={busy} onClick={handleAdminUnlock}>
                {busy ? "驗證中…" : "進入管理介面"}
              </button>
            </div>
          ) : (
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "16px",
                  flexWrap: "wrap",
                  gap: "10px"
                }}
              >
                <small>
                  待處理：{adminItems.length} 筆・待認領／有申請：{adminClaimCount} 筆・候選配對：
                  {visiblePairs.length} 組
                </small>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setRevealContacts((v) => !v)}
                  >
                    {revealContacts ? "遮罩聯絡資訊" : "顯示完整聯絡資訊"}
                  </button>
                  {dismissedPairs.length > 0 && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setDismissedPairs([]);
                        sessionStorage.removeItem("shiguang_dismissed_pairs");
                      }}
                    >
                      還原已排除配對 ({dismissedPairs.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    onClick={handleAdminLogout}
                  >
                    鎖定管理介面
                  </button>
                </div>
              </div>

              {visiblePairs.length > 0 && (
                <div style={{ marginBottom: "24px" }}>
                  <div
                    style={{
                      fontWeight: "bold",
                      color: "#0a58ca",
                      marginBottom: "10px",
                      fontSize: "15px"
                    }}
                  >
                    🔗 AI 智慧高度相似配對（已自動框選 {visiblePairs.length} 組可能相符紀錄）
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                    {visiblePairs.map((pair) => (
                      <div
                        key={pair.pair_id}
                        style={{
                          border: "2px solid #1f6feb",
                          background: "#f4f8ff",
                          borderRadius: "14px",
                          padding: "16px"
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginBottom: "10px",
                            flexWrap: "wrap",
                            gap: "8px"
                          }}
                        >
                          <span
                            style={{
                              background: "#1f6feb",
                              color: "#fff",
                              padding: "4px 10px",
                              borderRadius: "99px",
                              fontSize: "13px",
                              fontWeight: "bold"
                            }}
                          >
                            ✨ 綜合相似度 {pair.score}%・建議優先核對
                          </span>
                          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={() => dismissPair(pair.pair_id)}
                            >
                              ✕ 非同一件
                            </button>
                            <button
                              type="button"
                              className="primary"
                              disabled={busy}
                              onClick={() => resolvePair(pair.found.id, pair.lost.id)}
                            >
                              ✓ 確認為同一件・雙方歸還並自動刪除
                            </button>
                          </div>
                        </div>

                        {pair.breakdown && (
                          <div
                            style={{
                              display: "flex",
                              gap: "10px",
                              flexWrap: "wrap",
                              fontSize: "12px",
                              color: "#334155",
                              marginBottom: "12px"
                            }}
                          >
                            <span>名稱/類別：{pair.breakdown.title}%</span>
                            <span>描述/外觀：{pair.breakdown.description}%</span>
                            <span>地點：{pair.breakdown.location}%</span>
                            {pair.breakdown.hidden_detail !== null && (
                              <span>隱藏特徵：{pair.breakdown.hidden_detail}%</span>
                            )}
                          </div>
                        )}

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                            gap: "12px"
                          }}
                        >
                          <div
                            style={{
                              background: "#fff",
                              padding: "12px",
                              borderRadius: "10px",
                              border: "1px solid #d0e1fd"
                            }}
                          >
                            <span className="tag found">拾獲物</span>
                            <div
                              style={{
                                display: "flex",
                                gap: "10px",
                                marginTop: "8px",
                                alignItems: "center"
                              }}
                            >
                              {pair.found.analysis?.thumbnail && (
                                <img
                                  src={pair.found.analysis.thumbnail}
                                  alt={pair.found.title}
                                  style={{
                                    width: "52px",
                                    height: "52px",
                                    objectFit: "cover",
                                    borderRadius: "8px"
                                  }}
                                />
                              )}
                              <div>
                                <b>{pair.found.title}</b>
                                <small style={{ display: "block", color: "#555" }}>
                                  地點：{pair.found.location}
                                  {pair.found.analysis?.cabinet_slot
                                    ? `・櫃位：${pair.found.analysis.cabinet_slot}`
                                    : ""}
                                </small>
                              </div>
                            </div>
                            <div
                              style={{
                                fontSize: "13px",
                                marginTop: "8px",
                                color: "#333"
                              }}
                            >
                              <div>描述：{pair.found.description || "無"}</div>
                              <div style={{ color: "#b45309", marginTop: "4px" }}>
                                🔒 拾獲隱藏特徵：{pair.found.hidden_detail || "未填寫"}
                              </div>
                            </div>
                          </div>

                          <div
                            style={{
                              background: "#fff",
                              padding: "12px",
                              borderRadius: "10px",
                              border: "1px solid #d0e1fd"
                            }}
                          >
                            <span className="tag lost">遺失物</span>
                            <div
                              style={{
                                display: "flex",
                                gap: "10px",
                                marginTop: "8px",
                                alignItems: "center"
                              }}
                            >
                              {pair.lost.analysis?.thumbnail && (
                                <img
                                  src={pair.lost.analysis.thumbnail}
                                  alt={pair.lost.title}
                                  style={{
                                    width: "52px",
                                    height: "52px",
                                    objectFit: "cover",
                                    borderRadius: "8px"
                                  }}
                                />
                              )}
                              <div>
                                <b>{pair.lost.title}</b>
                                <small style={{ display: "block", color: "#555" }}>
                                  地點：{pair.lost.location}
                                  {pair.lost.analysis?.contact_info
                                    ? `・失主聯絡：${
                                        revealContacts
                                          ? pair.lost.analysis.contact_info
                                          : maskPhone(pair.lost.analysis.contact_info)
                                      }`
                                    : ""}
                                </small>
                              </div>
                            </div>
                            <div
                              style={{
                                fontSize: "13px",
                                marginTop: "8px",
                                color: "#333"
                              }}
                            >
                              <div>描述：{pair.lost.description || "無"}</div>
                              <div style={{ color: "#0a58ca", marginTop: "4px" }}>
                                🙋 失主隱藏特徵：{pair.lost.hidden_detail || "未填寫"}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ fontWeight: "bold", marginBottom: "10px", fontSize: "15px" }}>
                📋 全部待處理登記明細
              </div>
              <div className="admin-list">
                {adminItems.map((item) => (
                  <div
                    className="admin-row"
                    key={item.id}
                    style={{
                      flexDirection: "column",
                      alignItems: "stretch",
                      gap: "10px"
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "12px",
                        flexWrap: "wrap"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        {item.analysis?.thumbnail && (
                          <img
                            src={item.analysis.thumbnail}
                            alt={item.title}
                            style={{
                              width: "56px",
                              height: "56px",
                              objectFit: "cover",
                              borderRadius: "8px"
                            }}
                          />
                        )}
                        <div>
                          <b>{item.title}</b>
                          <small style={{ display: "block" }}>
                            {item.kind === "lost" ? "遺失" : "拾獲"}・地點：{item.location}
                            {item.analysis?.cabinet_slot
                              ? `・櫃位：${item.analysis.cabinet_slot}`
                              : ""}
                            {item.analysis?.contact_info
                              ? `・聯絡：${
                                  revealContacts
                                    ? item.analysis.contact_info
                                    : maskPhone(item.analysis.contact_info)
                                }`
                              : ""}
                          </small>
                        </div>
                      </div>
                      <select
                        value={item.status}
                        onChange={(e) => updateStatus(item.id, e.target.value)}
                      >
                        <option value="待媒合">待媒合</option>
                        <option value="待認領確認">待認領確認</option>
                        <option value="已歸還">已歸還（自動刪除結案）</option>
                      </select>
                    </div>
                    <div
                      style={{
                        background: "#f6f8fa",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        fontSize: "13px",
                        lineHeight: "1.6"
                      }}
                    >
                      <div>
                        <b>🔒 登記隱藏特徵：</b>
                        {item.hidden_detail || "（登記人未填寫）"}
                      </div>
                      {item.analysis?.claim_request ? (
                        <div style={{ marginTop: "4px", color: "#0a58ca" }}>
                          <b>🙋 認領者自述：</b>
                          {item.analysis.claim_request.claim_detail}（聯絡：
                          {revealContacts
                            ? item.analysis.claim_request.claim_contact
                            : maskPhone(item.analysis.claim_request.claim_contact)}
                          ）
                        </div>
                      ) : (
                        <div style={{ marginTop: "4px", color: "#666" }}>
                          尚無失主提出線上認領驗證申請
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {notice && <p className="notice">{notice}</p>}
        </section>
      )}

      <section className="quick-qr">
        <div>
          <span className="eyebrow">SCAN TO OPEN</span>
          <h3>手機掃描，立即使用拾光 AI</h3>
          <p>網站正式部署後，此 QR Code 會自動使用目前公開網址。</p>
          <button className="secondary" onClick={() => setQrOpen(!qrOpen)}>
            {qrOpen ? "收起 QR Code" : "顯示本網站 QR Code"}
          </button>
        </div>
        {qrOpen && (
          <div className="qr-card">
            <QRCodeCanvas value={publicUrl} size={160} level="H" includeMargin />
            <small>{publicUrl}</small>
          </div>
        )}
      </section>
      <footer>
        <b>拾光 AI</b>
        <span>讓每一份遺失，都有機會被找到。</span>
        <small>AI 媒合僅提供候選線索，物品歸還須由管理員人工確認。</small>
      </footer>
    </main>
  );
}
