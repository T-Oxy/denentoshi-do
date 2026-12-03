"""Build the published station samples from MLIT and GSI open data."""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from statistics import quantiles
from tempfile import NamedTemporaryFile
from threading import Lock
from urllib.error import HTTPError
from urllib.request import urlopen
from zipfile import ZipFile
import argparse
import json
import math
import re
import struct

from PIL import Image
from osgeo import ogr

parser = argparse.ArgumentParser()
parser.add_argument('--cache', type=Path, required=True)
parser.add_argument('--date', required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
args.cache.mkdir(parents=True, exist_ok=True)
host = 'https://nlftp.mlit.go.jp/ksj/gml'
rail_url = host + '/data/S12/S12-25/S12-25_GML.zip'
land_url = host + '/data/L03-b-u/L03-b-u-21/L03-b-u-21_{}-jgd2011_GML.zip'
gsi = 'https://maps.gsi.go.jp/development/demtile.html'
stations = '渋谷 池尻大橋 三軒茶屋 駒沢大学 桜新町 用賀 二子玉川 二子新地 高津 溝の口 梶が谷 宮崎台 宮前平 鷺沼 たまプラーザ あざみ野 江田 市が尾 藤が丘 青葉台 田奈 長津田 つくし野 すずかけ台 南町田グランベリーパーク つきみ野 中央林間'.split()
criteria = json.loads((root / 'data/criteria.json').read_text())
ids = [key for group in criteria['groups'] for key, _ in group['metrics']]

def download(url, name):
    path = args.cache / name
    if not path.exists():
        for attempt in range(3):
            try:
                with urlopen(url, timeout=20) as response:
                    raw = response.read()
                with NamedTemporaryFile(dir=args.cache, delete=False) as staged:
                    staged.write(raw)
                Path(staged.name).replace(path)
                break
            except HTTPError as error:
                if error.code in (403, 404) or attempt == 2:
                    raise
            except OSError:
                if attempt == 2:
                    raise
    return path

with ZipFile(download(rail_url, 'rail.zip')) as archive:
    rows = json.load(archive.open('S12-25_GML/UTF-8/S12-25_NumberOfPassengers.geojson'))['features']
by_group = defaultdict(list)
for row in rows:
    row['p'] = row.pop('properties')
    by_group[row['p']['S12_001g']].append(row)

def locate(name, operator, route=None):
    candidates = [r for r in rows if r['p']['S12_001'] == name and r['p']['S12_002'] == operator
                  and (route is None or r['p']['S12_003'] == route)]
    valid = [r for r in candidates if r['p']['S12_059'] == 1 and (r['p']['S12_061'] or 0) > 0]
    return max(valid or candidates, key=lambda r: r['p']['S12_061'] or 0)

def mesh_code(i, j):
    lat, a = divmod(i, 800)
    lon, b = divmod(j, 800)
    return f'{lat:02}{lon:02}{a//100}{b//100}{a//10%10}{b//10%10}{a%10}{b%10}'

def circles(lat, lon, radius):
    lat_scale = 111195
    lon_scale = lat_scale * math.cos(math.radians(lat))
    i0, j0 = math.floor(lat * 1200), math.floor((lon - 100) * 800)
    di, dj = math.ceil(radius / lat_scale * 1200), math.ceil(radius / lon_scale * 800)
    for i in range(i0-di, i0+di+1):
        for j in range(j0-dj, j0+dj+1):
            if math.hypot(((i+.5)/1200-lat)*lat_scale, (100+(j+.5)/800-lon)*lon_scale) <= radius:
                yield mesh_code(i, j)

def read_land(item):
    mesh, codes = item
    try:
        with ZipFile(download(land_url.format(mesh), mesh + '.zip')) as archive:
            dbf = archive.read(next(n for n in archive.namelist() if n.endswith('.dbf')))
        rows_count, offset, width = struct.unpack_from('<IHH', dbf, 4)
        key_length, value_length = dbf[48], dbf[80]
        if (key_length, value_length) != (10, 4):
            raise ValueError('Unexpected DBF fields')
        wanted = {code.encode() for code in codes}
        return {
            dbf[i+1:i+11].decode(): dbf[i+11:i+15].decode()
            for i in range(offset, offset+width*rows_count, width)
            if dbf[i:i+1] == b' ' and dbf[i+1:i+11] in wanted
        }
    except (OSError, ValueError) as error:
        print(f'Land mesh {mesh}: {error}', flush=True)
        return {}

tile_locks = [Lock() for _ in range(128)]
def tile(x, y):
    with tile_locks[hash((x,y)) % len(tile_locks)]:
        return load_tile(x,y)

@lru_cache(maxsize=512)
def load_tile(x, y):
    try:
        pathname = download(f'https://cyberjapandata.gsi.go.jp/xyz/dem_png/14/{x}/{y}.png', f'dem-{x}-{y}.png')
        return Image.open(BytesIO(pathname.read_bytes())).convert('RGB')
    except OSError:
        return None

def relief(lat, lon):
    heights = []
    expected = 0
    for north in range(-1000, 1001, 100):
        for east in range(-1000, 1001, 100):
            if math.hypot(east, north) > 1000:
                continue
            expected += 1
            t = math.radians(lat + north / 111195)
            l = lon + east / (111195 * math.cos(math.radians(lat)))
            world = 256 * 2**14
            x = int((l+180)/360*world)
            y = int((1-math.asinh(math.tan(t))/math.pi)/2*world)
            img = tile(x//256, y//256)
            if img is None:
                continue
            r, g, b = img.getpixel((x%256,y%256))
            number = r*65536+g*256+b
            if number != 2**23:
                heights.append((number if number < 2**23 else number-2**24)/100)
    if len(heights) / expected < .9:
        return None
    cuts = quantiles(heights, n=20, method='inclusive')
    return round(cuts[-1]-cuts[0], 2), len(heights), expected

def prepare(pref, name, operator, code=None):
    row = locate(name, operator, '田園都市線' if code else None)
    p = row['p']
    xy = row['geometry']['coordinates']
    lon, lat = (round(sum(c[k] for c in xy)/len(xy), 6) for k in range(2))
    return dict(id=('tokyu-'+code.lower()) if code else 's12-'+p['S12_001g'], name=name, prefecture=pref,
                operator=operator, line=p['S12_003'], code=code, lat=lat, lon=lon,
                group=p['S12_001g'], meshes={r:list(circles(lat,lon,r)) for r in (500,1000)})

base = [prepare('東京都' if i<=7 or 23<=i<=25 else '神奈川県', name, '東急電鉄', f'DT{i:02}')
        for i,name in enumerate(stations, 1)]
n02_url = host + '/data/N02/N02-25/N02-25_GML.zip'
boundaries = []
for code, prefecture in [('13', '東京都'), ('14', '神奈川県')]:
    boundary_url = host + f'/data/N03/N03-2026/N03-20260101_{code}_GML.zip'
    with ZipFile(download(boundary_url, f'n03-{code}.zip')) as archive:
        features = json.load(archive.open(f'N03-20260101_{code}.geojson'))['features']
    for feature in features:
        geometry = ogr.CreateGeometryFromJson(json.dumps(feature['geometry']))
        boundaries.append((geometry.GetEnvelope(), geometry, prefecture))

def jurisdiction(lon, lat):
    point = ogr.Geometry(ogr.wkbPoint)
    point.AddPoint_2D(lon, lat)
    for (west, east, south, north), shape, pref in boundaries:
        if west <= lon <= east and south <= lat <= north and shape.Intersects(point):
            return pref
    return None

with ZipFile(download(n02_url, 'n02.zip')) as archive:
    inventory = json.load(archive.open('N02-25_GML/UTF-8/N02-25_Station.geojson'))['features']
base_groups = {s['group']:s for s in base}
catalog = defaultdict(list)
for feature in inventory:
    coords = feature['geometry']['coordinates']
    lon, lat = (sum(c[k] for c in coords)/len(coords) for k in range(2))
    if not (138.7 <= lon <= 140.1 and 35.1 <= lat <= 36):
        continue
    prefecture = jurisdiction(lon, lat)
    if prefecture:
        p = feature['properties']
        catalog[p['N02_005g']].append((p, prefecture, lon, lat))
sample = []
for group, options in sorted(catalog.items()):
    if group in base_groups:
        station = base_groups[group]
        assert jurisdiction(station['lon'], station['lat']) == station['prefecture'], station
        continue
    p, pref, lon, lat = min(options, key=lambda item: (item[0]['N02_005c'] != group, item[0]['N02_005c']))
    sample.append(dict(id='n02-'+group, name=p['N02_005'], prefecture=pref, operator=p['N02_004'],
                       line=p['N02_003'], code=None, lat=round(lat,6), lon=round(lon,6), group=group,
                       meshes={r:list(circles(lat,lon,r)) for r in (500,1000)}))
for group, options in catalog.items():
    names = {p['N02_005'] for p, *_ in options}
    historical_names = {r['p']['S12_001'] for r in by_group[group]}
    if not names.intersection(historical_names):
        by_group[group] = []
print('Catalog:', len(catalog), 'matched ridership groups:', sum(bool(by_group[g]) for g in catalog), flush=True)
needed = defaultdict(set)
for station in base+sample:
    for code in station['meshes'][1000]+station['meshes'][500]:
        needed[code[:4]].add(code)
assets = {}
with ThreadPoolExecutor(max_workers=10) as pool:
    for records in pool.map(read_land, needed.items()):
        assets.update(records)

def build(station):
    metrics = dict.fromkeys(ids)
    def record(key, score, reason, url, confidence='medium'):
        metrics[key] = dict(value=round(min(100,max(0,score)),1), evidence=reason,
                            urls=[url], date=args.date, confidence=confidence)

    groups = {500: [('height', {'0701'}, .65, '高層建物')],
              1000: [('scale', {'0701','0702','0703','0704'}, .85, '建物用地'),
                     ('housing', {'0703','0704'}, .75, '低層居住系建物'),
                     ('green', {'0500','1003'}, .45, '森林・公園緑地')]}
    for radius, choices in groups.items():
        meshes = station['meshes'][radius]
        observed = Counter(assets[m] for m in meshes if m in assets and assets[m] not in ('1600','9999','0000',''))
        count = sum(observed.values())
        if count / len(meshes) < .9:
            continue
        url = 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-L03-b-u-2021.html'
        for key,codes,maximum,label in choices:
            hits = sum(observed[c] for c in codes)
            record(key,100*hits/count/maximum,
                   f'2021年度・半径{radius:,}m。{label} {hits}/{count}区画（対象{len(meshes)}区画）。',url,
                   'medium' if key in ('housing','scale') else 'high')

    terrain = relief(station['lat'],station['lon'])
    if terrain:
        delta, count, total = terrain
        record('relief',delta*100/90,f'半径1kmの標高差（P95−P05）{delta:.1f}m。有効{count}/{total}点。',gsi,'high')
    valid = [r['p'] for r in by_group[station['group']]
             if r['p']['S12_058'] == 1 and r['p']['S12_059'] == 1 and (r['p']['S12_061'] or 0) > 0
             and '乗車人員数' not in (r['p']['S12_060'] or '')]
    if valid:
        p = max(valid,key=lambda p:p['S12_061'])
        count = p['S12_061']
        record('activity',100*(math.log10(count)-3)/3,
               f'2024年度・駅グループ内の最大掲載値 {count:,}人/日（{p["S12_002"]} {p["S12_003"]}）。鉄道利用の代理指標。',rail_url,'medium')
    high = sorted(((m['value'], key) for key,m in metrics.items() if m),reverse=True)
    phrases = {'scale':'建物用地が広がる駅前','housing':'低層住宅の広がりが目立つ','height':'高い建物が目立つ街並み',
               'green':'森林や公園のまとまりが目立つ','relief':'坂のある地形が特徴','activity':'鉄道利用が多い駅'}
    station['comment'] = phrases[high[0][1]] if high else '調査中'
    station['metrics'] = metrics
    station['locationSource'] = n02_url if station['code'] is None else rail_url
    del station['meshes']
    print(station['name'], [m for m in metrics if metrics[m]], flush=True)
    return station

with ThreadPoolExecutor(max_workers=28) as pool:
    rated = list(pool.map(build, base+sample))
for filename, items in [('denentoshi.json', rated[:27]), ('national.json', rated[27:])]:
    out = dict(criteriaVersion=criteria['version'], dataset='research', updatedOn=args.date, stations=items)
    (root/'data'/filename).write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
