export const pilotKeys = new Set(['scale','housing','height','green','relief','activity']);

export function compare(a, b, groups, weights, eligible = pilotKeys) {
  const pairs = [];
  let possible = 0;
  for (const group of groups) {
    const active = group.metrics.filter(([id]) => eligible.has(id));
    const weight = weights[group.id];
    if (!active.length || weight <= 0) continue;
    possible += weight;
    for (const [key, label] of active) {
      const left = a.metrics[key]?.value, right = b.metrics[key]?.value;
      if (!Number.isFinite(left) || !Number.isFinite(right)) continue;
      pairs.push({key, label, left, right, diff: Math.abs(left-right), weight: weight/active.length});
    }
  }
  const present = pairs.reduce((sum, pair) => sum + pair.weight, 0);
  const coverage = possible ? present/possible : 0;
  if (coverage < .8 - 1e-8) return {score:null, coverage, pairs};
  const distance = Math.sqrt(pairs.reduce((sum,p) => sum+p.weight*p.diff**2,0)/present);
  const score = Math.max(0, 100 * (1-distance/100)**2);
  return {score, coverage, pairs};
}

export function ranked(target, candidates, groups, weights, eligible) {
  return candidates.map(station => ({station,...compare(target,station,groups,weights,eligible)}))
    .sort((a,b) => (b.score ?? -1)-(a.score ?? -1) || b.coverage-a.coverage);
}
