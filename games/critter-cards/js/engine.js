'use strict';
// Game state and rules. The UI (ui.js) supplies: UI.render(), UI.say(), UI.flip(),
// UI.ask(), UI.pause(), UI.passTo(). The AI (ai.js) supplies aiPlan().

let UID = 1;
const RULE_INFO = {
  retreat:    { label: 'Retreating', tip: 'Pay Energy to swap your Active creature with one on your Bench.' },
  weakRes:    { label: 'Weakness & Resistance', tip: 'Some types hit some other types extra hard (×2), and some take less damage (−30).' },
  evolution:  { label: 'Evolving', tip: 'Stage 1 and Stage 2 cards go on top of a creature to make it stronger.' },
  trainers:   { label: 'Trainer cards', tip: 'Items, Supporters, a Tool and a Stadium: helper cards that heal, draw and switch.' },
  conditions: { label: 'Special Conditions', tip: 'Asleep, Burned, Confused, Paralyzed and Poisoned, with coin flips.' },
  ex:         { label: 'Creature ex', tip: 'Extra-strong creatures. Knock one out and you take 2 Prize cards!' },
};
const LEVELS = [
  { name: 'Level 1: First game', rules: { retreat: false, weakRes: false, evolution: false, trainers: false, conditions: false, ex: false } },
  { name: 'Level 2: + Retreat, Weakness & Resistance', rules: { retreat: true, weakRes: true, evolution: false, trainers: false, conditions: false, ex: false } },
  { name: 'Level 3: + Evolving', rules: { retreat: true, weakRes: true, evolution: true, trainers: false, conditions: false, ex: false } },
  { name: 'Level 4: + Trainer cards', rules: { retreat: true, weakRes: true, evolution: true, trainers: true, conditions: false, ex: false } },
  { name: 'Level 5: All the rules', rules: { retreat: true, weakRes: true, evolution: true, trainers: true, conditions: true, ex: true } },
];

const COND_INFO = {
  asleep:    { icon: '💤', name: 'Asleep', tip: "Asleep: it can't attack or retreat. Between turns, flip a coin. Heads = it wakes up. (In the real game you turn the card sideways, counterclockwise.)" },
  paralyzed: { icon: '⚡', name: 'Paralyzed', tip: "Paralyzed: it can't attack or retreat. It gets better after its owner's next turn. (Real game: turn the card sideways, clockwise.)" },
  confused:  { icon: '💫', name: 'Confused', tip: 'Confused: before it attacks, flip a coin. Tails = the attack fails and it puts 3 damage counters (30 damage) on itself. It CAN retreat. (Real game: turn the card upside down.)' },
  poisoned:  { icon: '☠️', name: 'Poisoned', tip: 'Poisoned: between every turn, it takes 1 damage counter (10 damage).' },
  burned:    { icon: '🔥', name: 'Burned', tip: 'Burned: between every turn, it takes 2 damage counters (20 damage), then its owner flips a coin. Heads = the Burn goes away.' },
};

let G = null;
const def = c => CARDS[c.id];
const topc = m => CARDS[m.cards[m.cards.length - 1].id];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const cur = () => G.players[G.current];
const opp = () => G.players[1 - G.current];
const other = p => G.players[1 - p.idx];
const inPlay = p => [p.active, ...p.bench].filter(Boolean);
const hpLeft = m => Math.max(0, topc(m).hp - m.damage);
const R = () => G.rules;
const typeName = t => TYPES[t].name;
const isBasic = c => c.kind === 'mon' && c.stage === 0;

function newGame(settings) {
  UID = 1;
  G = {
    settings, rules: { ...settings.rules }, turn: 0, current: 0, first: 0, over: false, winner: null,
    stadium: null, log: [], sel: null, pending: null, busy: false, phase: 'setup', viewer: 0,
    players: [0, 1].map(i => ({
      idx: i, name: settings.names[i], isAI: settings.mode === 'ai' && i === 1, deckKey: settings.decks[i],
      deck: [], hand: [], discard: [], prizes: [], active: null, bench: [],
      energyDone: false, supporterDone: false, stadiumDone: false, retreatDone: false, stadiumUsed: false,
      turnsTaken: 0, mulligans: 0, lastDraw: null,
    })),
  };
  for (const p of G.players) p.deck = shuffle(deckList(p.deckKey, G.rules).map(id => ({ uid: UID++, id })));
}

