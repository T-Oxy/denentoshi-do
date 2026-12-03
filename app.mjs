import {compare, ranked, pilotKeys} from './model.mjs';

const byId = id => document.getElementById(id);
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const percent = score => score === null ? '—' : score.toFixed(1) + '%';
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c => String.fromCharCode(c.charCodeAt(0)-96));
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const japaneseDate = iso => {
  const [year,month,day] = iso.split('-').map(Number);
  return `${year}年${month}月${day}日`;
};
const label = station => station.name + '駅';
const context = station => [station.prefecture, station.operator, station.line].join(' · ');

async function load() {
  const files = ['criteria','denentoshi','national'];
  const [criteria, baseData, nationalData] = await Promise.all(files.map(async file => {
    const res = await fetch('./data/' + file + '.json');
    if (!res.ok) throw Error(file + ' ' + res.status);
    return res.json();
  }));
  if ([baseData,nationalData].some(d => d.criteriaVersion !== criteria.version || d.dataset !== 'research' || !isoDate.test(d.updatedOn))) {
    throw Error('Dataset version mismatch');
  }
  const baseline = baseData.stations, national = nationalData.stations;
  const all = [...national,...baseline], stations = new Map(all.map(s => [s.id,s]));
  const groups = criteria.groups, metrics = groups.flatMap(g => g.metrics);
  const weights = Object.fromEntries(groups.map(group => [group.id, 5]));
  const query = byId('query'), target = byId('target'), base = byId('base');
  const paintOptions = (select, items, text) => select.replaceChildren(...items.map(s => new Option(text(s),s.id)));

  paintOptions(base, baseline, s => s.code + ' ' + label(s));
  base.value = 'tokyu-dt20';
  byId('count').textContent = `登録 ${all.length}駅 · 基準 ${baseline.length}駅`;
  const updatedOn = [baseData.updatedOn,nationalData.updatedOn].sort().at(-1);
  byId('data-date').dateTime = updatedOn;
  byId('data-date').textContent = japaneseDate(updatedOn);
  byId('source-periods').textContent = `駅台帳 2025年版 ／ 土地利用 ${criteria.sourcePeriods.scale} ／ 駅別乗降客数 ${criteria.sourcePeriods.activity}`;
  byId('line-map').innerHTML = lineMap(baseline);
  let preferred = national.find(s => s.name === 'センター南')?.id ?? all[0].id;

  function match() {
    const typed = normalize(query.value).trim().split(/\s+/).filter(Boolean);
    const items = all.filter(s => typed.every(token => normalize([label(s),context(s),s.code].join(' ')).includes(token)));
    paintOptions(target,items,s => label(s) + ' ／ ' + s.prefecture + '・' + s.line);
    target.disabled = !items.length;
    target.value = items.some(s => s.id === preferred) ? preferred : (items[0]?.id ?? '');
    byId('matches').textContent = items.length ? `${items.length}駅` : '登録駅に該当する候補がありません。';
  }

  byId('weights').innerHTML = groups.map(g => {
    const available = g.metrics.filter(([key]) => pilotKeys.has(key)).length;
    return `<div class="weight"><label for="w-${g.id}">${g.label}<output id="o-${g.id}">5</output></label>
      <input id="w-${g.id}" type="range" min="0" max="10" value="5" ${available ? '' : 'disabled'} aria-describedby="a-${g.id}">
      <small id="a-${g.id}" class="muted">${available ? available + ' / 3 指標' : '調査待ち'}</small></div>`;
  }).join('');
  for (const g of groups) byId('w-'+g.id).addEventListener('input',event => {
    weights[g.id] = Number(event.target.value);
    byId('o-'+g.id).value = String(weights[g.id]);
    render();
  });
  byId('reset').addEventListener('click',() => {
    for (const g of groups) {
      weights[g.id] = 5;
      byId('w-'+g.id).value = byId('o-'+g.id).value = '5';
    }
    render();
  });
  query.addEventListener('input',() => {match(); render();});
  target.addEventListener('change',() => {preferred = target.value; render(true);});
  base.addEventListener('change',() => render(true));
  byId('ranking').addEventListener('click',event => {
    const button = event.target.closest('button[data-id]');
    if (!button) return;
    base.value = button.dataset.id;
    render(true);
    byId('ranking').querySelector('[aria-current=true]')?.focus();
  });
  byId('reverse').addEventListener('click',event => {
    const button = event.target.closest('button[data-id]');
    if (!button) return;
    preferred = button.dataset.id;
    query.value = '';
    match();
    render(true);
    byId('reverse').querySelector('[aria-current=true]')?.focus();
  });

  let previousEvidence = '';
  function render(announce = false) {
    const a = stations.get(target.value), b = stations.get(base.value);
    const result = a ? compare(a,b,groups,weights) : {score:null,pairs:[],coverage:0};
    const forward = a ? ranked(a,baseline,groups,weights) : [];
    const top = forward.find(item => item.station.id !== a.id && item.score !== null);
    byId('result-title').textContent = a ? label(a) + 'の ' + label(b) + '度' : '比較する駅を選択';
    byId('score').textContent = percent(result.score);
    byId('score-unit').textContent = result.score === null ? '算出なし' : '類似度';
    byId('gauge').style.setProperty('--percent', (result.score ?? 0) + '%');
    byId('coverage').textContent = result.pairs.length
      ? `採用 ${result.pairs.length} / 15 指標 · カバー率 ${Math.round(result.coverage*100)}%${result.score === null ? '（算出には80%以上が必要）' : ''}`
      : (a ? '重みと評価済みの指標を確認してください。' : '');
    byId('comment').textContent = a?.comment ?? '';
    byId('best').textContent = top ? `最も似ている別の駅 · ${label(top.station)} ${percent(top.score)}` : '最も似ている駅 · 算出なし';
    byId('ranking').innerHTML = rankMarkup(forward,b.id);
    byId('reverse').innerHTML = rankMarkup(ranked(b,national,groups,weights),a?.id);
    byId('reverse-title').textContent = label(b) + 'に似ている東京・神奈川の駅';
    byId('legend').innerHTML = a ? `<span>${escape(label(a))}</span><span>${escape(label(b))}</span>` : '';
    const axes = metrics.filter(([key]) => pilotKeys.has(key));
    byId('radar').innerHTML = a ? radar(axes,a,b) : '';
    const sorted = [...result.pairs].sort((x,y) => x.diff-y.diff);
    const close = sorted.filter(p => p.diff <= 10).slice(0,2);
    const far = sorted.filter(p => p.diff >= 15).reverse().slice(0,2);
    byId('differences').innerHTML = a
      ? difference('似ている点',close,a,b) + difference('異なる点',far,a,b) : '';
    const evidenceKey = (a?.id ?? '') + ':' + b.id;
    if (previousEvidence !== evidenceKey) {
      byId('evidence').innerHTML = (a && a.id !== b.id ? evidence(a,metrics,criteria.sourcePeriods) : '') + evidence(b,metrics,criteria.sourcePeriods);
      previousEvidence = evidenceKey;
    }
    if (announce) byId('load').textContent = byId('result-title').textContent + ' ' + percent(result.score);
  }
  match();
  render();
  byId('load').classList.add('visually-hidden');
  byId('load').textContent = '';
  byId('content').hidden = false;
}

