import json,re,sys,collections
S=sys.argv[1]
fr=json.load(open(S+'/cards.json',encoding='utf-8'))
FIX={'パイオリン':'バイオリン','楽贈':'楽譜','工':'エ','ハル':'バル','パル':'バル','座標変換機':'座標変換機'}
def fx(s):
    if not s: return s
    for a,b in FIX.items(): s=s.replace(a,b)
    return s
agg=collections.OrderedDict()
for f in fr:
    if not f['act'] or not f['cards']: continue
    shop=fx(f['title']); tab=f['act']
    if tab=='備材料': tab='設備材料'
    key=(shop,tab); g=agg.setdefault(key,dict(rest=collections.Counter(),items=collections.OrderedDict(),t=f['t']))
    if f['rest']: g['rest'][re.sub(r'^[・①0]','',f['rest']).replace('問','間')]+=1
    for c in f['cards']:
        n=fx(c['name'])
        if not n or not re.search(r'[ぁ-んァ-ヶ一-龠]',n): continue
        it=g['items'].setdefault(n,dict(obs=collections.Counter(),price=collections.Counter(),icon=c['icon']))
        it['price'][c['price']]+=1
        it['obs'][c['cnt'] or '-']+=1
for (shop,tab),g in agg.items():
    print(f"\n## {shop} [{tab}] t={g['t']} rest={dict(g['rest'])}")
    for n,it in g['items'].items():
        print(f"  {n:16s} price={it['price'].most_common(2)} cnt={dict(it['obs'])} icon={it['icon']}")