function log(text, cls) { G.log.push({ text, cls }); if (G.log.length > 200) G.log.shift(); }

function draw(p, n = 1) {
  const got = [];
  for (let i = 0; i < n && p.deck.length; i++) { const c = p.deck.shift(); p.hand.push(c); got.push(c); }
  return got;
}

function makeMon(card) {
  return { uid: UID++, cards: [card], energy: [], damage: 0, tool: null, cond: {}, playedTurn: G.turn, evolvedTurn: -1 };
}

function removeFromHand(p, card) { const i = p.hand.indexOf(card); if (i >= 0) p.hand.splice(i, 1); }

function clearConds(m) { m.cond = {}; }

// ---------- Energy ----------
function payInfo(cost, energy) {
  const pool = energy.map(e => def(e).etype);
  const missing = {};
  for (const t of cost) {
    if (t === 'C') continue;
    const i = pool.indexOf(t);
    if (i >= 0) pool.splice(i, 1); else missing[t] = (missing[t] || 0) + 1;
  }
  const needC = cost.filter(t => t === 'C').length;
  const extraC = Math.max(0, needC - pool.length);
  if (extraC) missing.C = extraC;
  const total = Object.values(missing).reduce((a, b) => a + b, 0);
  return { ok: total === 0, missing, total };
}
function missingText(missing) {
  return Object.entries(missing).map(([t, n]) => `${n} ${TYPES[t].icon} ${t === 'C' ? 'Energy of any type' : typeName(t) + ' Energy'}`).join(' and ');
}
function costText(cost) {
  if (!cost.length) return 'no Energy';
  const counts = {};
  for (const t of cost) counts[t] = (counts[t] || 0) + 1;
  return Object.entries(counts).map(([t, n]) => `${n} ${t === 'C' ? 'of any type ⭐' : typeName(t) + ' ' + TYPES[t].icon}`).join(' + ');
}