function rankMarkup(items, activeId) {
  return items.map(({station,score},index) => `<li><button type="button" data-id="${escape(station.id)}" aria-current="${station.id === activeId}">
    <span class="muted">${score === null ? '–' : index+1}</span><span><b>${escape(label(station))}</b>
    <span class="meta"> ${escape(station.code || station.prefecture + '・' + station.line)}</span>
    <span class="bar" aria-hidden="true"><i style="width:${score ?? 0}%"></i></span></span><strong>${percent(score)}</strong>
  </button></li>`).join('');
}

function evidence(station, metrics, sourcePeriods) {
  return `<details><summary>${escape(label(station))} · ${escape(station.prefecture)}</summary><ul>` +
    metrics.map(([key,name]) => {
      const entry = station.metrics[key];
      if (!entry) return `<li><strong>${name}</strong> <span class="muted">未評価</span></li>`;
      const links = entry.urls.filter(url => url.startsWith('https://')).map((url,i) =>
        `<a href="${escape(url)}" target="_blank" rel="noopener">参照 ${i+1}</a>`).join(' ');
      return `<li><strong>${name} ${entry.value}</strong><p>${escape(entry.evidence)}</p>
        <p class="small muted">出典時点 ${escape(sourcePeriods[key] ?? "個別の根拠を参照")} · 調査日 <time datetime="${escape(entry.date)}">${escape(japaneseDate(entry.date))}</time> · 信頼度 ${({high:'高',medium:'中',low:'低'})[entry.confidence]} · ${links}</p></li>`;
    }).join('') + '</ul></details>';
}

