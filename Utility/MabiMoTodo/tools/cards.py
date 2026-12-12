import json,re,cv2,numpy as np,os,sys,collections
S=sys.argv[1]
rows=[json.loads(l) for l in open(S+'/ocr_all.jsonl',encoding='utf-8-sig') if l.strip()]
COLX=[1643,1862,2081,2300]
def col(x):
    for i,c in enumerate(COLX):
        if abs(x-c)<45: return i
def colc(xc):
    for i,c in enumerate(COLX):
        if c<=xc<=c+200: return i
def clean_name(t): return re.sub(r'^[0-9④QＱ@◎・]+(?=\D)','',t).strip('⑥()（）')
frames=[]
for r in rows:
    f=r['f']['value'] if isinstance(r['f'],dict) else r['f']
    b=os.path.basename(f)
    t=(int(b[1:5])-1)/2 if re.match(r'f\d{4}\.',b) else int(b[1:4])+int(b[5:8])/2  # f0001.jpg は全編を2fpsで抜いたもの
    im=cv2.imread(f); L=r['lines']
    if isinstance(L,dict): L=[L]
    title=''.join(l['t'] for l in L if l['b'][1]<100 and l['b'][0]<900)
    act=None
    for l in L:
        x,y,x2,y2=l['b']
        if 190<y<255 and x>1600:
            v=im[(y+y2)//2-2:(y+y2)//2+3, max(x-16,0):x-10].mean()
            if v>200: act=clean_name(l['t'])
    rest=next((l['t'] for l in L if '再入荷' in l['t']),None)
    cards=[]
    for l in L:
        x,y,x2,y2=l['b']; tx=l['t']
        m=re.search(r'([\d,]{1,9})$',tx)
        if col(x) is not None and m and y>330 and (y2-y)>18 and not re.search('/',tx) and len(tx)-len(m.group(1))<=2:
            c=col(x); num=m.group(1)
            if len(tx)>len(num) or True:
                # icon colour left of digits
                ic=im[(y+y2)//2-6:(y+y2)//2+6, x:x+22].reshape(-1,3).mean(0).astype(int).tolist()
            names=[q for q in L if colc((q['b'][0]+q['b'][2])/2)==c and -300<q['b'][1]-y<-235]
            cnts=[q for q in L if colc((q['b'][0]+q['b'][2])/2)==c and -100<q['b'][1]-y<-40]
            nm=clean_name(names[0]['t']) if names else None
            ct=cnts[0]['t'] if cnts else None
            cards.append(dict(name=nm,cnt=ct,price=num.lstrip('0') or '0',icon=ic,y=y))
    frames.append(dict(t=t,title=title,act=act,rest=rest,cards=cards))
json.dump(frames,open(S+'/cards.json','w',encoding='utf-8'),ensure_ascii=False)
for fr in frames:
    if fr['act'] and fr['cards']:
        print(f"{fr['t']:6.1f} {fr['title'][:10]} [{fr['act']}] {fr['rest']} :: "+' | '.join(f"{c['name']} {c['cnt']} {c['price']}" for c in fr['cards']))