// ---------- What is allowed right now ----------
function canAttackReason(p, i) {
  const m = p.active; if (!m) return 'You have no Active creature.';
  const atk = topc(m).attacks[i];
  if (G.turn === 1) return "The player who goes first can't attack on their very first turn. That's the rule that keeps it fair!";
  if (R().conditions && m.cond.asleep) return `${topc(m).name} is Asleep, so it can't attack.`;
  if (R().conditions && m.cond.paralyzed) return `${topc(m).name} is Paralyzed, so it can't attack.`;
  const pi = payInfo(atk.cost, m.energy);
  if (!pi.ok) return `${atk.name} needs ${costText(atk.cost)}. ${topc(m).name} still needs ${missingText(pi.missing)}.`;
  return null;
}
function retreatReason(p) {
  if (!R().retreat) return 'Retreating is an advanced rule that is turned off.';
  const m = p.active;
  if (p.retreatDone) return 'You already retreated this turn. You can only retreat once per turn.';
  if (!p.bench.length) return 'You need a creature on your Bench to swap in.';
  if (R().conditions && m.cond.asleep) return `${topc(m).name} is Asleep. Asleep creatures can't retreat.`;
  if (R().conditions && m.cond.paralyzed) return `${topc(m).name} is Paralyzed. Paralyzed creatures can't retreat.`;
  if (m.energy.length < topc(m).retreat) return `Retreating ${topc(m).name} costs ${topc(m).retreat} Energy, but it only has ${m.energy.length}.`;
  return null;
}
function evolveTargets(p, card) {
  const c = def(card);
  if (c.kind !== 'mon' || !c.from) return [];
  return inPlay(p).filter(m => topc(m).id === c.from && m.playedTurn !== G.turn && m.evolvedTurn !== G.turn);
}
function evolveReason(p, card) {
  if (!R().evolution) return 'Evolving is turned off.';
  if (p.turnsTaken === 0) return "Nobody can evolve on their very first turn. Wait until your next turn!";
  const c = def(card);
  const sameName = inPlay(p).filter(m => topc(m).id === c.from);
  if (!sameName.length) return `${c.name} evolves from ${CARDS[c.from].name}. You need a ${CARDS[c.from].name} in play first.`;
  if (!evolveTargets(p, card).length) return `Your ${CARDS[c.from].name} just came into play (or just evolved) this turn. It has to wait until your next turn to evolve.`;
  return null;
}
function trainerReason(p, card) {
  const c = def(card);
  if (c.ttype === 'supporter') {
    if (p.supporterDone) return 'You already played a Supporter this turn. Only 1 Supporter per turn!';
    if (G.turn === 1) return "The player who goes first can't play a Supporter on their very first turn.";
  }
  if (c.ttype === 'stadium') {
    if (p.stadiumDone) return 'You already played a Stadium this turn.';
    if (G.stadium && G.stadium.card.id === c.id) return `${c.name} is already in play. You can't play a Stadium with the same name.`;
  }
  switch (c.effect) {
    case 'heal30': if (!inPlay(p).some(m => m.damage > 0)) return 'None of your creatures has any damage to heal.'; break;
    case 'switch': if (!p.bench.length) return 'You need a creature on your Bench to switch with.'; break;
    case 'nest': if (p.bench.length >= 5) return 'Your Bench is full (5 creatures).'; break;
    case 'recycle': if (!p.discard.some(x => def(x).kind === 'energy')) return 'There is no Energy in your discard pile.'; break;
    case 'band': if (!inPlay(p).some(m => !m.tool)) return 'Each creature can hold only 1 Tool, and all of yours have one.'; break;
    case 'gust': if (!other(p).bench.length) return "Your opponent has no Benched creatures to pull out."; break;
    case 'bigdraw': case 'draw3': if (!p.deck.length) return 'Your deck is empty.'; break;
  }
  return null;
}
function handCardReason(p, card) {
  const c = def(card);
  if (c.kind === 'mon') {
    if (c.stage === 0) return p.bench.length >= 5 ? 'Your Bench is full. It holds 5 creatures.' : null;
    return evolveReason(p, card);
  }
  if (c.kind === 'energy') return p.energyDone ? 'You already attached an Energy this turn. Only 1 Energy per turn!' : null;
  return trainerReason(p, card);
}
// Which creatures a selected hand card can go on (empty = none needed).
function cardTargets(p, card) {
  const c = def(card);
  if (c.kind === 'energy') return inPlay(p);
  if (c.kind === 'mon' && c.stage > 0) return evolveTargets(p, card);
  if (c.effect === 'heal30') return inPlay(p).filter(m => m.damage > 0);
  if (c.effect === 'switch') return p.bench.slice();
  if (c.effect === 'band') return inPlay(p).filter(m => !m.tool);
  if (c.effect === 'gust') return other(p).bench.slice();
  return [];
}
function stadiumUseReason(p) {
  if (!G.stadium) return 'There is no Stadium in play.';
  if (p.stadiumUsed) return `You already used ${def(G.stadium.card).name} this turn.`;
  if (def(G.stadium.card).effect === 'picnic' && !(p.active && p.active.damage > 0)) return 'Your Active creature has no damage to heal.';
  if (def(G.stadium.card).effect === 'lighthouse' && !p.deck.length) return 'Your deck is empty.';
  return null;
}

// ---------- Damage ----------
function damagePreview(attacker, atk, defender, bonus = 0) {
  const a = topc(attacker), d = topc(defender);
  const steps = [];
  let dmg = atk.damage + bonus;
  steps.push(`${atk.name} does ${atk.damage}${bonus ? ` + ${bonus} (heads!)` : ''}`);
  if (dmg <= 0) return { dmg: 0, steps };
  if (attacker.tool && def(attacker.tool).effect === 'band') { dmg += 10; steps.push('Power Band adds 10'); }
  if (R().weakRes) {
    if (d.weak && d.weak === a.type) { dmg *= 2; steps.push(`Weakness! ${d.name} is weak to ${typeName(a.type)} ${TYPES[a.type].icon}, so the damage doubles (×2)`); }
    if (d.resist && d.resist === a.type) { dmg = Math.max(0, dmg - 30); steps.push(`Resistance! ${d.name} resists ${typeName(a.type)} ${TYPES[a.type].icon}, so it takes 30 less`); }
  }
  return { dmg, steps };
}

