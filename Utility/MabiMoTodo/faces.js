"use strict";
// NPC の顔アイコン。faces/ の画像（faces_data.js）を使い、自分で登録した顔があればそちらを優先する

function npcColor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) % 360;
  return `hsl(${h} 45% 55%)`;
}

function npcAvatar(name, size = 38) {
  const faces = (state.faces ||= {});
  const box = el("div", "avatar");
  box.style.width = box.style.height = size + "px";
  box.title = name;
  const src = faces[name] || DEFAULT_FACES[name];
  if (src) {
    const img = el("img");
    img.src = src;
    img.alt = name;
    box.append(img);
  } else {
    box.style.background = npcColor(name);
    box.textContent = name === "任務掲示板" ? "掲" : [...name][0];
  }
  box.onclick = e => { e.stopPropagation(); openFaceDialog(name); };
  return box;
}

// ---------- 切り抜き ----------
let faceImg = null, faceSel = { x: 0.5, y: 0.4, s: 0.3 };

function openFaceDialog(name) {
  const dlg = $("#faceDialog");
  $("#faceName").textContent = name;
  $("#faceDelete").hidden = !state.faces?.[name];
  $("#faceDelete").textContent = DEFAULT_FACES[name] ? "元の顔に戻す" : "消す";
  dlg.dataset.name = name;
  drawFace();
  dlg.showModal();
}

function drawFace() {
  const cv = $("#faceCanvas"), ctx = cv.getContext("2d");
  const pv = $("#facePreview").getContext("2d");
  if (!faceImg) {
    cv.width = 320; cv.height = 180;
    ctx.fillStyle = "#eee"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "#888"; ctx.font = "14px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("スクリーンショットを選ぶか、貼り付け（Ctrl+V）", cv.width / 2, cv.height / 2);
    pv.clearRect(0, 0, 96, 96);
    return;
  }
  cv.width = faceImg.width; cv.height = faceImg.height;
  ctx.drawImage(faceImg, 0, 0);
  const s = faceSel.s * Math.min(cv.width, cv.height);
  const x = faceSel.x * cv.width - s / 2, y = faceSel.y * cv.height - s / 2;
  ctx.fillStyle = "rgba(0,0,0,.45)";
  ctx.beginPath();
  ctx.rect(0, 0, cv.width, cv.height);
  ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2, true);
  ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(2, cv.width / 300);
  ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); ctx.stroke();
  pv.clearRect(0, 0, 96, 96);
  pv.drawImage(faceImg, x, y, s, s, 0, 0, 96, 96);
}

function loadFaceFile(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const img = new Image();
  img.onload = () => { faceImg = img; faceSel = { x: 0.5, y: 0.4, s: 0.3 }; $("#faceSize").value = 30; drawFace(); };
  img.src = URL.createObjectURL(file);
}

function setupFaceDialog() {
  const dlg = $("#faceDialog"), cv = $("#faceCanvas");
  $("#faceFile").onchange = e => loadFaceFile(e.target.files[0]);
  document.addEventListener("paste", e => {
    if (!dlg.open) return;
    const f = [...e.clipboardData.files].find(f => f.type.startsWith("image/"));
    if (f) loadFaceFile(f);
  });
  // 押した場所を顔の中心にする（ドラッグでも動かせる）
  const move = e => {
    if (!faceImg) return;
    const r = cv.getBoundingClientRect();
    faceSel.x = (e.clientX - r.left) / r.width;
    faceSel.y = (e.clientY - r.top) / r.height;
    drawFace();
  };
  let down = false;
  cv.onpointerdown = e => { down = true; cv.setPointerCapture(e.pointerId); move(e); };
  cv.onpointermove = e => { if (down) move(e); };
  cv.onpointerup = () => { down = false; };
  $("#faceSize").oninput = e => { faceSel.s = e.target.value / 100; drawFace(); };
  $("#faceSave").onclick = () => {
    if (!faceImg) return;
    (state.faces ||= {})[dlg.dataset.name] = $("#facePreview").toDataURL("image/webp", 0.85);
    save(); dlg.close(); render();
  };
  $("#faceDelete").onclick = () => {
    delete state.faces[dlg.dataset.name];
    save(); dlg.close(); render();
  };
  $("#faceClose").onclick = () => dlg.close();
}
