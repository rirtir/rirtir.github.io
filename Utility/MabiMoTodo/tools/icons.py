import json,re,cv2,numpy as np,os,sys,collections
S=sys.argv[1]
COLX=[1643,1862,2081,2300]
FIX={'パイオリン':'バイオリン','キャベッ':'キャベツ','密蝋':'蜜蝋','工ンドウ豆':'エンドウ豆','楽贈':'楽譜'}
def clean(t):
    t=re.sub(r'^[0-9④QＱ@◎・]+(?=\D)','',t)
    for a,b in FIX.items(): t=t.replace(a,b)
    return t
crops=collections.defaultdict(list)
for l in open(S+'/ocr_all.jsonl',encoding='utf-8-sig'):
    r=json.loads(l); p=r['f']['value'] if isinstance(r['f'],dict) else r['f']
    L=r['lines'] if isinstance(r['lines'],list) else [r['lines']]
    im=None
    for c in L:
        if not re.match(r'購入\d+/\d+',c['t']): continue
        x,y,x2,y2=c['b']; xc=(x+x2)/2
        ci=min(range(4),key=lambda i:abs(COLX[i]+87-xc))
        if abs(COLX[ci]+87-xc)>40: continue
        # name: line in same column 170-260 above count
        nm=[q for q in L if abs((q['b'][0]+q['b'][2])/2-xc)<80 and 150<y-q['b'][1]<260 and re.search(r'[ァ-ヶ一-龠]',q['t'])]
        if not nm: continue
        nm=sorted(nm,key=lambda q:q['b'][1])
        name=clean(''.join(q['t'] for q in nm))
        cy=y-85; cx=COLX[ci]+87
        if cy-62<330 or cy+62>1300: continue
        if im is None: im=cv2.imread(p)
        crops[name].append(im[cy-62:cy+62,cx-62:cx+62].copy())
names=[n for n in crops if len(crops[n])>=1]
os.makedirs(S+'/icons',exist_ok=True)
tiles=[];meta=[]
for i,n in enumerate(names):
    cs=crops[n]; br=np.array([c.mean() for c in cs]); keep=[c for c,b in zip(cs,br) if b>=np.percentile(br,40)]
    med=np.median(np.stack(keep),0).astype(np.uint8)
    cv2.imwrite(f"{S}/icons/{i:02d}.png",med); tiles.append(cv2.resize(med,(96,96))); meta.append((i,n,len(cs)))
json.dump([m[1] for m in meta],open(S+'/icon_names.json','w',encoding='utf-8'),ensure_ascii=False)
while len(tiles)%10: tiles.append(np.zeros((96,96,3),np.uint8))
cv2.imwrite(S+'/v8.jpg',np.vstack([np.hstack(tiles[i:i+10]) for i in range(0,len(tiles),10)]))
for m in meta: print(*m)