// ---------- Actions (used by both people and the computer) ----------
async function actBench(p, card) {
  removeFromHand(p, card);
  const m = makeMon(card); p.bench.push(m);
  log(`${p.name} put ${def(card).name} on the Bench.`);
  UI.say(`${p.name} put <b>${def(card).name}</b> on the Bench. Basic creatures can go straight onto the Bench.`);
  await UI.pause();
}
async function actEvolve(p, card, m) {
  const from = topc(m).name;
  removeFromHand(p, card);
  m.cards.push(card); m.evolvedTurn = G.turn;
  const hadConds = Object.keys(m.cond).length;
  clearConds(m);
  log(`${p.name} evolved ${from} into ${def(card).name}!`, 'big');
  UI.say(`✨ ${from} evolved into <b>${def(card).name}</b>! It keeps its Energy and damage, and gets more HP and new attacks.${hadConds && R().conditions ? ' Evolving also cured its Special Conditions.' : ''}`);
  await UI.pause(1.3);
}
async function actEnergy(p, card, m) {
  removeFromHand(p, card);
  m.energy.push(card); p.energyDone = true;
  log(`${p.name} attached ${def(card).name} to ${topc(m).name}.`);
  UI.say(`${p.name} attached <b>${def(card).name}</b> to ${topc(m).name}. That's the 1 Energy for this turn.`);
  await UI.pause();
}
async function moveActiveToBench(p, newActive) {
  const old = p.active;
  p.bench.splice(p.bench.indexOf(newActive), 1);
  clearConds(old);
  p.bench.push(old);
  p.active = newActive;
}
async function actRetreat(p, to, discardList) {
  const m = p.active;
  for (const e of discardList) { m.energy.splice(m.energy.indexOf(e), 1); p.discard.push(e); }
  const oldName = topc(m).name;
  await moveActiveToBench(p, to);
  p.retreatDone = true;
  log(`${p.name} retreated ${oldName} and sent out ${topc(to).name}.`);
  UI.say(`${p.name} paid ${discardList.length} Energy to retreat <b>${oldName}</b> to the Bench. Now <b>${topc(to).name}</b> is Active.${R().conditions ? ' Going to the Bench cures Special Conditions.' : ''}`);
  await UI.pause(1.2);
}

async function actTrainer(p, card, target) {
  const c = def(card);
  removeFromHand(p, card);
  if (c.ttype === 'supporter') p.supporterDone = true;
  const kindWord = { item: 'Item', supporter: 'Supporter', tool: 'Tool', stadium: 'Stadium' }[c.ttype];
  log(`${p.name} played ${c.name} (${kindWord}).`);
  let msg = '';
  switch (c.effect) {
    case 'heal30': {
      const h = Math.min(30, target.damage); target.damage -= h;
      msg = `healed ${h} damage from ${topc(target).name}.`; break;
    }
    case 'switch': {
      const oldName = topc(p.active).name;
      await moveActiveToBench(p, target);
      msg = `switched ${oldName} with ${topc(target).name}. Switching with a Trainer card is free and doesn't count as retreating.`; break;
    }
    case 'nest': {
      const basics = p.deck.filter(x => isBasic(def(x)));
      let pick = null;
      if (basics.length) {
        if (p.isAI) pick = aiPickBasic(p, basics);
        else pick = await UI.ask('Nest Basket: pick a Basic creature from your deck to put on your Bench.', uniqueByCardId(basics).map(x => ({ label: `${def(x).art} ${def(x).name} (HP ${def(x).hp})`, value: x })));
        p.deck.splice(p.deck.indexOf(pick), 1);
        p.bench.push(makeMon(pick));
      }
      shuffle(p.deck);
      msg = pick ? `found ${def(pick).name} and put it on the Bench, then shuffled the deck.` : 'looked, but there were no Basic creatures in the deck.'; break;
    }
    case 'recycle': {
      const got = p.discard.filter(x => def(x).kind === 'energy').slice(-2);
      for (const e of got) { p.discard.splice(p.discard.indexOf(e), 1); p.hand.push(e); }
      msg = `put ${got.map(e => def(e).name).join(' and ')} back into their hand.`; break;
    }
    case 'band': target.tool = card; msg = `attached Power Band to ${topc(target).name}. Tools stay on until the creature leaves play.`; break;
    case 'bigdraw': {
      const n = p.hand.length;
      p.discard.push(...p.hand); p.hand = [];
      const got = draw(p, 7);
      msg = `discarded ${n} card${n === 1 ? '' : 's'} and drew ${got.length} new ones.`; break;
    }
    case 'draw3': { const got = draw(p, 3); msg = `drew ${got.length} cards.`; break; }
    case 'gust': {
      const o = other(p); const old = topc(o.active).name;
      await moveActiveToBench(o, target);
      msg = `pulled ${topc(target).name} out to be the Active creature, and ${old} went to the Bench.`; break;
    }
    case 'picnic': case 'lighthouse': {
      if (G.stadium) { G.players[G.stadium.owner].discard.push(G.stadium.card); msg = `replaced ${def(G.stadium.card).name}. `; }
      G.stadium = { card, owner: p.idx }; p.stadiumDone = true;
      msg += `put ${c.name} in play. Stadiums affect both players!`; break;
    }
  }
  if (!['band', 'picnic', 'lighthouse'].includes(c.effect)) p.discard.push(card);
  UI.say(`${p.name} played <b>${c.name}</b> and ${msg}`);
  await UI.pause(1.2);
}
function uniqueByCardId(list) { const seen = new Set(); return list.filter(x => !seen.has(x.id) && seen.add(x.id)); }

