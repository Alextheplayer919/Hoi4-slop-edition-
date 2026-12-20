"""Natural Earth admin-1 + populated places -> www/data/{meta.json,rings.bin}
usage: build_map.py <adm1 shp base> <places shp base> <out dir>
Every province is kept (no merging). Coordinates are Mercator pixels on a W-wide grid,
rounded to ints so shared borders stay identical on both sides."""
import sys, os, json, math, struct, unicodedata
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shp import dbf, shp
W = 7200; LAT0, LAT1 = -56.0, 80.0
def my(lat): return math.log(math.tan(math.pi/4 + math.radians(max(LAT0, min(LAT1, lat)))/2))
Y1, Y0 = my(LAT1), my(LAT0); H = round(W*(Y1-Y0)/(2*math.pi))
def proj(lon, lat): return (round((lon+180)/360*W), round((Y1-my(lat))/(Y1-Y0)*H))

G = {}
def grp(tag, codes):
    for c in codes.split(): G[c] = tag
grp('GBR','GBR IND PAK BGD LKA MMR MYS SGP BRN KEN UGA TZA ZMB MWI ZWE BWA LSO SWZ GHA NGA SLE GMB SDN SSD CYP MLT PSE ISR JOR KWT QAT ARE BHR HKG')
grp('FRA','FRA DZA TUN MAR SYR LBN MLI MRT SEN NER TCD CIV BFA GIN BEN TGO CMR GAB COG CAF DJI MDG VNM LAO KHM COM')
grp('BEL','BEL COD RWA BDI'); grp('NLD','NLD IDN SUR'); grp('PRT','PRT AGO MOZ GNB CPV TLS STP')
grp('ESP','ESP GNQ ESH'); grp('ITA','ITA LBY ERI SOM'); grp('JPN','JPN KOR PRK TWN')
grp('RUS','RUS ARM AZE GEO KAZ UZB TKM TJK KGZ'); grp('CZE','CZE SVK'); grp('SRB','SRB HRV SVN BIH MNE MKD KOS')
grp('DNK','DNK GRL FRO'); grp('USA','USA PHL PRI'); grp('ZAF','ZAF NAM')
def norm(s): return unicodedata.normalize('NFKD', s).encode('ascii','ignore').decode().lower()
def owner(a3, name, lon, lat):
    n = norm(name)
    if a3 == 'BLR': return 'POL' if lon < 27.5 else 'RUS'
    if a3 == 'UKR':
        if any(k in n for k in ('lviv','volyn','rivn','ternop','ivano')): return 'POL'
        if 'zakarp' in n: return 'CZE'
        if 'chernivt' in n or 'chernivets' in n: return 'ROU'
        return 'RUS'
    if a3 == 'MDA': return 'RUS' if lon > 29.6 else 'ROU'
    if a3 == 'LTU' and 'vilni' in n: return 'POL'
    if a3 == 'POL' and any(k in n for k in ('dolno','opol','lubus','zachod','warmi')): return 'DEU'
    if a3 == 'RUS' and 'kaliningrad' in n: return 'DEU'
    if a3 == 'CHN':
        if any(k in n for k in ('liaoning','jilin','heilongjiang')): return 'MAN'
        if 'xizang' in n or 'tibet' in n: return 'TIB'
    if a3 == 'GRC' and lon > 26 and lat < 37.3: return 'ITA'
    return G.get(a3, a3)

def clean(r):
    for k in r: r[k] = r[k].replace('\x00', '').strip()
    return r
def simplify(ring):
    out = []
    for p in ring:
        if not out or p != out[-1]: out.append(p)
    if len(out) > 1 and out[0] == out[-1]: out.pop()
    res = []
    for k, p in enumerate(out):  # drop exactly-collinear vertices only, so shared borders stay identical
        a, b = out[k-1], out[(k+1) % len(out)]
        if len(out) > 3 and (p[0]-a[0])*(b[1]-p[1]) == (p[1]-a[1])*(b[0]-p[0]): continue
        res.append(p)
    return res
def area(r): return abs(sum(r[i][0]*r[(i+1) % len(r)][1]-r[(i+1) % len(r)][0]*r[i][1] for i in range(len(r))))/2

rows = [clean(r) for r in dbf(sys.argv[1]+'.dbf')]; geo = shp(sys.argv[1]+'.shp')
provs, rings_out, owners = [], [], {}
for r, g in zip(rows, geo):
    rs = []
    for ring in g:
        if len(ring) < 3 or max(p[1] for p in ring) < LAT0: continue
        s = simplify([proj(x, y) for x, y in ring])
        if len(s) >= 3 and area(s) > 0: rs.append(s)
    if not rs: continue
    big = max(rs, key=area); rs = [x for x in rs if x is big or area(x) >= 0.4]
    lon, lat = float(r['longitude'] or 0), float(r['latitude'] or 0)
    own = owner(r['adm0_a3'], r['name'], lon, lat)
    provs.append({'n': r['name'], 'o': own, 'a': r['adm0_a3'], 't': r['type_en'], 'c': list(proj(lon, lat))})
    rings_out.append(rs); owners.setdefault(own, r['admin'])

NAMES = {'RUS':'Soviet Union','SRB':'Yugoslavia','CZE':'Czechoslovakia','MAN':'Manchukuo','GBR':'United Kingdom','DEU':'Germany',
         'TIB':'Tibet','CHN':'China','JPN':'Japan','USA':'United States','ITA':'Italy','FRA':'France','POL':'Poland','AUT':'Austria',
         'ROU':'Romania','ZAF':'South Africa','IRN':'Persia','THA':'Siam','TUR':'Turkey','DNK':'Denmark','NLD':'Netherlands',
         'PRT':'Portugal','ESP':'Spain','BEL':'Belgium','EGY':'Egypt','ETH':'Ethiopia','MNG':'Mongolia'}
places = [clean(r) for r in dbf(sys.argv[2]+'.dbf')]
cities, caps = [], {}
for p in places:
    lat, lon = float(p['LATITUDE']), float(p['LONGITUDE']); pop = int(float(p['POP_MAX'] or 0))
    cap = p['ADM0CAP'].startswith('1')
    if lat < LAT0 or lat > LAT1: continue
    x, y = proj(lon, lat)
    if cap: caps.setdefault(p['ADM0_A3'], [x, y, p['NAME']])
    if cap or pop >= 1500000: cities.append([p['NAME'], x, y, pop, 1 if cap else 0])
meta = {'w': W, 'h': H, 'provs': provs, 'cities': cities,
        'owners': {t: {'name': NAMES.get(t, n), 'cap': caps.get(t) if t not in ('MAN', 'TIB') else None} for t, n in owners.items()}}
os.makedirs(sys.argv[3], exist_ok=True)
json.dump(meta, open(os.path.join(sys.argv[3], 'meta.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
buf = [len(provs)]
for rs in rings_out:
    buf.append(len(rs))
    for s in rs:
        buf.append(len(s))
        for p in s: buf.extend(p)
open(os.path.join(sys.argv[3], 'rings.bin'), 'wb').write(struct.pack('<%di' % len(buf), *buf))
print('provinces', len(provs), 'owners', len(owners), 'grid', W, H, 'cities', len(cities))
