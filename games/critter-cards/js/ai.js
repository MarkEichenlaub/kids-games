'use strict';
// The computer player. aiPlan() also powers the "💡 Idea" hint for people.

function bestAttackIndex(m) {
  let best = -1, bestD = -1;
  topc(m).attacks.forEach((a, i) => { if (payInfo(a.cost, m.energy).ok && a.damage >= bestD) { best = i; bestD = a.damage; } });
  return best;
}
function strongestAttack(m) { const atks = topc(m).attacks; return atks[atks.length - 1]; }
function monValue(m) { return m.energy.length * 25 + hpLeft(m) + topc(m).stage * 30; }

function aiPickBasic(p, basics) {
  const evoIds = p.hand.map(c => def(c).from).filter(Boolean);
  return basics.find(c => evoIds.includes(c.id)) || basics.slice().sort((x, y) => def(y).hp - def(x).hp)[0];
}
function aiPickPromote(p) {
  return p.bench.slice().sort((x, y) => (bestAttackIndex(y) >= 0) - (bestAttackIndex(x) >= 0) || monValue(y) - monValue(x))[0];
}
function aiSetup(p) {
  const basics = p.hand.filter(c => isBasic(def(c)));
  const score = c => (def(c).ex ? 50 : 0) + def(c).hp - def(c).attacks[0].cost.length * 15;
  basics.sort((x, y) => score(y) - score(x));
  p.active = makeMon(basics[0]); removeFromHand(p, basics[0]);
  for (const c of basics.slice(1, 6)) { p.bench.push(makeMon(c)); removeFromHand(p, c); }
}

// How useful an Energy of type t would be on creature m (0 = not useful).
function energyHelp(m, t) {
  const atk = strongestAttack(m);
  const before = payInfo(atk.cost, m.energy).total;
  const after = payInfo(atk.cost, [...m.energy, { id: 'e' + t }]).total;
  let s = (before - after) * 10;
  const plus = [...m.energy, { id: 'e' + t }];
  if (!s && topc(m).attacks.some(a => payInfo(a.cost, m.energy).total > payInfo(a.cost, plus).total)) s = 5;
  if (s && t === topc(m).type) s += 4;
  if (s && topc(m).attacks.some(a => !payInfo(a.cost, m.energy).ok && payInfo(a.cost, plus).ok)) s += 6;
  return s;
}