async function actStadiumUse(p) {
  const c = def(G.stadium.card);
  p.stadiumUsed = true;
  if (c.effect === 'picnic') {
    const h = Math.min(10, p.active.damage); p.active.damage -= h;
    log(`${p.name} used Picnic Park to heal 10 from ${topc(p.active).name}.`);
    UI.say(`${p.name} used <b>Picnic Park</b> and healed ${h} damage from ${topc(p.active).name}.`);
  } else {
    const heads = await UI.flip(`${p.name} flips for Lucky Lighthouse: heads = draw a card.`);
    if (heads) draw(p, 1);
    log(`${p.name} used Lucky Lighthouse: ${heads ? 'heads, drew a card' : 'tails, no card'}.`);
    UI.say(`Lucky Lighthouse: ${heads ? 'Heads! ' + p.name + ' draws a card.' : 'Tails. No card this time.'}`);
  }
  await UI.pause();
}

async function actAttack(p, i) {
  const a = p.active, o = other(p), d = o.active;
  const atk = topc(a).attacks[i];
  log(`${topc(a).name} used ${atk.name}!`, 'big');
  UI.say(`⚔️ ${p.name}'s <b>${topc(a).name}</b> uses <b>${atk.name}</b>!`);
  await UI.pause(1);
  if (R().conditions && a.cond.confused) {
    const heads = await UI.flip(`${topc(a).name} is Confused! Flip a coin. Heads = the attack works. Tails = it hurts itself.`);
    if (!heads) {
      a.damage += 30;
      log(`Tails! ${topc(a).name} was confused and hurt itself (3 damage counters).`, 'bad');
      UI.say(`Tails! ${topc(a).name} is too confused. The attack fails, and it puts 3 damage counters (30 damage) on itself.`);
      await UI.pause(1.5);
      if (!(await handleKOs())) await endTurn();
      return;
    }
    UI.say('Heads! The attack works.'); await UI.pause(0.6);
  }
  const fx = atk.fx || {};
  let bonus = 0;
  if (fx.flipPlus) {
    const heads = await UI.flip(`${atk.name}: flip a coin. Heads = ${fx.flipPlus} more damage.`);
    if (heads) bonus = fx.flipPlus;
  }
  const { dmg, steps } = damagePreview(a, atk, d, bonus);
  d.damage += dmg;
  const ko = d.damage >= topc(d).hp;
  const lines = steps.length > 1 ? steps.join(' → ') + ` = <b>${dmg} damage</b>.` : `<b>${dmg} damage</b> to ${topc(d).name}.`;
  log(`${atk.name} did ${dmg} damage to ${topc(d).name}.`);
  UI.hit(d.uid, dmg);
  UI.say(`${lines} ${topc(d).name} has ${hpLeft(d)} HP left${ko ? ' — that means it is <b>Knocked Out</b>!' : '.'}`);
  await UI.pause(1.8);
  if (fx.status && R().conditions && !ko) {
    let apply = true;
    if (fx.flip) apply = await UI.flip(`Flip a coin. Heads = ${topc(d).name} is ${COND_INFO[fx.status].name}.`);
    if (apply) {
      setCond(d, fx.status);
      log(`${topc(d).name} is now ${COND_INFO[fx.status].name}.`, 'bad');
      UI.say(`${COND_INFO[fx.status].icon} ${topc(d).name} is now <b>${COND_INFO[fx.status].name}</b>. ${COND_INFO[fx.status].tip}`);
      await UI.pause(2.2);
    }
  }
  if (fx.discard) {
    const n = Math.min(fx.discard, a.energy.length);
    for (let k = 0; k < n; k++) p.discard.push(a.energy.pop());
    log(`${topc(a).name} discarded ${n} Energy.`);
    UI.say(`The attack says to discard ${n} Energy from ${topc(a).name}, so it goes to the discard pile.`); await UI.pause(1.2);
  }
  if (fx.healSelf && a.damage > 0) {
    const h = Math.min(fx.healSelf, a.damage); a.damage -= h;
    UI.say(`${topc(a).name} healed ${h} damage.`); await UI.pause(1);
  }
  if (!(await handleKOs())) await endTurn();
}

