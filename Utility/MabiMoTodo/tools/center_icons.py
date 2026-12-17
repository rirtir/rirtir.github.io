# 品物アイコン（items/*.webp, 72px）の絵を真ん中に寄せる。
# 紺色の地（店・倉庫のマス）のアイコンだけ、絵のまとまりの外枠の中心がマスの中心に来るようにずらし、空いたところは地の色で埋める。
# 緑・青・紫の台に乗ったアイコンは台ごと写っているので触らない。何度かけても、ずれが1px以下ならそのまま。
# 使い方: python tools/center_icons.py [items フォルダ]   （ずらしたら shop.js の ICON_VER を上げる）
import sys, os, glob
import numpy as np
from PIL import Image
from scipy import ndimage

SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "items")
moved = 0
for f in sorted(glob.glob(os.path.join(SRC, "*.webp"))):
    im = Image.open(f).convert("RGB")
    a = np.asarray(im).astype(float)
    H, W, _ = a.shape
    border = np.concatenate([a[:2].reshape(-1, 3), a[-2:].reshape(-1, 3), a[:, :2].reshape(-1, 3), a[:, -2:].reshape(-1, 3)])
    mx, mn = border.max(1), border.min(1)
    if ((((mx - mn) / np.maximum(mx, 1)) > 0.4) & (mx > 70)).mean() > 0.3:
        continue  # 色付きの台
    bg = np.median(border, 0)
    m = np.sqrt(((a - bg) ** 2).sum(2)) > 55
    hi, lo = a.max(2), a.min(2)
    white = (lo > 205) & ((hi - lo) < 25)
    y0 = int(H * 0.7)
    m[y0:][white[y0:]] = False  # 下の白い数字（個数）は数えない
    m = ndimage.binary_opening(m, iterations=1)
    lab, k = ndimage.label(m)
    if not k:
        continue
    sizes = ndimage.sum(m, lab, range(1, k + 1))
    keep = np.isin(lab, [i + 1 for i, z in enumerate(sizes) if z >= 0.25 * sizes.max()])
    ys, xs = np.nonzero(keep)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    lim = W * 10 / 72
    dx = int(round(np.clip((W - 1) / 2 - cx, -lim, lim)))
    dy = int(round(np.clip((H - 1) / 2 - cy, -lim, lim)))
    dx = 0 if abs(dx) <= 1 else dx
    dy = 0 if abs(dy) <= 1 else dy
    if not dx and not dy:
        continue
    out = Image.new("RGB", im.size, tuple(int(z) for z in bg))
    out.paste(im, (dx, dy))
    out.save(f, quality=90)
    moved += 1
print("ずらした:", moved)
