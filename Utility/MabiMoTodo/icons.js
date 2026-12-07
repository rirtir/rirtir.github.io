// 素材の種類ごとの自作アイコン（24×24 の SVG）。背景の色は等級（tier）を表す
// tier: 1=通常 2=+ 3=上級・高級 4=最上級 5=特殊・レア・銀合
const ICON_TIER = {
  1: ["#e9e4dc", "#b9ad9b"],
  2: ["#e3efd9", "#9fbf86"],
  3: ["#d6f0dc", "#4fa865"],
  4: ["#d8e7fb", "#4f86d9"],
  5: ["#eadcf8", "#9a63d6"],
};
const S = 'stroke="#3b3128" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"';
const ICON_GLYPH = {
  ingot: `<path d="M4 16 L7 10 H17 L20 16 Z" fill="#c9ccd3" ${S}/><path d="M7 10 L9 7 H19 L17 10" fill="#e4e6ea" ${S}/><path d="M17 10 L19 7 L21 13 L20 16" fill="#a3a7b0" ${S}/>`,
  ore: `<path d="M4 17 L6 9 L12 5 L19 8 L21 15 L14 20 Z" fill="#8d8478" ${S}/><circle cx="10" cy="11" r="1.6" fill="#e0a35a"/><circle cx="15" cy="14" r="1.3" fill="#e0a35a"/><circle cx="12" cy="16" r="1" fill="#e0a35a"/>`,
  hide: `<path d="M6 5 C9 7 15 7 18 5 L17 10 C19 13 19 16 17 19 C14 18 10 18 7 19 C5 16 5 13 7 10 Z" fill="#c8915a" ${S}/><path d="M9 11 C11 12 13 12 15 11" fill="none" stroke="#8a5a2e" stroke-width="1"/>`,
  log: `<path d="M5 9 H18 V17 H5 Z" fill="#a26c3a" ${S}/><ellipse cx="18" cy="13" rx="2.4" ry="4" fill="#e3b77c" ${S}/><ellipse cx="18" cy="13" rx="1" ry="1.8" fill="none" stroke="#a26c3a" stroke-width="0.9"/><ellipse cx="5" cy="13" rx="2.4" ry="4" fill="#8a5a2e" ${S}/>`,
  plank: `<path d="M3 15 L17 9 L21 11 L7 17 Z" fill="#e0b27a" ${S}/><path d="M3 15 V18 L7 20 V17" fill="#b8854c" ${S}/><path d="M7 17 V20 L21 14 V11" fill="#c99460" ${S}/><path d="M5 11 L16 6 L19 7.5 L8 12.5 Z" fill="#e7bf8c" ${S}/>`,
  cloth: `<path d="M4 8 H20 V18 H4 Z" fill="#f2efe6" ${S}/><path d="M4 8 C8 11 12 11 20 8" fill="none" ${S}/><path d="M8 13 H16 M8 15.5 H14" stroke="#c4b9a3" stroke-width="1"/>`,
  yarn: `<circle cx="12" cy="12" r="7" fill="#f4f1ea" ${S}/><path d="M6 10 C10 13 14 13 18 9 M6.5 14.5 C10 16 15 15 18.5 12.5 M10 5.5 C9 10 10 15 12 19" fill="none" stroke="#b5a990" stroke-width="1"/><path d="M18 17 C20 18 21 20 20 21" fill="none" ${S}/>`,
  flask: `<path d="M10 4 H14 V9 L19 18 C19.5 19.5 18.5 20 17 20 H7 C5.5 20 4.5 19.5 5 18 L10 9 Z" fill="#eef4f7" ${S}/><path d="M7.2 15 H16.8 L18.6 18.4 C18.8 19.2 18.3 19.4 17 19.4 H7 C5.7 19.4 5.2 19.2 5.4 18.4 Z" fill="#e8723c"/><path d="M9.5 4 H14.5" ${S}/>`,
  holy: `<path d="M10 3 H14 V6 C17 7 18 9 18 12 V19 C18 20 17 21 16 21 H8 C7 21 6 20 6 19 V12 C6 9 7 7 10 6 Z" fill="#cfe8fb" ${S}/><path d="M12 10 V17 M9.5 12.5 H14.5" stroke="#f5c542" stroke-width="2" stroke-linecap="round"/>`,
  potion: `<path d="M10 4 H14 V8 C17 9 19 11 19 14 C19 18 16 20 12 20 C8 20 5 18 5 14 C5 11 7 9 10 8 Z" fill="#f1eef5" ${S}/><path d="M5.6 14 C8 15.5 16 15.5 18.4 14 C18.2 17.5 15.5 19.4 12 19.4 C8.5 19.4 5.8 17.5 5.6 14 Z" fill="#e0475a"/>`,
  crystal: `<path d="M12 3 L18 10 L12 21 L6 10 Z" fill="#9fd8f5" ${S}/><path d="M6 10 H18 M12 3 L10 10 L12 21 L14 10 Z" fill="none" stroke="#3b3128" stroke-width="0.8"/>`,
  gem: `<path d="M7 5 H17 L21 10 L12 20 L3 10 Z" fill="#7bc4a6" ${S}/><path d="M3 10 H21 M9 5 L7.5 10 L12 20 L16.5 10 L15 5" fill="none" stroke="#3b3128" stroke-width="0.8"/>`,
  seal: `<circle cx="12" cy="12" r="8" fill="#f3d27a" ${S}/><path d="M12 6.5 L13.6 10.2 L17.5 10.5 L14.5 13 L15.4 16.8 L12 14.8 L8.6 16.8 L9.5 13 L6.5 10.5 L10.4 10.2 Z" fill="#fff6d8" stroke="#a9802c" stroke-width="0.9"/>`,
  rune: `<path d="M7 4 H17 L19 20 H5 Z" fill="#a5a9b8" ${S}/><path d="M12 7 V17 M9 9.5 L12 12 L15 9.5 M9.5 15 L12 13" fill="none" stroke="#5be0ff" stroke-width="1.6" stroke-linecap="round"/>`,
  scroll: `<path d="M7 5 H18 C19.5 5 19.5 8 18 8 V17 C18 19 16.5 20 15 20 H6 C4.5 20 4.5 17 6 17 H7 Z" fill="#f4e6c3" ${S}/><path d="M7 5 C5.5 5 5.5 8 7 8" fill="none" ${S}/><path d="M9.5 10 H15.5 M9.5 12.5 H15.5 M9.5 15 H13.5" stroke="#a48c5d" stroke-width="1"/>`,
  blueprint: `<path d="M4 6 H20 V19 H4 Z" fill="#4c7fc9" ${S}/><path d="M4 10 H20 M4 14.5 H20 M9 6 V19 M14.5 6 V19" stroke="#a9c6ef" stroke-width="0.7"/><path d="M8 16 L11 9 L16 12" fill="none" stroke="#fff" stroke-width="1.3"/>`,
  gear: `<path d="M12 3.5 L13.6 5.8 L16.4 5.2 L16.9 8 L19.5 9.2 L18.4 11.8 L19.9 14.2 L17.4 15.6 L17.2 18.5 L14.4 18.3 L12.8 20.6 L10.7 18.7 L7.9 19.4 L7.2 16.6 L4.6 15.4 L5.8 12.8 L4.4 10.3 L7 9 L7.4 6.1 L10.2 6.4 Z" fill="#b7bcc6" ${S}/><circle cx="12" cy="12.5" r="2.8" fill="#eef0f3" ${S}/>`,
  powder: `<path d="M8 8 C8 6 9 5 12 5 C15 5 16 6 16 8 L18 18 C18 19.5 16 20 12 20 C8 20 6 19.5 6 18 Z" fill="#d9c7a7" ${S}/><path d="M8.5 8 C10 9 14 9 15.5 8" fill="none" ${S}/><circle cx="10.5" cy="14" r="0.9" fill="#a08660"/><circle cx="13.5" cy="16" r="0.9" fill="#a08660"/><circle cx="13" cy="12" r="0.9" fill="#a08660"/>`,
  token: `<circle cx="12" cy="12" r="8" fill="#f0b8c4" ${S}/><path d="M12 16.5 C8 13.5 7.5 11 9 9.5 C10.3 8.3 11.6 9 12 10.2 C12.4 9 13.7 8.3 15 9.5 C16.5 11 16 13.5 12 16.5 Z" fill="#e0475a" stroke="#fff" stroke-width="0.8"/>`,
  paper: `<path d="M6 4 H15 L19 8 V20 H6 Z" fill="#fbfaf6" ${S}/><path d="M15 4 V8 H19" fill="#e2ddd0" ${S}/><path d="M8.5 11 H16.5 M8.5 13.5 H16.5 M8.5 16 H14" stroke="#b9b09d" stroke-width="1"/>`,
  bomb: `<circle cx="11" cy="14" r="6.5" fill="#4a4f5c" ${S}/><path d="M15 9 L17 7" ${S}/><path d="M17 7 C18 5.5 19.5 5.5 20 4" fill="none" stroke="#e8723c" stroke-width="1.4"/><circle cx="9" cy="12" r="1.4" fill="#7d8494"/>`,
  leaf: `<path d="M5 19 C5 10 10 5 19 5 C19 14 14 19 5 19 Z" fill="#7cc46a" ${S}/><path d="M5 19 L15 9" stroke="#3f7f33" stroke-width="1.2"/>`,
  bug: `<path d="M12 8 V18" ${S}/><path d="M12 11 C8 5 3 7 5 11 C6 13 9 13 12 12 Z M12 11 C16 5 21 7 19 11 C18 13 15 13 12 12 Z" fill="#f3c34f" ${S}/><path d="M12 13 C9 13 6 16 8 18 C9.5 19 11 17 12 14 Z M12 13 C15 13 18 16 16 18 C14.5 19 13 17 12 14 Z" fill="#f0a63a" ${S}/>`,
  gift: `<path d="M5 10 H19 V19 H5 Z" fill="#f08aa1" ${S}/><path d="M4 7.5 H20 V10.5 H4 Z" fill="#f6a8b9" ${S}/><path d="M12 7.5 V19" stroke="#fff3c4" stroke-width="2"/><path d="M12 7.5 C10 4 7 5 8.5 7.5 M12 7.5 C14 4 17 5 15.5 7.5" fill="none" ${S}/>`,
  bandage: `<path d="M4 12 C4 8 7 6 11 6 H17 V18 H11 C7 18 4 16 4 12 Z" fill="#f6f1e7" ${S}/><ellipse cx="17" cy="12" rx="3" ry="6" fill="#ebe3d3" ${S}/><circle cx="17" cy="12" r="1.3" fill="#c9bea8"/>`,
  food: `<path d="M4 12 H20 C20 16.5 16.5 19.5 12 19.5 C7.5 19.5 4 16.5 4 12 Z" fill="#f2f0ea" ${S}/><path d="M6 12 C7 9 9.5 8 12 9 C14 7.5 17 8.5 18 12" fill="#e7a35b" ${S}/><circle cx="10" cy="10.5" r="1" fill="#7cc46a"/>`,
};
function iconSvg(kind, tier = 1, size = 32) {
  const [bg, edge] = ICON_TIER[tier] || ICON_TIER[1];
  const g = ICON_GLYPH[kind] || ICON_GLYPH.food;
  return `<svg class="ico" viewBox="0 0 28 28" width="${size}" height="${size}" aria-hidden="true">` +
    `<rect x="0.75" y="0.75" width="26.5" height="26.5" rx="6" fill="${bg}" stroke="${edge}" stroke-width="1.5"/>` +
    `<g transform="translate(2 2)">${g}</g></svg>`;
}