function setCond(m, c) {
  if (['asleep', 'confused', 'paralyzed'].includes(c)) { delete m.cond.asleep; delete m.cond.confused; delete m.cond.paralyzed; }
  m.cond[c] = c === 'paralyzed' ? G.turn : true;
}

// Returns true if the game ended.
async function handleKOs() {
  const kos = [];
  for (const p of G.players) for (const m of inPlay(p)) if (m.damage >= topc(m).hp) kos.push([p, m]);
  for (const [p, m] of kos) {
    const name = topc(m).name;
    p.discard.push(...m.cards, ...m.energy); if (m.tool) p.discard.push(m.tool);
    if (p.active === m) p.active = null; else p.bench.splice(p.bench.indexOf(m), 1);
    const taker = other(p);
    const n = Math.min(topc(m).ex && R().ex ? 2 : 1, taker.prizes.length);
    const got = taker.prizes.splice(0, n); taker.hand.push(...got);
    log(`${name} was Knocked Out! ${taker.name} took ${n} Prize card${n > 1 ? 's' : ''}.`, 'big');
    UI.say(`💥 <b>${name}</b> is Knocked Out! It goes to the discard pile with its Energy. ${taker.name} takes ${n === 2 ? '<b>2 Prize cards</b> (it was a creature ex!)' : 'a Prize card'} into their hand. ${taker.prizes.length} left to go.`);
    UI.render(); await UI.pause(2.4);
  }
  if (!kos.length) return false;
  // Win check
  const wins = G.players.map(p => ({ prizes: p.prizes.length === 0, wiped: inPlay(other(p)).length === 0 }));
  const score = wins.map(w => (w.prizes ? 1 : 0) + (w.wiped ? 1 : 0));
  if (score[0] || score[1]) {
    if (score[0] === score[1]) return gameOver(null, 'Both players won at the same moment! In the real game that means "Sudden Death": play a new game with just 1 Prize card each.');
    const w = score[0] > score[1] ? 0 : 1;
    const why = wins[w].prizes ? `took their last Prize card` : `Knocked Out ${G.players[1 - w].name}'s last creature in play`;
    return gameOver(w, `${G.players[w].name} ${why}!`);
  }
  // Promote new Active creatures
  for (const p of [opp(), cur()]) {
    if (!p.active && p.bench.length) {
      let m;
      if (p.isAI) { m = aiPickPromote(p); await UI.pause(0.6); }
      else m = await UI.ask(`${p.name}: your Active Spot is empty. Pick a creature from your Bench to be your new Active creature.`, p.bench.map(b => ({ label: `${topc(b).art} ${topc(b).name} (${hpLeft(b)} HP, ${b.energy.length} Energy)`, value: b, mon: b.uid })), { owner: p.idx });
      p.bench.splice(p.bench.indexOf(m), 1); p.active = m;
      log(`${p.name} sent out ${topc(m).name}.`);
      UI.say(`${p.name} moved <b>${topc(m).name}</b> from the Bench into the Active Spot.`);
      UI.render(); await UI.pause(1);
    }
  }
  return false;
}

