"use strict";
// NPC の顔アイコン。faces/ の画像（faces_data.js）を使う（作者が後から足した顔もそのまま出る）

function npcColor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) % 360;
  return `hsl(${h} 45% 55%)`;
}

function npcAvatar(name, size = 38) {
  const box = el("div", "avatar");
  box.style.width = box.style.height = size + "px";
  box.title = name;
  const src = DEFAULT_FACES[name];
  if (src) {
    const img = el("img");
    img.src = src;
    img.alt = name;
    box.append(img);
  } else {
    box.style.background = npcColor(name);
    box.textContent = name === "任務掲示板" ? "掲" : [...name][0];
  }
  return box;
}
