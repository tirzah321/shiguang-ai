"use client";

import { useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";

const emptyForm = { kind: "lost", title: "", description: "", location: "", event_time: "", hidden_detail: "" };

export default function Home() {
  const [tab, setTab] = useState("home");
  const [form, setForm] = useState(emptyForm);
  const [imageData, setImageData] = useState("");
  const [analysis, setAnalysis] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [items, setItems] = useState([]);
  const [matches, setMatches] = useState([]);
  const [adminPassword, setAdminPassword] = useState("");
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const refresh = async () => {
    const res = await fetch("/api/items");
    const data = await res.json();
    if (res.ok) setItems(data.items || []);
  };

  useEffect(() => {
    refresh();
    const savedPwd = sessionStorage.getItem("shiguang_admin_pwd");
    if (savedPwd) {
      setAdminPassword(savedPwd);
      setAdminUnlocked(true);
    }
  }, []);

  const update = (key, value) => setForm(prev => ({ ...prev, [key]: value }));
  const handleImage = (file) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setNotice("請使用 JPG、PNG 或 WEBP 圖片。"); return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setNotice("圖片請小於 3MB。"); return;
    }
    const reader = new FileReader();
    reader.onload = () => { setImageData(String(reader.result)); setAnalysis(null); setNotice(""); };
    reader.readAsDataURL(file);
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
      setNotice("AI 圖片辨識完成，請確認結果後再送出登記。");
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setNotice(""); setMatches([]);
    try {
      const res = await fetch("/api/items", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, analysis: analysis || {} })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "登記失敗");
      setMatches(data.matches || []);
      setNotice("登記成功！系統已完成候選資料比對。媒合結果仍需人工確認。");
      setForm(emptyForm); setImageData(""); setAnalysis(null); await refresh();
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const handleAdminUnlock = () => {
    const trimmed = adminPassword.trim();
    if (!trimmed) {
      setNotice("請先輸入管理員密碼。");
      return;
    }
    setAdminPassword(trimmed);
    sessionStorage.setItem("shiguang_admin_pwd", trimmed);
    setAdminUnlocked(true);
    setNotice("已開啟管理介面。");
  };

  const handleAdminLogout = () => {
    sessionStorage.removeItem("shiguang_admin_pwd");
    setAdminPassword("");
    setAdminUnlocked(false);
    setNotice("已鎖定管理介面，請重新輸入密碼。");
  };

  const updateStatus = async (id, status) => {
    setNotice("更新狀態中…");
    const res = await fetch("/api/admin", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, password: adminPassword.trim() })
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || "更新失敗，請確認管理員密碼是否正確。");
      await refresh();
      return;
    }
    setNotice("審核狀態已成功更新！");
    await refresh();
  };

  const publicUrl = typeof window !== "undefined" ? window.location.href.split("?")[0] : "https://your-site.vercel.app";
  const openForm = (kind) => { setForm({ ...emptyForm, kind }); setAnalysis(null); setImageData(""); setNotice(""); setTab("register"); };
  const countLost = items.filter(x => x.kind === "lost").length;
  const countFound = items.filter(x => x.kind === "found").length;

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={(e) => { e.preventDefault(); setTab("home"); }}><span className="brand-mark">拾</span><span>拾光 <b>AI</b><small>校園智慧失物招領</small></span></a>
        <nav><button onClick={() => setTab("home")}>首頁</button><button onClick={() => openForm("lost")}>遺失登記</button><button onClick={() => openForm("found")}>拾獲登記</button><button onClick={() => setTab("items")}>物品查詢</button><button onClick={() => setTab("admin")}>管理員</button></nav>
      </header>

      {tab === "home" && <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">CAMPUS SMART LOST & FOUND</span>
          <h1>讓每一份遺失，<br/><em>都有機會被找到。</em></h1>
          <p>結合 AI 圖片辨識、文字特徵分析與雙向媒合，讓校園失物招領更快速、更便利，也更安心。</p>
          <div className="actions"><button className="primary" onClick={() => openForm("lost")}>我要登記遺失物</button><button className="secondary" onClick={() => openForm("found")}>我要登記拾獲物</button></div>
          <div className="stats"><div><b>{countLost}</b><span>遺失登記</span></div><div><b>{countFound}</b><span>拾獲登記</span></div><div><b>{items.length}</b><span>平台紀錄</span></div></div>
        </div>
        <div className="hero-panel"><div className="panel-head"><span>智慧媒合流程</span><span className="live-dot">系統服務</span></div>
          <div className="flow"><div className="flow-icon">⌕</div><div><b>上傳物品照片</b><small>圖片與文字描述</small></div></div><div className="flow-line"/>
          <div className="flow"><div className="flow-icon">✳</div><div><b>AI 特徵辨識</b><small>類別・顏色・外觀</small></div></div><div className="flow-line"/>
          <div className="flow"><div className="flow-icon">⇄</div><div><b>雙向智慧媒合</b><small>搜尋可能相符的紀錄</small></div></div><div className="flow-line"/>
          <div className="flow"><div className="flow-icon">✓</div><div><b>管理員審核</b><small>確認特徵後安排歸還</small></div></div>
        </div>
        <div className="hero-foot"><span>AI IMAGE RECOGNITION</span><span>·</span><span>BIDIRECTIONAL MATCHING</span><span>·</span><span>SAFE CLAIM VERIFICATION</span></div>
      </section>}

      {tab === "register" && <section className="content">
        <div className="section-title"><span className="eyebrow">ITEM REGISTRATION</span><h2>{form.kind === "lost" ? "遺失物品登記" : "拾獲物品登記"}</h2><p>填寫基本資訊並上傳照片，AI 將協助辨識物品特徵。</p></div>
        <form className="form-card" onSubmit={submit}>
          <div className="kind-switch"><button type="button" className={form.kind==="lost"?"selected":""} onClick={()=>update("kind","lost")}>我遺失了物品</button><button type="button" className={form.kind==="found"?"selected":""} onClick={()=>update("kind","found")}>我拾獲了物品</button></div>
          <label className="upload"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>handleImage(e.target.files?.[0])}/>{imageData ? <img src={imageData} alt="物品預覽"/> : <><span className="upload-icon">＋</span><b>上傳物品照片</b><small>支援 JPG、PNG、WEBP，最大 3MB</small></>}</label>
          <button type="button" className="secondary full" disabled={!imageData || busy} onClick={analyze}>{busy?"辨識中…":"✳ 使用 AI 辨識圖片"}</button>
          {analysis && <div className="analysis"><b>AI 辨識結果</b><div className="chips"><span>{analysis.category}</span><span>{analysis.color}</span></div><p>{analysis.appearance}</p><small>特徵：{(analysis.keywords||[]).join("、")}</small><small>{analysis.confidence_note}</small></div>}
          <div className="field-grid">
            <label>物品名稱<input required value={form.title} onChange={e=>update("title",e.target.value)} placeholder="例如：深藍色皮夾"/></label>
            <label>地點<input required value={form.location} onChange={e=>update("location",e.target.value)} placeholder="例如：圖書館二樓"/></label>
            <label className="wide">補充描述<textarea value={form.description} onChange={e=>update("description",e.target.value)} placeholder="請描述外觀、品牌以外的可辨識特徵等"/></label>
            <label>發生日期時間<input type="datetime-local" value={form.event_time} onChange={e=>update("event_time",e.target.value)}/></label>
            <label>隱藏特徵（不公開）<input value={form.hidden_detail} onChange={e=>update("hidden_detail",e.target.value)} placeholder="例如：內側有星星貼紙"/></label>
          </div>
          <button className="primary full" disabled={busy}>{busy?"處理中…":"送出登記並搜尋可能媒合"}</button>
          {notice && <p className="notice">{notice}</p>}
          {matches.length>0 && <div className="match-box"><b>可能符合的紀錄（候選結果）</b>{matches.map(m=><div className="match-row" key={m.id}><span>{m.title}・{m.location}</span><b>{m.score}% 文字線索吻合</b></div>)}<small>此分數為文字線索比對結果，不代表 AI 已確認為同一件物品。</small></div>}
        </form>
      </section>}

      {tab === "items" && <section className="content"><div className="section-title"><span className="eyebrow">LOST & FOUND BOARD</span><h2>物品查詢</h2><p>查看目前登記的失物與拾獲物品。為保護隱私，不公開隱藏特徵。</p></div>
        <div className="item-grid">{items.map(item=><article className="item-card" key={item.id}><span className={`tag ${item.kind}`}>{item.kind==="lost"?"遺失物":"拾獲物"}</span><h3>{item.title}</h3><p>{item.description || item.analysis?.appearance || "尚無補充描述"}</p><div className="item-meta">地點：{item.location}</div><div className="item-meta">狀態：{item.status}</div>{item.analysis?.category && <div className="chips"><span>{item.analysis.category}</span><span>{item.analysis.color}</span></div>}</article>)}</div>
        {items.length===0 && <div className="empty">目前還沒有登記資料，歡迎建立第一筆紀錄。</div>}
      </section>}

      {tab === "admin" && <section className="content"><div className="section-title"><span className="eyebrow">ADMIN REVIEW</span><h2>管理員審核中心</h2><p>請使用部署時設定的管理員密碼登入。確認失主提供的隱藏特徵後，再更新歸還狀態。</p></div>
        {!adminUnlocked ? (
          <div className="admin-login">
            <input type="password" value={adminPassword} onChange={e=>setAdminPassword(e.target.value)} onKeyDown={e=>e.key==="Enter"&&handleAdminUnlock()} placeholder="管理員密碼"/>
            <button className="primary" onClick={handleAdminUnlock}>進入管理介面</button>
          </div>
        ) : (
          <div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "12px" }}>
              <button type="button" className="secondary" onClick={handleAdminLogout}>重新輸入密碼 / 鎖定</button>
            </div>
            <div className="admin-list">
              {items.map(item=>(
                <div className="admin-row" key={item.id}>
                  <div>
                    <b>{item.title}</b>
                    <small>{item.kind==="lost"?"遺失":"拾獲"}・{item.location}・目前：{item.status}</small>
                  </div>
                  <select value={item.status} onChange={e=>updateStatus(item.id,e.target.value)}>
                    <option value="待媒合">待媒合</option>
                    <option value="待認領確認">待認領確認</option>
                    <option value="已歸還">已歸還</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}
        {notice && <p className="notice">{notice}</p>}
      </section>}

      <section className="quick-qr"><div><span className="eyebrow">SCAN TO OPEN</span><h3>手機掃描，立即使用拾光 AI</h3><p>網站正式部署後，此 QR Code 會自動使用目前公開網址。</p><button className="secondary" onClick={()=>setQrOpen(!qrOpen)}>{qrOpen?"收起 QR Code":"顯示本網站 QR Code"}</button></div>
        {qrOpen && <div className="qr-card"><QRCodeCanvas value={publicUrl} size={160} level="H" includeMargin/><small>{publicUrl}</small></div>}
      </section>
      <footer><b>拾光 AI</b><span>讓每一份遺失，都有機會被找到。</span><small>AI 媒合僅提供候選線索，物品歸還須由管理員人工確認。</small></footer>
    </main>
  );
}
