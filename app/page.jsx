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

const CATEGORIES = ["證件／卡片", "3C／耳機", "錢包／卡夾", "雨傘", "水壺／保溫瓶", "鑰匙／吊飾", "包包／衣物", "其他"];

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
      const savedDismissed = JSON.parse(sessionStorage.getItem("shiguang_dismissed_pairs") || "[]");
      if (Array.isArray(savedDismissed)) setDismissedPairs(savedDismissed);
    } catch {
      // ignore storage parse errors
    }

    const savedPwd = sessionStorage.getItem("shiguang_admin_pwd");
    if (savedPwd) {
      setAdminPassword(savedPwd);
      fetchAdminItems(savedPwd).then(ok => {
        if (ok) setAdminUnlocked(true);
        else sessionStorage.removeItem("shiguang_admin_pwd");
      });
    }
  }, []);

  const update = (key, value) => setForm(prev => ({ ...prev, [key]: value }));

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
    if (!imageData) { setNotice("請先上傳物品照片。"); return; }
    setBusy(true); setNotice("");
    try {
      const res = await fetch("/api/analyze", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageData, description: form.description })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "辨識失敗");
      setAnalysis(data.analysis);

      setForm(prev => ({
        ...prev,
        category: prev.category || data.analysis.category || "",
        title: prev.title || `${data.analysis.color || ""}${data.analysis.category || ""}`.trim(),
        description: prev.description || data.analysis.appearance || ""
      }));
      setNotice("AI 圖片辨識完成，已自動帶入類別、名稱與外觀描述，請確認後送出。");
    } catch (e) {
      setNotice(`${e.message}（可改以手動填寫名稱與描述後送出）`);
    } finally { setBusy(false); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setNotice(""); setMatches([]);
    try {
      const mergedAnalysis = {
        ...(analysis || {}),
        category: form.category || analysis?.category || ""
      };
      const res = await fetch("/api/items", {
        method: "POST", headers: { "Content-Type": "application/json" },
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
      setForm(emptyForm); setImageData(""); setThumbData(""); setAnalysis(null); await refresh();
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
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
      setNotice(`已送出「${claimingItem.title}」的認領申請！狀態已更新為待認領確認，請至服務站由管理員核對隱藏特徵。`);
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
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, password: adminPassword.trim() })
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || "更新失敗，請確認管理員密碼是否正確。");
      return;
    }
    setNotice(data.deleted ? "物品已完成歸還，系統已自動刪除該筆結案紀錄！" : "審核狀態已成功更新！");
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
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: foundId, status: "已歸還", password: adminPassword.trim() })
        }),
        fetch("/api/admin", {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: lostId, status: "已歸還", password: adminPassword.trim() })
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

  const publicUrl = typeof window !== "undefined" ? window.location.href.split("?")[0] : "https://shiguang-ai-dusky.vercel.app";
  const openForm = (kind) => { setForm({ ...emptyForm, kind }); setAnalysis(null); setImageData(""); setThumbData(""); setMatches([]); setNotice(""); setTab("register"); };
  const countLost = items.filter(x => x.kind === "lost").length;
  const countFound = items.filter(x => x.kind === "found").length;
  const visiblePairs = pairedMatches.filter(p => !dismissedPairs.includes(p.pair_id));

  const filteredItems = items.filter(item => {
    if (filterKind !== "all" && item.kind !== filterKind) return false;
    if (filterCategory !== "all" && (item.analysis?.category || "") !== filterCategory) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return [item.title, item.description, item.location, item.analysis?.category, item.analysis?.color, ...(item.analysis?.keywords || [])]
      .join(" ").toLowerCase().includes(q);
  });

  const adminClaimCount = adminItems.filter(x => x.status === "待認領確認" || x.analysis?.claim_request).length;

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={(e) => { e.preventDefault(); setTab("home"); }}><span className="brand-mark">拾</span><span>拾光 <b>AI</b><small>校園智慧失物招領</small></span></a>
        <nav><button onClick={() => setTab("home")}>首頁</button><button onClick={() => openForm("lost")}>遺失登記</button><button onClick={() => openForm("found")}>拾獲登記</button><button onClick={() => setTab("items")}>物品查詢</button><button onClick={() => { setTab("admin"); if (adminUnlocked) fetchAdminItems(adminPassword); }}>管理員</button></nav>
      </header>

      {tab === "home" && <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">CAMPUS SMART LOST & FOUND</span>
          <h1>讓每一份遺失，<br/><em>都有機會被找到。</em></h1>
          <p>結合 AI 圖片辨識、文字語意分析與雙向媒合，讓校園失物招領更快速、更便利，也更安心。</p>
          <div className="actions"><button className="primary" onClick={() => openForm("lost")}>我要登記遺失物</button><button className="secondary" onClick={() => openForm("found")}>我要登記拾獲物</button></div>
          <div className="stats"><div><b>{countLost}</b><span>遺失登記</span></div><div><b>{countFound}</b><span>拾獲登記</span></div><div><b>{items.length}</b><span>平台紀錄</span></div></div>
        </div>
        <div className="hero-panel"><div className="panel-head"><span>智慧媒合流程</span><span className="live-dot">系統服務</span></div>
          <div className="flow"><div className="flow-icon">⌕</div><div><b>上傳物品照片</b><small>支援手機即時拍照壓縮</small></div></div><div className="flow-line"/>
          <div className="flow"><div className="flow-icon">✳</div><div><b>AI 特徵辨識</b><small>類別・顏色・外觀自動預填</small></div></div><div className="flow-line"/>
          <div className="flow"><div className="flow-icon">⇄</div><div><b>雙向智慧媒合</b><small>高度相似物品自動配對框選</small></div></div><div className="flow-line"/>
          <div className="flow"><div className="flow-icon">✓</div><div><b>隱藏特徵與結案</b><small>確認歸還後自動清理紀錄</small></div></div>
        </div>
