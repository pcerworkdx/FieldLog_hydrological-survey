const $ = (id) => document.getElementById(id);
let db, currentGeo = null, currentFile = null, currentHeading = "-";

// 1. データベース準備（水質調査版は専用DB — 他バージョンと干渉しない）
const req = indexedDB.open("offline_river_inspect_v1", 1);
req.onupgradeneeded = (e) => {
    const d = e.target.result;
    if (!d.objectStoreNames.contains("surveys")) d.createObjectStore("surveys", { keyPath: "id", autoIncrement: true });
    if (!d.objectStoreNames.contains("lists")) d.createObjectStore("lists", { keyPath: "id", autoIncrement: true });
};
req.onsuccess = (e) => { 
    db = e.target.result; 
    renderTable(); 
    loadLists(); 
};

// 2. CSV読込 (A:地点, B:項目, C:外観, D:臭気 — E～Iは手入力のためリスト不要)
function handleCSVImport(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        const text = e.target.result;
        const lines = text.split(/\r\n|\n/);
        const locations = new Set(), items = new Set(), appearances = new Set(), odors = new Set();
        lines.forEach((line, i) => {
            if (!line || i === 0) return;
            const cols = line.split(",");
            if (cols[0] && cols[0].trim()) locations.add(cols[0].trim());
            if (cols.length >= 2 && cols[1] && cols[1].trim()) items.add(cols[1].trim());
            if (cols.length >= 3 && cols[2] && cols[2].trim()) appearances.add(cols[2].trim());
            if (cols.length >= 4 && cols[3] && cols[3].trim()) odors.add(cols[3].trim());
        });
        const tx = db.transaction("lists", "readwrite");
        const store = tx.objectStore("lists");
        store.clear().onsuccess = () => {
            locations.forEach(v => store.add({ type: "location", name: v }));
            items.forEach(v => store.add({ type: "item", name: v }));
            appearances.forEach(v => store.add({ type: "appearance", name: v }));
            odors.forEach(v => store.add({ type: "odor", name: v }));
        };
        tx.oncomplete = () => { alert("✅ リストを更新しました"); loadLists(); };
    };
    reader.readAsText(file);
}

function loadLists() {
    db.transaction("lists", "readonly").objectStore("lists").getAll().onsuccess = (e) => {
        const data = e.target.result;
        updateSelect("selLocation", data.filter(d => d.type === "location"));
        updateSelect("selItem", data.filter(d => d.type === "item"));
        updateSelect("selAppearance", data.filter(d => d.type === "appearance"));
        updateSelect("selOdor", data.filter(d => d.type === "odor"));
    };
}

function updateSelect(id, items) {
    const sel = $(id); if (!sel) return;
    sel.innerHTML = `<option value="">${sel.options[0].text}</option>`;
    items.forEach(item => {
        const opt = document.createElement("option");
        opt.value = opt.textContent = item.name;
        sel.appendChild(opt);
    });
}

// 数値・小数点のみ許可（E～Hフィールド用）
function enforceNumeric(el) {
    if (!el) return;
    el.addEventListener("input", () => {
        el.value = el.value.replace(/[^0-9.]/g, "");
        const parts = el.value.split(".");
        if (parts.length > 2) el.value = parts[0] + "." + parts.slice(1).join("");
    });
}