// One next action, or {t:'attack'} / {t:'end'}.
function aiPlan(p) {
  const o = other(p);
  const hand = p.hand;
  const can = c => !handCardReason(p, c);
  // 1. Bench Basic creatures.
  const basic = hand.find(c => isBasic(def(c)) && can(c));
  if (basic) return { t: 'bench', card: basic, why: 'More creatures on your Bench means backup if your Active creature gets Knocked Out.' };
  // 2. Nest Basket.
  if (R().trainers) {
    const nest = hand.find(c => def(c).effect === 'nest' && can(c));
    if (nest && p.deck.some(c => isBasic(def(c)))) return { t: 'trainer', card: nest, why: 'It finds a Basic creature in your deck for your Bench.' };
  }
  // 3. Evolve.
  if (R().evolution) {
    for (const c of hand) {
      if (def(c).kind !== 'mon' || !def(c).from || !can(c)) continue;
      const ts = evolveTargets(p, c).sort((x, y) => (y === p.active) - (x === p.active) || y.energy.length - x.energy.length);
      if (ts.length) return { t: 'evolve', card: c, mon: ts[0], why: `Evolving makes ${topc(ts[0]).name} stronger, with more HP and bigger attacks.` };
    }
  }
  if (R().trainers) {
    // 4. Supporters.
    const sup = hand.filter(c => def(c).ttype === 'supporter' && can(c));
    const gust = sup.find(c => def(c).effect === 'gust');
    if (gust && p.active) {
      const bi = bestAttackIndex(p.active);
      if (bi >= 0) {
        const target = o.bench.find(b => damagePreview(p.active, topc(p.active).attacks[bi], b).dmg >= hpLeft(b));
        if (target && !(o.active && damagePreview(p.active, topc(p.active).attacks[bi], o.active).dmg >= hpLeft(o.active)))
          return { t: 'trainer', card: gust, target, why: `It pulls out ${topc(target).name}, which you can Knock Out right now!` };
      }
    }
    const helper = sup.find(c => def(c).effect === 'draw3');
    const big = sup.find(c => def(c).effect === 'bigdraw');
    if (big && hand.length <= 3) return { t: 'trainer', card: big, why: 'Your hand is small, so trading it for 7 new cards is a great deal.' };
    if (helper && p.deck.length > 6) return { t: 'trainer', card: helper, why: 'Drawing 3 cards gives you more choices.' };
    // 5. Energy Recycler when out of Energy.
    const rec = hand.find(c => def(c).effect === 'recycle' && can(c));
    if (rec && !hand.some(c => def(c).kind === 'energy')) return { t: 'trainer', card: rec, why: 'You have no Energy in your hand. This gets some back from the discard pile.' };
    // 6. Berry Snack.
    const berry = hand.find(c => def(c).effect === 'heal30' && can(c));
    if (berry) {
      const hurt = inPlay(p).filter(m => m.damage >= 30).sort((x, y) => (y === p.active) - (x === p.active) || y.damage - x.damage)[0];
      if (hurt) return { t: 'trainer', card: berry, target: hurt, why: `${topc(hurt).name} has ${hurt.damage} damage. Healing keeps it in the fight.` };
    }
    // 7. Power Band on the Active creature.
    const band = hand.find(c => def(c).effect === 'band' && can(c));
    if (band && p.active && !p.active.tool) return { t: 'trainer', card: band, target: p.active, why: 'Power Band makes every attack do 10 more damage.' };
    // 8. Stadium.
    const st = hand.find(c => def(c).ttype === 'stadium' && can(c));
    if (st && (!G.stadium || G.stadium.owner !== p.idx)) return { t: 'trainer', card: st, why: 'A Stadium that helps you is nice to have in play.' };
  }
  if (G.stadium && !stadiumUseReason(p)) return { t: 'stadium', why: `${def(G.stadium.card).name} is free to use once per turn.` };
  // 9. Attach Energy.
  if (!p.energyDone) {
    const energies = hand.filter(c => def(c).kind === 'energy');
    let best = null, bestS = 0;
    for (const e of energies) for (const m of inPlay(p)) {
      const s = energyHelp(m, def(e).etype) + (m === p.active ? 3 : 0) + (topc(m).stage > 0 ? 2 : 0) + (hand.some(c => def(c).from === topc(m).id) ? 2 : 0);
      if (s > bestS) { bestS = s; best = { e, m }; }
    }
    if (!best && energies.length && p.active) best = { e: energies[0], m: p.active };
    if (best) return { t: 'energy', card: best.e, mon: best.m, why: `${topc(best.m).name} needs Energy to use its attacks.` };
  }
  // 10. Switch out a stuck Active creature.
  if (p.active && p.bench.length && G.turn > 1) {
    const stuck = bestAttackIndex(p.active) < 0 || (R().conditions && (p.active.cond.asleep || p.active.cond.paralyzed));
    const ready = p.bench.filter(b => bestAttackIndex(b) >= 0).sort((x, y) => monValue(y) - monValue(x))[0];
    if (stuck && ready) {
      const wh = R().trainers && hand.find(c => def(c).effect === 'switch' && can(c));
      if (wh) return { t: 'trainer', card: wh, target: ready, why: `${topc(p.active).name} can't attack right now, but ${topc(ready).name} can.` };
      if (!retreatReason(p))
        return { t: 'retreat', to: ready, discard: p.active.energy.slice(-topc(p.active).retreat), why: `${topc(p.active).name} can't attack right now, but ${topc(ready).name} can. Retreating swaps them.` };
    }
  }
  // 11. Attack.
  if (p.active && G.turn > 1) {
    let best = -1, bestD = -1;
    topc(p.active).attacks.forEach((a, i) => {
      if (canAttackReason(p, i)) return;
      const d = o.active ? damagePreview(p.active, a, o.active).dmg : 0;
      if (d > bestD) { bestD = d; best = i; }
    });
    if (best >= 0) return { t: 'attack', i: best, why: `${topc(p.active).attacks[best].name} does ${bestD} damage to ${topc(o.active).name}${bestD >= hpLeft(o.active) ? ' — enough to Knock it Out!' : '.'}` };
  }
  return { t: 'end', why: G.turn === 1 ? "You can't attack on the very first turn, so end your turn." : "There's nothing else useful to do, so end your turn." };
}

async function doPlan(p, a) {
  switch (a.t) {
    case 'bench': return actBench(p, a.card);
    case 'evolve': return actEvolve(p, a.card, a.mon);
    case 'energy': return actEnergy(p, a.card, a.mon);
    case 'trainer': return actTrainer(p, a.card, a.target);
    case 'stadium': return actStadiumUse(p);
    case 'retreat': return actRetreat(p, a.to, a.discard);
  }
}

async function aiTurn(p) {
  UI.say(`🤖 ${p.name} is taking a turn. Watch what it does!`);
  UI.render();
  await UI.pause(1.2);
  for (let guard = 0; guard < 40 && !G.over; guard++) {
    const a = aiPlan(p);
    if (a.t === 'attack') { await actAttack(p, a.i); return; }
    if (a.t === 'end') { UI.say(`${p.name} ends the turn without attacking.`); await UI.pause(1); await endTurn(); return; }
    await doPlan(p, a);
    UI.render();
  }
  if (!G.over) await endTurn();
}
