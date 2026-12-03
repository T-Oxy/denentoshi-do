import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compare, ranked, pilotKeys} from '../model.mjs';

const load = file => JSON.parse(readFileSync(new URL('../data/' + file + '.json',import.meta.url)));
const {version, groups} = load('criteria');
const datasets = ['denentoshi','national'].map(load);
const [baseline,sample] = datasets.map(d => d.stations);
const keys = groups.flatMap(g => g.metrics.map(([key]) => key)).sort();
assert.equal(baseline.length,27);
assert.equal(sample.length,979);
assert.deepEqual([...new Set(sample.map(s => s.prefecture))].sort(),["東京都","神奈川県"]);
const all = [...baseline,...sample];
assert.equal(new Set(all.map(s => s.id)).size,all.length);
for (const d of datasets) {
  assert.equal(d.criteriaVersion,version);
  assert.match(d.updatedOn,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(d.dataset,'research');
  for (const s of d.stations) {
    assert.match(s.locationSource,/^https:\/\//);
    assert.deepEqual(Object.keys(s.metrics).sort(),keys);
    for (const entry of Object.values(s.metrics)) {
      if (entry === null) continue;
      assert.ok(Number.isFinite(entry.value) && entry.value >= 0 && entry.value <= 100);
      assert.ok(entry.evidence && entry.urls.length && entry.urls.every(url => new URL(url).protocol === 'https:'));
      assert.match(entry.date,/^\d{4}-\d{2}-\d{2}$/);
      assert.ok(entry.date <= d.updatedOn);
      assert.ok(['high','medium','low'].includes(entry.confidence));
    }
  }
}
assert.deepEqual(baseline.map(s => s.code),Array.from({length:27},(_,i) => 'DT' + String(i+1).padStart(2,'0')));
const uniform = Object.fromEntries(groups.map(g => [g.id,5]));
const none = Object.fromEntries(groups.map(g => [g.id,0]));
const a = baseline[19], b = sample.find(s => s.name === 'センター南');
assert.equal(compare(a,a,groups,uniform).score,100);
assert.equal(compare(a,b,groups,uniform).score,compare(b,a,groups,uniform).score);
assert.equal(compare(a,b,groups,none).score,null);
assert.equal(compare(a,{...b,metrics:{}},groups,uniform).score,null);
const smallGap = compare({metrics:{relief:{value:30}}},{metrics:{relief:{value:50}}},groups,{...none,nature:5},new Set(['relief']));
assert.ok(Math.abs(smallGap.score - 64) < 1e-10);
const defaultRanks = ranked(b,baseline,groups,uniform);
const terrainRanks = ranked(b,baseline,groups,{...none,nature:5});
assert.notDeepEqual(defaultRanks.map(r => r.station.id),terrainRanks.map(r => r.station.id));
const scores = sample.flatMap(s => ranked(s,baseline,groups,uniform)).map(r => r.score).filter(Number.isFinite);
assert.ok(scores.every(s => 0 <= s && s <= 100));
const counts = Object.fromEntries([...pilotKeys].map(k => [k,all.filter(s => s.metrics[k]).length]));
const p90 = [...scores].sort((x,y) => x-y)[Math.floor(.9*(scores.length-1))];
console.log({stations:all.length, counts, pairs:scores.length, range:[Math.min(...scores),Math.max(...scores)],p90, atLeast90:scores.filter(s => s>=90).length,
  centerSouth:compare(b,a,groups,uniform).score, top:defaultRanks[0].station.name, natureTop:terrainRanks[0].station.name});