// 3. メイン動作
window.onload = () => {
    if($("csvInput")) $("csvInput").onchange = (e) => { if (e.target.files[0]) handleCSVImport(e.target.files[0]); };

    // 数値入力制限を適用
    enforceNumeric($("inPH"));
    enforceNumeric($("inEC"));
    enforceNumeric($("inTemp"));
    enforceNumeric($("inTurbidity"));

    $("btnGeo").onclick = async () => {
        if (typeof DeviceOrientationEvent?.requestPermission === 'function') await DeviceOrientationEvent.requestPermission();
        navigator.geolocation.getCurrentPosition(p => {
            currentGeo = p;
            $("lat").textContent = p.coords.latitude.toFixed(6);
            $("lng").textContent = p.coords.longitude.toFixed(6);
        }, () => alert("GPS取得エラー"), {enableHighAccuracy:true});
        window.addEventListener('deviceorientationabsolute', (e) => {
            let a = e.webkitCompassHeading || (360 - (e.alpha || 0));
            const dirs = ["北","北北東","北東","東北東","東","東南東","南東","南南東","南","南南西","南西","西南西","西","西北西","北西","北北西"];
            currentHeading = dirs[Math.round(a / 22.5) % 16];
            if($("heading")) $("heading").textContent = currentHeading;
        }, true);
    };

    $("photoInput").onchange = (e) => { currentFile = e.target.files[0]; };

    $("btnSave").onclick = () => {
        if(!currentFile) return alert("写真を撮ってください");
        const data = {
            date: new Date().toLocaleString(),
            location: $("selLocation").value || "未設定",
            item: $("selItem").value || "-",
            appearance: ($("selAppearance") ? $("selAppearance").value : "") || "-",
            odor: ($("selOdor") ? $("selOdor").value : "") || "-",
            ph: ($("inPH") ? $("inPH").value : "") || "",
            ec: ($("inEC") ? $("inEC").value : "") || "",
            temp: ($("inTemp") ? $("inTemp").value : "") || "",
            turbidity: ($("inTurbidity") ? $("inTurbidity").value : "") || "",
            memo: ($("memo").value || "").replace(/,/g, "，"),
            lat: $("lat").textContent,
            lng: $("lng").textContent,
            heading: currentHeading,
            photoBlob: currentFile
        };
        db.transaction("surveys", "readwrite").objectStore("surveys").add(data).onsuccess = () => {
            alert("💾 保存完了");
            currentFile = null;
            // 計測値フィールドをクリア
            if($("inPH")) $("inPH").value = "";
            if($("inEC")) $("inEC").value = "";
            if($("inTemp")) $("inTemp").value = "";
            if($("inTurbidity")) $("inTurbidity").value = "";
            if($("memo")) $("memo").value = "";
            renderTable();
        };
    };

    if($("btnDownloadAll")) $("btnDownloadAll").onclick = () => exportZip();

    // フィルタ変更時にテーブル再描画
    if($("filterLocation")) $("filterLocation").onchange = () => renderTable();
    if($("filterItem")) $("filterItem").onchange = () => renderTable();
    if($("filterAppearance")) $("filterAppearance").onchange = () => renderTable();
    
    if($("btnDeleteAll")) $("btnDeleteAll").onclick = () => { 
        if(confirm("保存されている全データを消去しますか？")) {
            const tx = db.transaction("surveys", "readwrite");
            tx.objectStore("surveys").clear();
            tx.oncomplete = () => {
                alert("🗑️ データを全消去しました");
                renderTable();
            };
        }
    };
};

// 4. 履歴の表示（フィルタ対応）
function renderTable() {
    if(!db) return;
    db.transaction("surveys").objectStore("surveys").getAll().onsuccess = (e) => {
        const all = e.target.result.reverse();
        const list = $("list");

        updateFilterOptions(all);

        const fLoc = $("filterLocation") ? $("filterLocation").value : "";
        const fItem = $("filterItem") ? $("filterItem").value : "";
        const fApp = $("filterAppearance") ? $("filterAppearance").value : "";
        const filtered = all.filter(r => {
            if (fLoc && r.location !== fLoc) return false;
            if (fItem && (r.item || "-") !== fItem) return false;
            if (fApp && (r.appearance || "-") !== fApp) return false;
            return true;
        });

        let html = `<tr>
            <th style="width:20%;">地点</th>
            <th style="width:16%;">項目</th>
            <th style="width:16%;">外観</th>
            <th style="width:16%;">臭気</th>
            <th style="width:12%;">GPS</th>
            <th style="width:12%;">写真</th>
        </tr>`;
        
        if (filtered.length === 0) {
            list.innerHTML = html;
            return;
        }

        filtered.forEach(r => {
            const gpsStatus = (r.lat && r.lat !== "-") ? "ok" : "-";
            html += `<tr>
                <td>${r.location || "-"}</td>
                <td>${r.item || "-"}</td>
                <td>${r.appearance || "-"}</td>
                <td>${r.odor || "-"}</td>
                <td style="color:${gpsStatus==='ok'?'#00ff00':'#ff0000'}">${gpsStatus}</td>
                <td><button onclick="vImg(${r.id})" style="background:#00bb55; color:white; border:none; padding:5px 8px; border-radius:5px;">◯</button></td>
            </tr>`;
        });
        list.innerHTML = html;
    };
}