function difference(title, items, a, b) {
  return `<p class="diff"><strong>${title}</strong> ${items.length ? items.map(p =>
    `${p.label}（${escape(a.name)} ${p.left} ／ ${escape(b.name)} ${p.right}）`).join('、') : '該当なし'}</p>`;
}

function radar(axes,a,b) {
  const point = (index,value) => {
    const angle = index / axes.length * 2 * Math.PI - Math.PI / 2;
    return [180 + Math.cos(angle)*value, 116 + Math.sin(angle)*value].map(v => v.toFixed(1));
  };
  const polygon = radius => axes.map((_,i) => point(i,radius).join(',')).join(' ');
  const grid = [20,40,60,80].map(radius =>
    `<polygon points="${polygon(radius)}" fill="none" stroke="#d7e5db"/>`).join('');
  const labels = axes.map(([key,name],i) => {
    const [x,y] = point(i,108);
    return `<text x="${x}" y="${y}" dominant-baseline="middle" text-anchor="middle" fill="#36534a" font-size="12">${name}</text>`;
  }).join('');
  const series = [[a,'#148260'],[b,'#a65e12']].map(([s,color]) => {
    const values = axes.map(([key]) => s.metrics[key]?.value);
    const marks = values.map((v,i) => {
      if (!Number.isFinite(v)) return '';
      const [x,y] = point(i,.8*v);
      return `<circle cx="${x}" cy="${y}" r="3" fill="${color}"/>`;
    }).join('');
    return (values.every(Number.isFinite)
      ? `<polygon points="${values.map((v,i) => point(i,.8*v).join(',')).join(' ')}" fill="${color}" fill-opacity=".13" stroke="${color}" stroke-width="2"/>`
      : '') + marks;
  }).join('');
  const description = axes.map(([key,name]) => name + ' ' + (a.metrics[key]?.value ?? '未評価') + ' 対 ' + (b.metrics[key]?.value ?? '未評価')).join('、');
  return `<svg viewBox="0 0 360 236" role="img" aria-label="${escape(description)}">${grid}${series}${labels}</svg>`;
}

function lineMap(stations) {
  const pos = index => [23+index*14.5, 45+index*4.4+22*Math.sin(index/5)];
  const dots = stations.map((s,i) => {
    const [x,y] = pos(i), marked = [0,6,14,19,26].includes(i);
    return `<circle cx="${x}" cy="${y}" r="${marked ? 6 : 3.2}" fill="#bdeccc" />` +
      (marked ? `<text x="${x}" y="${y + (i%3 ? 30 : -17)}" text-anchor="${i === 0 ? 'start' : i === 26 ? 'end' : 'middle'}">${escape(s.name)}</text>` : '');
  }).join('');
  return `<svg viewBox="0 0 420 185"><polyline points="${stations.map((_,i) => pos(i).join(',')).join(' ')}" fill="none" stroke="#79c9a0" stroke-width="3"/>${dots}</svg>`;
}

load().catch(error => {
  console.error(error);
  byId('load').textContent = '駅データを読み込めませんでした。サイトを HTTP または HTTPS で開いて再読み込みしてください。';
});