function gameOver(winner, why) {
  G.over = true; G.winner = winner; G.phase = 'over';
  log(winner === null ? 'Tie!' : `${G.players[winner].name} wins!`, 'big');
  UI.render(); UI.gameOver(winner, why);
  return true;
}

async function endTurn() {
  const p = cur();
  G.sel = null;
  p.turnsTaken++;
  log(`${p.name} ended the turn.`);
  // Pokémon Checkup-style step between turns: Poisoned, Burned, Asleep, Paralyzed.
  if (R().conditions) {
    let any = false;
    for (const q of [p, other(p)]) {
      const m = q.active; if (!m || !Object.keys(m.cond).length) continue;
      if (!any) { UI.say('🔎 <b>Between turns</b>, we check Special Conditions: Poisoned, then Burned, then Asleep, then Paralyzed.'); await UI.pause(1.4); any = true; }
      const nm = topc(m).name;
      if (m.cond.poisoned) { m.damage += 10; log(`Poison: ${nm} took 10 damage.`, 'bad'); UI.say(`☠️ ${nm} is Poisoned: 1 damage counter (10 damage).`); UI.hit(m.uid, 10); await UI.pause(1.4); }
      if (m.cond.burned) {
        m.damage += 20; UI.hit(m.uid, 20); log(`Burn: ${nm} took 20 damage.`, 'bad');
        UI.say(`🔥 ${nm} is Burned: 2 damage counters (20 damage). Now ${q.name} flips: heads = the Burn goes away.`); await UI.pause(1.2);
        if (await UI.flip(`${nm} is Burned. Heads = the Burn heals.`)) { delete m.cond.burned; UI.say(`Heads! ${nm} isn't Burned anymore.`); } else UI.say(`Tails. ${nm} stays Burned.`);
        await UI.pause(1);
      }
      if (m.cond.asleep) {
        if (await UI.flip(`${nm} is Asleep. Heads = it wakes up.`)) { delete m.cond.asleep; UI.say(`Heads! ${nm} woke up.`); } else UI.say(`Tails. ${nm} is still Asleep. 💤`);
        await UI.pause(1);
      }
      if (m.cond.paralyzed && q === p && m.cond.paralyzed < G.turn) { delete m.cond.paralyzed; UI.say(`${nm}'s owner just finished a turn, so it isn't Paralyzed anymore.`); await UI.pause(1.2); }
    }
    if (any && await handleKOs()) return;
  }
  G.current = 1 - G.current;
  await startTurn();
}

async function startTurn() {
  G.turn++;
  G.phase = 'main';
  const p = cur();
  Object.assign(p, { energyDone: false, supporterDone: false, stadiumDone: false, retreatDone: false, stadiumUsed: false });
  if (G.settings.mode === '2p') { G.viewer = p.idx; await UI.passTo(p); }
  if (!p.deck.length) { gameOver(1 - p.idx, `${p.name} had no cards left to draw at the start of their turn.`); return; }
  const [c] = draw(p, 1);
  p.lastDraw = c;
  log(`— Turn ${G.turn}: ${p.name} drew a card.`, 'turn');
  UI.render();
  if (p.isAI) { await aiTurn(p); return; }
  UI.say(turnIntro(p));
  UI.render();
}

function turnIntro(p) {
  const c = def(p.lastDraw);
  let s = `<b>${p.name}, it's your turn!</b> First you always draw a card. You drew <b>${c.name}</b>.`;
  if (G.turn === 1) s += ` You're going first, so this turn you can't attack${R().trainers ? ' or play a Supporter' : ''}. Get ready instead: put creatures on your Bench and attach an Energy.`;
  else if (G.turn === 2) s += ` Now do the things listed below, in any order. When you're ready, attack. Attacking ends your turn.`;
  return s;
}