// フィルタドロップダウンの選択肢を更新（選択状態を維持）
function updateFilterOptions(all) {
    const fLoc = $("filterLocation");
    const fItem = $("filterItem");
    const fApp = $("filterAppearance");

    if (fLoc) {
        const prev = fLoc.value;
        const vals = [...new Set(all.map(r => r.location).filter(v => v && v !== "未設定"))];
        fLoc.innerHTML = `<option value="">地点（A）▼</option>` + vals.map(v => `<option value="${v}"${v===prev?' selected':''}>${v}</option>`).join('');
    }
    if (fItem) {
        const prev = fItem.value;
        const vals = [...new Set(all.map(r => r.item).filter(v => v && v !== "-"))];
        fItem.innerHTML = `<option value="">項目（B）▼</option>` + vals.map(v => `<option value="${v}"${v===prev?' selected':''}>${v}</option>`).join('');
    }
    if (fApp) {
        const prev = fApp.value;
        const vals = [...new Set(all.map(r => r.appearance).filter(v => v && v !== "-"))];
        fApp.innerHTML = `<option value="">外観（C）▼</option>` + vals.map(v => `<option value="${v}"${v===prev?' selected':''}>${v}</option>`).join('');
    }
}

// 5. 写真確認＋記録情報プレビュー
window.vImg = (id) => {
    db.transaction("surveys", "readonly").objectStore("surveys").get(id).onsuccess = (e) => {
        const d = e.target.result;
        if (!d) return;
        const showPreview = (imgSrc) => {
            const esc = (v) => (v || "-").replace(/</g,"&lt;").replace(/>/g,"&gt;");
            let measureRows = "";
            if (d.ph)        measureRows += `<tr><td class="lbl">pH（E）</td><td class="val">${esc(d.ph)}</td></tr>`;
            if (d.ec)        measureRows += `<tr><td class="lbl">EC（F）</td><td class="val">${esc(d.ec)} μS/cm</td></tr>`;
            if (d.temp)      measureRows += `<tr><td class="lbl">水温（G）</td><td class="val">${esc(d.temp)} ℃</td></tr>`;
            if (d.turbidity) measureRows += `<tr><td class="lbl">濁度（H）</td><td class="val">${esc(d.turbidity)}</td></tr>`;

            const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>記録プレビュー</title>
<style>
*{box-sizing:border-box;margin:0;padding:0;}
body{background:#000;color:#fff;font-family:sans-serif;padding:12px;padding-bottom:60px;}
.photo-wrap{width:100%;text-align:center;margin-bottom:14px;background:#111;border-radius:10px;overflow:hidden;}
.photo-wrap img{max-width:100%;max-height:50vh;object-fit:contain;display:block;margin:0 auto;}
.info-card{background:#111;border:1px solid #333;border-radius:10px;padding:14px;margin-bottom:12px;}
.info-card h2{font-size:14px;color:#aaa;margin-bottom:10px;border-bottom:1px solid #333;padding-bottom:6px;}
table.info{width:100%;border-collapse:collapse;font-size:14px;}
table.info tr{border-bottom:1px solid #222;}
table.info td{padding:8px 6px;vertical-align:top;}
table.info td.lbl{color:#7fb3d8;font-weight:bold;white-space:nowrap;width:40%;}
table.info td.val{color:#fff;word-break:break-all;}
.memo-box{background:#1a2a3a;border:1px solid #2980b9;border-radius:8px;padding:10px;color:#fff;font-size:14px;white-space:pre-wrap;word-break:break-all;min-height:32px;margin-top:6px;}
.btn-close{position:fixed;bottom:12px;left:12px;right:12px;background:#dc3545;color:#fff;border:none;padding:14px;border-radius:10px;font-size:16px;font-weight:bold;cursor:pointer;text-align:center;}
</style></head><body>
<div class="photo-wrap">${imgSrc ? `<img src="${imgSrc}">` : `<p style="padding:40px;color:#666;">写真なし</p>`}</div>
<div class="info-card">
  <h2>📋 記録データ</h2>
  <table class="info">
    <tr><td class="lbl">日時</td><td class="val">${esc(d.date)}</td></tr>
    <tr><td class="lbl">地点（A）</td><td class="val">${esc(d.location)}</td></tr>
    <tr><td class="lbl">項目（B）</td><td class="val">${esc(d.item)}</td></tr>
    <tr><td class="lbl">外観（C）</td><td class="val">${esc(d.appearance)}</td></tr>
    <tr><td class="lbl">臭気（D）</td><td class="val">${esc(d.odor)}</td></tr>
    ${measureRows}
    <tr><td class="lbl">緯度</td><td class="val">${esc(d.lat)}</td></tr>
    <tr><td class="lbl">経度</td><td class="val">${esc(d.lng)}</td></tr>
    <tr><td class="lbl">方位</td><td class="val">${esc(d.heading)}</td></tr>
  </table>
  ${d.memo ? `<h2 style="margin-top:12px;">📝 備考（I）</h2><div class="memo-box">${esc(d.memo)}</div>` : ""}
</div>
<button class="btn-close" onclick="window.close()">✕ 閉じる</button>
</body></html>`;

            const win = window.open("");
            if (win) win.document.write(html);
        };

        if (d.photoBlob) {
            const reader = new FileReader();
            reader.onload = (ev) => showPreview(ev.target.result);
            reader.readAsDataURL(d.photoBlob);
        } else {
            showPreview(null);
        }
    };
}

// 6. ZIP保存 (CSV: A～I + GPS + 写真ファイル名)
function exportZip() {
    if (typeof JSZip === "undefined") return alert("jszip.min.jsが読み込まれていません");
    db.transaction("surveys").objectStore("surveys").getAll().onsuccess = (e) => {
        const all = e.target.result;
        if (all.length === 0) return alert("保存するデータがありません");
        const zip = new JSZip();
        
        let csv = "\ufeff日時,地点(A),項目(B),外観(C),臭気(D),pH(E),EC(F),水温(G),濁度(H),備考(I),緯度,経度,方位,写真ファイル名\n";
        
        all.forEach(r => {
            const photoFileName = r.photoBlob ? `IMG_${r.id}.jpg` : "-";
            csv += [
                r.date,
                r.location,
                r.item || "-",
                r.appearance || "-",
                r.odor || "-",
                r.ph || "",
                r.ec || "",
                r.temp || "",
                r.turbidity || "",
                r.memo || "",
                r.lat,
                r.lng,
                r.heading,
                photoFileName
            ].join(",") + "\n";
            
            if(r.photoBlob) {
                zip.file(`photos/${photoFileName}`, r.photoBlob);
            }
        });
        
        zip.file("data.csv", csv);
        zip.generateAsync({type:"blob"}).then(b => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(b);
            a.download = "FieldLog_RiverInspection.zip";
            a.click();
        });
    };
}