// ---------- Setup ----------
async function runSetup() {
  G.phase = 'setup';
  const [a, b] = G.players;
  // Coin flip: winner decides who goes first.
  UI.say(`To start, we flip a coin. ${a.name} is heads. Whoever wins the flip decides who goes first.`);
  const heads = await UI.flip(`Coin flip: heads = ${a.name} decides, tails = ${b.name} decides.`);
  const chooser = heads ? a : b;
  let first;
  if (chooser.isAI) { first = chooser.idx; UI.say(`${chooser.name} won the flip and chose to go first.`); await UI.pause(1.4); }
  else {
    if (G.settings.mode === '2p') G.viewer = chooser.idx;
    first = await UI.ask(`${chooser.name} won the coin flip! Do you want to go first or second? Going first: you start setting up sooner, but you can't attack on your first turn.`, [
      { label: '1️⃣ I go first', value: chooser.idx }, { label: '2️⃣ I go second', value: 1 - chooser.idx }]);
  }
  G.first = first;
  // Draw 7 and mulligans.
  for (const p of G.players) draw(p, 7);
  const hasBasic = p => p.hand.some(c => isBasic(def(c)));
  while (!hasBasic(a) && !hasBasic(b)) {
    UI.say('Neither player has a Basic creature, so both shuffle their hands back and draw 7 new cards.');
    for (const p of G.players) { p.deck.push(...p.hand); p.hand = []; shuffle(p.deck); draw(p, 7); }
    await UI.pause(1.5);
  }
  for (const p of G.players) {
    while (!hasBasic(p)) {
      p.mulligans++;
      log(`${p.name} had no Basic creature: mulligan.`);
      UI.say(`😮 ${p.name} has no Basic creatures in their hand! That's called a <b>mulligan</b>: show the hand, shuffle it into the deck and draw 7 new cards. ${other(p).name} gets to draw 1 extra card for it.`);
      UI.revealHand(p);
      await UI.pause(2.2);
      p.deck.push(...p.hand); p.hand = []; shuffle(p.deck); draw(p, 7);
    }
  }
  // Each player places Active and Bench (face down).
  const order = [G.players[first], G.players[1 - first]];
  for (const p of order) {
    if (p.isAI) { aiSetup(p); UI.say(`${p.name} put their creatures face down.`); UI.render(); await UI.pause(1); continue; }
    if (G.settings.mode === '2p') { G.viewer = p.idx; await UI.passTo(p, true); }
    await UI.humanSetup(p);
  }
  // Extra draws for the opponent's mulligans.
  for (const p of G.players) {
    const n = other(p).mulligans; if (!n) continue;
    let take = n;
    if (!p.isAI) {
      if (G.settings.mode === '2p') { G.viewer = p.idx; await UI.passTo(p, true); }
      take = await UI.ask(`${other(p).name} took ${n} mulligan${n > 1 ? 's' : ''}, so you may draw up to ${n} extra card${n > 1 ? 's' : ''}. (Drawing more is usually good!)`,
        Array.from({ length: n + 1 }, (_, k) => ({ label: k === 0 ? 'No thanks' : `Draw ${k}`, value: k })).reverse());
    }
    const got = draw(p, take);
    log(`${p.name} drew ${take} extra card(s) for the mulligan.`);
    if (!p.isAI) {
      const basics = got.filter(c => isBasic(def(c)));
      for (const c of basics) {
        if (p.bench.length >= 5) break;
        const yes = await UI.ask(`You drew ${def(c).name}, a Basic creature. You may put it on your Bench now.`, [{ label: 'Put it on my Bench', value: true }, { label: 'Keep it in my hand', value: false }]);
        if (yes) { removeFromHand(p, c); p.bench.push(makeMon(c)); }
      }
    } else for (const c of got.filter(c => isBasic(def(c)))) if (p.bench.length < 5) { removeFromHand(p, c); p.bench.push(makeMon(c)); }
  }
  for (const p of G.players) p.prizes = p.deck.splice(0, G.settings.prizes);
  G.phase = 'reveal';
  UI.say(`Each player puts the top ${G.settings.prizes} cards of their deck to the side, face down. Those are the <b>Prize cards</b>. Now everyone flips their creatures face up... let's play!`);
  UI.render();
  await UI.pause(2.5);
  G.current = first;
  await startTurn();
}
