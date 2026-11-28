'use strict';
// Drawing the board, the coach panel, tooltips, coin flips and choices.

const $ = (s, el = document) => el.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FAST = new URLSearchParams(location.search).has('autotest');
const QUICK = new URLSearchParams(location.search).has('quick') ? 0.03 : 1;
let TIPS = [];
const tip = html => { TIPS.push(html); return ` data-tip="${TIPS.length - 1}"`; };
const eIcon = t => `<span class="eico t${t}">${TYPES[t].icon}</span>`;
const SPEEDS = { slow: 1.6, normal: 1, fast: 0.45 };

const UI = {
  feed: [],
  hits: {},
  speed: localStorage.getItem('cc-speed') || 'normal',

  say(html) { UI.feed.unshift(html); UI.feed.length = Math.min(UI.feed.length, 4); UI.renderCoach(); },

  async pause(sec) {
    if (FAST) return;
    const p = G && G.players[G.current];
    let s = sec === undefined ? (p && !p.isAI && G.phase === 'main' ? 0.25 : 0.9) : sec;
    if (p && p.isAI) s *= SPEEDS[UI.speed];
    UI.render();
    await sleep(s * 1000 * QUICK);
  },

  async flip(text) {
    const heads = Math.random() < 0.5;
    if (FAST) return heads;
    const ov = $('#coin');
    ov.innerHTML = `<div class="coinbox"><div class="coin spin">🪙</div><div class="cointext">${text}</div></div>`;
    ov.classList.add('show');
    await sleep(1100 * QUICK);
    ov.querySelector('.coin').outerHTML = `<div class="coin result ${heads ? 'heads' : 'tails'}">${heads ? 'HEADS' : 'TAILS'}</div>`;
    await sleep(1300 * QUICK);
    ov.classList.remove('show');
    return heads;
  },

  // A choice for a person. options: [{label, value, mon?}]
  ask(prompt, options, extra = {}) {
    if (FAST) return Promise.resolve(options[0].value);
    return new Promise(resolve => {
      G.pending = { prompt, options, owner: extra.owner, cancel: extra.cancel, resolve: v => { G.pending = null; resolve(v); UI.render(); } };
      UI.render();
    });
  },

  hit(uid, dmg) { UI.hits[uid] = dmg; setTimeout(() => { delete UI.hits[uid]; }, 1600); },

  revealHand(p) { UI.say(`${p.name}'s hand: ${p.hand.map(c => def(c).name).join(', ')}. No Basic creatures!`); },

  async passTo(p, setup) {
    if (FAST) return;
    UI.render();
    const ov = $('#overlay');
    ov.innerHTML = `<div class="panel pass"><div class="big">🙈</div><h2>Pass to ${p.name}!</h2>
      <p>${setup ? `${p.name} needs to set up their cards.` : `It's ${p.name}'s turn.`} Everyone else, no peeking at ${p.name}'s hand!</p>
      <button class="go">I'm ${p.name}. Show my cards!</button></div>`;
    ov.classList.add('show');
    await new Promise(r => ov.querySelector('.go').onclick = r);
    ov.classList.remove('show');
    UI.render();
  },

  humanSetup(p) {
    G.phase = 'place'; G.placing = p;
    UI.say(`<b>${p.name}, set up your creatures!</b> Click a <b>Basic creature</b> in your hand (they're glowing). The first one goes into your <b>Active Spot</b>. That's the creature that fights first.`);
    return new Promise(r => { G.placeDone = () => { G.placeDone = null; G.placing = null; G.phase = 'setup'; r(); }; UI.render(); });
  },

  gameOver(winner, why) {
    if (FAST) { window.__results = (window.__results || []); window.__results.push({ winner, why, turn: G.turn }); return; }
    const ov = $('#overlay');
    const w = winner === null ? null : G.players[winner];
    ov.innerHTML = `<div class="panel over"><div class="big">${w ? '🏆' : '🤝'}</div>
      <h2>${w ? `${w.name} wins!` : "It's a tie!"}</h2><p>${why}</p>
      <p class="small">Ways to win: take all your Prize cards, Knock Out your opponent's last creature, or your opponent can't draw a card at the start of their turn.</p>
      <button class="go" id="again">Play again</button> <button id="settings2">Change players or rules</button></div>`;
    ov.classList.add('show');
    $('#again').onclick = () => { ov.classList.remove('show'); startGame(G.settings); };
    $('#settings2').onclick = () => showStart();
  },

  render() { if (!G || FAST) return; TIPS = []; renderBoard(); UI.renderCoach(); },
  renderCoach() { if (G && !FAST) renderCoachPanel(); },
};

// ---------------- Cards ----------------
function stageTip(c) {
  if (c.stage === 0) return `<b>Basic creature.</b> You can put a Basic creature straight from your hand onto your Bench (or into the Active Spot when you set up).${c.ex ? ' This one is a <b>creature ex</b>: extra strong, but if it gets Knocked Out your opponent takes 2 Prize cards!' : ''}`;
  return `<b>Stage ${c.stage}.</b> This card <b>evolves from ${CARDS[c.from].name}</b>. You can't put it on the Bench by itself. Put it on top of a ${CARDS[c.from].name} you already have in play. It keeps the Energy and damage that were on ${CARDS[c.from].name}.${R().evolution ? '' : ' (Evolving is turned off right now.)'}`;
}
function attackTip(c, a, m) {
  let s = `<b>${a.name}</b>: an attack. `;
  s += a.cost.length ? `To use it, ${m ? 'this creature' : 'the creature'} needs <b>${costText(a.cost)}</b> Energy attached. ${a.cost.includes('C') ? '⭐ means any type of Energy works. ' : ''}` : 'It needs no Energy. ';
  s += `It does <b>${a.dmgText || a.damage} damage</b> to your opponent's Active creature.`;
  if (a.text) s += ` ${a.text}`;
  if (a.fx && a.fx.status) s += ` ${COND_INFO[a.fx.status].tip}${R().conditions ? '' : ' <i>(Special Conditions are turned off, so this part is skipped.)</i>'}`;
  if (m) {
    const pi = payInfo(a.cost, m.energy);
    s += pi.ok ? '<br>✅ It has enough Energy right now!' : `<br>⏳ It still needs ${missingText(pi.missing)}.`;
  }
  return s;
}
function monCard(c, m, opts = {}) {
  const t = TYPES[c.type];
  const usable = i => m && payInfo(c.attacks[i].cost, m.energy).ok;
  const weakOff = !R().weakRes ? ' off' : '';
  return `<div class="card mon t${c.type} ${opts.sz || ''}${c.ex ? ' ex' : ''}">
    <div class="c-head">
      <span class="c-name"${tip(`<b>${c.name}</b>: the creature's name. ${c.flavor}`)}>${c.name}</span>
      <span class="c-hp"${tip(`<b>HP = Hit Points</b>. ${c.name} can take ${c.hp} damage. When its damage reaches ${c.hp}, it is <b>Knocked Out</b>.${m ? ` Right now it has ${m.damage} damage, so it has ${hpLeft(m)} HP left.` : ''}`)}><small>HP</small>${c.hp}</span>
      <span class="c-type"${tip(`<b>Type: ${t.name}</b> ${t.icon}. Types matter for Weakness and Resistance. Most of its attacks need ${t.name} Energy.`)}>${t.icon}</span>
    </div>
    <div class="c-art"${tip(`<b>${c.name}</b>${c.from ? `, which evolves from ${CARDS[c.from].name}` : ''}. ${c.flavor}`)}>
      <span class="art">${c.art}</span><span class="c-stage"${tip(stageTip(c))}>${c.stage === 0 ? 'BASIC' : 'STAGE ' + c.stage}${c.from ? ` · from ${CARDS[c.from].name}` : ''}</span>
    </div>
    <div class="c-atks">${c.attacks.map((a, i) => `
      <div class="c-atk${usable(i) ? ' ready' : ''}"${tip(attackTip(c, a, m))}>
        <span class="c-cost">${a.cost.map(eIcon).join('')}</span><span class="c-an">${a.name}</span><span class="c-dmg">${a.dmgText || a.damage}</span>
        ${a.text ? `<div class="c-txt${a.fx && a.fx.status && !R().conditions ? ' off' : ''}">${a.text}</div>` : ''}
      </div>`).join('')}
    </div>
    <div class="c-foot">
      <span class="${weakOff}"${tip(c.weak ? `<b>Weakness</b>: ${TYPES[c.weak].name} ${TYPES[c.weak].icon} ×2. Attacks from ${TYPES[c.weak].name} creatures do <b>double damage</b> to ${c.name}.${R().weakRes ? '' : ' (Turned off right now.)'}` : `<b>Weakness</b>: none.`)}>weak ${c.weak ? eIcon(c.weak) + '×2' : '—'}</span>
      <span class="${weakOff}"${tip(c.resist ? `<b>Resistance</b>: ${TYPES[c.resist].name} ${TYPES[c.resist].icon} −30. Attacks from ${TYPES[c.resist].name} creatures do <b>30 less damage</b> to ${c.name}.${R().weakRes ? '' : ' (Turned off right now.)'}` : `<b>Resistance</b>: none. Nothing does less damage to ${c.name}.`)}>resist ${c.resist ? eIcon(c.resist) + '−30' : '—'}</span>
      <span${tip(`<b>Retreat cost</b>: ${c.retreat}. To swap this creature from the Active Spot to the Bench, discard ${c.retreat} Energy from it. ⭐ = any type.${R().retreat ? '' : ' (Retreating is turned off right now.)'}`)}>retreat ${'⭐'.repeat(c.retreat) || '0'}</span>
    </div>
    ${c.ex ? `<div class="c-rule"${tip('<b>Creature ex rule</b>: when your creature ex is Knocked Out, your opponent takes 2 Prize cards instead of 1.')}>ex rule: Knocked Out = 2 Prize cards</div>` : ''}
  </div>`;
}
const T_KIND = {
  item: ['ITEM', 'You can play as many <b>Item</b> cards as you like during your turn. Do what it says, then put it in your discard pile.'],
  supporter: ['SUPPORTER', 'You can play only <b>1 Supporter</b> card each turn. The player who goes first can\'t play one on their very first turn.'],
  tool: ['TOOL', 'A <b>Tool</b> attaches to one of your creatures and stays there. Each creature can hold 1 Tool.'],
  stadium: ['STADIUM', 'A <b>Stadium</b> stays in play in the middle and works for <b>both</b> players. Play at most 1 per turn. A new Stadium sends the old one to its owner\'s discard pile.'],
};
function trainerCard(c, opts = {}) {
  const [k, kt] = T_KIND[c.ttype];
  return `<div class="card trainer k-${c.ttype} ${opts.sz || ''}">
    <div class="c-head"><span class="c-kind"${tip(kt)}>TRAINER · ${k}</span></div>
    <div class="c-name t-name"${tip(`<b>${c.name}</b>. ${c.text}`)}>${c.name}</div>
    <div class="c-art"${tip(`<b>${c.name}</b>: a Trainer card. ${kt}`)}><span class="art">${c.art}</span></div>
    <div class="c-text"${tip(`<b>What it does:</b> ${c.text}`)}>${c.text}</div>
  </div>`;
}
function energyCard(c, opts = {}) {
  const t = TYPES[c.etype];
  return `<div class="card energy t${c.etype} ${opts.sz || ''}"${tip(`<b>${c.name}</b>: a basic Energy card. Once per turn you may attach 1 Energy card from your hand to one of your creatures (Active or Bench). Attacks need Energy, like fuel. ${t.name} Energy counts for ${t.icon} and for ⭐ (any type).`)}>
    <div class="c-name">${c.name}</div><div class="bigico">${t.icon}</div><div class="c-sub">BASIC ENERGY</div></div>`;
}
function cardHTML(card, opts = {}) {
  const c = def(card);
  if (c.kind === 'mon') return monCard(c, opts.mon, opts);
  if (c.kind === 'trainer') return trainerCard(c, opts);
  return energyCard(c, opts);
}
const backHTML = (sz, t) => `<div class="card back ${sz || ''}"${t ? tip(t) : ''}><div class="logo">🌟<br>Critter<br>Cards</div></div>`;

// ---------------- Board ----------------
function bottomIdx() { return G.settings.mode === 'ai' ? 0 : G.viewer; }

function slotHTML(p, m, where, mine) {
  const faceDown = (G.phase === 'setup' || G.phase === 'place') && !mine;
  const zoneTip = where === 'active'
    ? `<b>Active Spot</b> (${p.name}). The creature here is the one that fights. Only the Active creature can attack, and attacks hit the Active creature. You always need a creature here.`
    : `<b>Bench</b> (${p.name}). Up to 5 creatures wait here. They can get Energy and evolve, but they can't attack. If the Active creature is Knocked Out, you pick a new one from the Bench.`;
  if (!m) return `<div class="slot ${where} empty"${tip(zoneTip + ' This spot is empty.')}><span>${where === 'active' ? 'Active Spot' : 'Bench'}</span></div>`;
  const classes = ['slot', where];
  const pend = G.pending && G.pending.options.find(o => o.mon === m.uid);
  if (pend) classes.push('target');
  if (G.sel && !G.pending && cardTargets(cur(), G.sel).includes(m)) classes.push('target');
  if (G.hl && G.hl.mons && G.hl.mons.has(m.uid)) classes.push('hl');
  if (faceDown) return `<div class="${classes.join(' ')}" data-mon="${m.uid}">${backHTML('sz-' + where, `A face-down creature in ${p.name}'s ${where === 'active' ? 'Active Spot' : 'Bench'}. Everyone flips them face up when setup is done.`)}</div>`;
  const conds = R().conditions ? Object.keys(m.cond) : [];
  const rot = conds.find(k => ['asleep', 'paralyzed', 'confused'].includes(k));
  const c = topc(m);
  const evoNote = m.cards.length > 1 ? `<div class="under"${tip(`Under this card: ${m.cards.slice(0, -1).map(x => def(x).name).join(', ')}. When a creature evolves, the new card goes on top.`)}>${m.cards.length - 1} under</div>` : '';
  return `<div class="${classes.join(' ')}${G.phase === 'place' && mine ? ' facedown-own' : ''}" data-mon="${m.uid}">
    <div class="rotwrap ${rot ? 'rot-' + rot : ''}">${monCard(c, m, { sz: 'sz-' + where })}</div>
    ${m.damage ? `<div class="dmg"${tip(`<b>Damage: ${m.damage}</b>. In the real game you put damage counters on the card: each counter is 10 damage, so that's ${m.damage / 10} counter${m.damage > 10 ? 's' : ''}. ${c.name} has ${hpLeft(m)} HP left.`)}>${m.damage}</div>` : ''}
    ${UI.hits[m.uid] ? `<div class="hitfx">−${UI.hits[m.uid]}</div>` : ''}
    <div class="energies"${tip(m.energy.length ? `<b>Attached Energy</b>: ${m.energy.map(e => def(e).name).join(', ')}. Energy stays on until it's used to retreat, an attack discards it, or the creature is Knocked Out.` : 'No Energy attached yet. Attach Energy from your hand so it can attack.')}>${m.energy.map(e => eIcon(def(e).etype)).join('') || '<span class="noen">no Energy</span>'}</div>
    ${m.tool ? `<div class="tool"${tip(`<b>Tool attached: ${def(m.tool).name}</b>. ${def(m.tool).text}`)}>💪 ${def(m.tool).name}</div>` : ''}
    ${conds.length ? `<div class="conds">${conds.map(k => `<span class="cond"${tip(COND_INFO[k].tip)}>${COND_INFO[k].icon} ${COND_INFO[k].name}</span>`).join('')}</div>` : ''}
    ${evoNote}
  </div>`;
}

function sideHTML(p, mine) {
  const prizeTip = `<b>Prize cards</b> (${p.name}): ${p.prizes.length} left. At the start, 6 cards from the top of the deck go here face down. Each time you Knock Out an opponent's creature, you take a Prize card into your hand (2 for a creature ex). <b>Take your last Prize card and you win!</b>`;
  const prizes = p.prizes.length || G.phase === 'main' || G.phase === 'over' || G.phase === 'reveal'
    ? `<div class="prizes"${tip(prizeTip)}><div class="lbl">Prizes: ${p.prizes.length}</div><div class="pgrid">${p.prizes.map(() => '<div class="mini back"></div>').join('')}</div></div>`
    : `<div class="prizes"${tip(prizeTip + ' (They get set aside after everyone places their creatures.)')}><div class="lbl">Prizes</div><div class="pgrid"></div></div>`;
  const topDisc = p.discard[p.discard.length - 1];
  const deck = `<div class="pile deck"${tip(`<b>Deck</b> (${p.name}): ${p.deck.length} cards, face down. At the start of every turn you draw the top card. If you have to draw and your deck is empty, you lose!`)}>${p.deck.length ? backHTML('sz-pile') : '<div class="card sz-pile emptypile">empty</div>'}${p.deck.length ? `<div class="cnt">${p.deck.length}</div>` : ''}<div class="lbl">Deck</div></div>`;
  const disc = `<div class="pile discard" data-discard="${p.idx}"${tip(`<b>Discard pile</b> (${p.name}): ${p.discard.length} cards. Used Trainer cards, Energy used to retreat, and Knocked Out creatures go here, face up. Anyone can look. Click it to see what's in it.`)}>${topDisc ? cardHTML(topDisc, { sz: 'sz-pile' }) : '<div class="card sz-pile emptypile">empty</div>'}${p.discard.length ? `<div class="cnt">${p.discard.length}</div>` : ''}<div class="lbl">Discard</div></div>`;
  const bench = `<div class="bench">${[0, 1, 2, 3, 4].map(i => slotHTML(p, p.bench[i], 'bench', mine)).join('')}</div>`;
  const active = `<div class="activebox">${slotHTML(p, p.active, 'active', mine)}</div>`;
  const piles = `<div class="piles">${deck}${disc}</div>`;
  return `<div class="field">${prizes}${active}${bench}${piles}</div>`;
}

function handHTML(p, mine) {
  if (!mine) return `<div class="hand theirs"${tip(`<b>${p.name}'s hand</b>: ${p.hand.length} cards. You can't see them.`)}>${p.hand.map(() => backHTML('sz-mini')).join('')}<span class="hcount">${p.hand.length} cards in hand</span></div>`;
  const canAct = isHumanTurn() || G.phase === 'place';
  return `<div class="hand mine">${p.hand.map(card => {
    const c = def(card);
    let cls = 'hc';
    if (G.sel === card) cls += ' sel';
    if (G.phase === 'place') { if (isBasic(c)) cls += ' playable'; else cls += ' dim'; }
    else if (canAct) { if (!handCardReason(p, card)) cls += ' playable'; else cls += ' dim'; }
    if (G.hl && G.hl.cards && G.hl.cards.has(card.uid)) cls += ' hl';
    return `<div class="${cls}" data-card="${card.uid}">${cardHTML(card, { sz: 'sz-hand' })}</div>`;
  }).join('')}${p.hand.length ? '' : '<span class="hcount">No cards in your hand.</span>'}</div>`;
}

function renderBoard() {
  const b = G.players[bottomIdx()], t = G.players[1 - bottomIdx()];
  const st = G.stadium;
  const stadium = st ? `<div class="stadium"${tip(`<b>Stadium in play: ${def(st.card).name}</b> (played by ${G.players[st.owner].name}). ${def(st.card).text} It works for both players.`)}>🏟️ ${def(st.card).name}<small>${def(st.card).text}</small></div>`
    : `<div class="stadium empty"${tip('<b>Stadium spot.</b> A Stadium card goes here and affects both players. None is in play now.')}>Stadium spot</div>`;
  $('#board').innerHTML = `
    <div class="side top">${handHTML(t, false)}${sideHTML(t, false)}<div class="pname">${t.name}${t.isAI ? ' 🤖' : ''}</div></div>
    <div class="mid">${stadium}<div class="turnflag">${G.phase === 'main' ? `Turn ${G.turn}: <b>${cur().name}</b>` : G.phase === 'over' ? 'Game over' : 'Getting ready'}</div></div>
    <div class="side bottom"><div class="pname">${b.name}</div>${sideHTML(b, true)}${handHTML(b, true)}</div>`;
}

// ---------------- Coach ----------------
function isHumanTurn() { return G.phase === 'main' && !G.over && !cur().isAI && !G.busy && !G.pending && G.viewer === G.current; }

function describePlan(a, p) {
  switch (a.t) {
    case 'bench': return `Put <b>${def(a.card).name}</b> on your Bench.`;
    case 'evolve': return `Evolve <b>${topc(a.mon).name}</b> into <b>${def(a.card).name}</b>.`;
    case 'energy': return `Attach <b>${def(a.card).name}</b> to <b>${topc(a.mon).name}</b>.`;
    case 'trainer': return `Play <b>${def(a.card).name}</b>${a.target ? ` on <b>${topc(a.target).name}</b>` : ''}.`;
    case 'stadium': return `Use the Stadium, <b>${def(G.stadium.card).name}</b>.`;
    case 'retreat': return `Retreat <b>${topc(p.active).name}</b> and send out <b>${topc(a.to).name}</b>.`;
    case 'attack': return `Attack with <b>${topc(p.active).attacks[a.i].name}</b>!`;
    default: return 'End your turn.';
  }
}

function actionItems(p) {
  const items = [];
  const hand = p.hand;
  const hasKind = f => hand.filter(c => f(def(c)));
  const basics = hasKind(c => isBasic(c));
  items.push({ ok: basics.length && p.bench.length < 5, text: 'Put a Basic creature on your Bench',
    how: 'Click a Basic creature in your hand.', no: !basics.length ? 'You have no Basic creatures in your hand.' : 'Your Bench is full (5 is the most).', cards: basics, n: 'as many as you want' });
  if (R().evolution) {
    const evos = hasKind(c => c.kind === 'mon' && c.stage > 0);
    const ok = evos.filter(c => !evolveReason(p, c));
    items.push({ ok: ok.length, text: 'Evolve a creature', how: 'Click an evolution card in your hand, then the creature it goes on.', cards: ok,
      no: !evos.length ? 'You have no Stage 1 or Stage 2 cards in your hand.' : evolveReason(p, evos[0]), n: 'as many as you want' });
  }
  const ens = hasKind(c => c.kind === 'energy');
  items.push({ ok: !p.energyDone && ens.length, text: 'Attach 1 Energy', how: 'Click an Energy card in your hand, then one of your creatures.', cards: ens,
    no: p.energyDone ? 'Done! You already attached your 1 Energy this turn.' : 'You have no Energy cards in your hand.', n: 'once per turn', done: p.energyDone });
  if (R().trainers) {
    const tr = hasKind(c => c.kind === 'trainer');
    const ok = tr.filter(c => !trainerReason(p, c));
    const firstNo = tr.length ? trainerReason(p, tr[0]) : 'You have no Trainer cards in your hand.';
    items.push({ ok: ok.length, text: 'Play Trainer cards', how: 'Click a Trainer card in your hand.', cards: ok, no: firstNo,
      n: `Items: any number. Supporter: 1 per turn${p.supporterDone ? ' (used)' : ''}. Stadium: 1 per turn.` });
  }
  if (G.stadium) { const r = stadiumUseReason(p); items.push({ ok: !r, text: `Use ${def(G.stadium.card).name}`, btn: 'stadium', no: r, n: 'once per turn' }); }
  if (R().retreat) { const r = retreatReason(p); items.push({ ok: !r, text: `Retreat ${p.active ? topc(p.active).name : ''} (costs ${p.active ? topc(p.active).retreat : 0} Energy)`, btn: 'retreat', no: r, n: 'once per turn', done: p.retreatDone }); }
  return items;
}

function renderCoachPanel() {
  const el = $('#coach-body');
  const p = cur();
  let h = '';
  const turnLine = G.phase === 'main' ? `Turn ${G.turn} · <b>${p.name}</b>'s turn${p.isAI ? ' 🤖' : ''}` : G.phase === 'over' ? 'Game over' : 'Setting up';
  h += `<div class="c-turn">${turnLine}</div>`;
  h += `<div class="c-msg">${UI.feed[0] || ''}</div>`;
  if (UI.feed.length > 1) h += `<div class="c-older">${UI.feed.slice(1).map(f => `<div>${f}</div>`).join('')}</div>`;

  if (G.pending) {
    const pd = G.pending;
    h += `<div class="c-choice"><div class="q">👉 ${pd.prompt}</div>${pd.options.map((o, i) => `<button data-opt="${i}">${o.label}</button>`).join('')}
      ${pd.options.some(o => o.mon) ? '<div class="small">You can also click the glowing creature on the board.</div>' : ''}
      ${pd.cancel ? '<button data-opt="cancel" class="cancel">Never mind</button>' : ''}</div>`;
  } else if (G.phase === 'place' && G.placing) {
    const pl = G.placing;
    h += `<div class="c-choice"><div class="q">👉 ${!pl.active ? 'Click a glowing <b>Basic creature</b> in your hand to make it your <b>Active</b> creature.' : `Now you may put up to 5 more Basic creatures on your <b>Bench</b> (${pl.bench.length}/5). Click them in your hand. Click a placed creature to take it back. Click <b>Done</b> when you're ready.`}</div>
      <button id="placeDone" ${pl.active ? '' : 'disabled'}>✅ Done setting up</button>
      <div class="small">Tip: creatures on your Bench are your backup. Having 2 or 3 is a good idea.</div></div>`;
  } else if (isHumanTurn()) {
    if (G.sel) {
      const c = def(G.sel);
      const targets = cardTargets(p, G.sel);
      h += `<div class="c-choice"><div class="q">You picked <b>${c.name}</b>. `;
      if (targets.length) h += c.kind === 'energy' ? 'Now click one of <b>your creatures</b> (glowing) to attach it. Usually you put Energy on the creature you want to attack with.' : c.effect === 'gust' ? "Now click one of your <b>opponent's Benched</b> creatures (glowing)." : 'Now click a glowing creature.';
      else h += c.text || '';
      h += `</div>${targets.length ? '' : `<button id="playSel">▶ Play ${c.name}</button>`}<button id="unsel" class="cancel">Never mind</button></div>`;
    }
    h += `<div class="c-actions"><div class="h">What you can do now <small>(any order)</small></div>`;
    for (const [i, it] of actionItems(p).entries()) {
      const ok = !!it.ok;
      h += `<div class="act ${ok ? 'ok' : it.done ? 'done' : 'no'}" data-act="${i}"><span class="mk">${ok ? '✅' : it.done ? '✔️' : '⛔'}</span><div><b>${it.text}</b> <small>(${it.n})</small>
        <div class="why">${ok ? (it.btn ? '' : it.how) : it.no}</div>${ok && it.btn ? `<button data-btn="${it.btn}">${it.btn === 'retreat' ? '↩️ Retreat' : '🏟️ Use it'}</button>` : ''}</div></div>`;
    }
    h += `<div class="h">Attack <small>(attacking ends your turn)</small></div>`;
    if (p.active) topc(p.active).attacks.forEach((a, i) => {
      const r = canAttackReason(p, i);
      const o = opp().active;
      const pv = !r && o ? damagePreview(p.active, a, o) : null;
      h += `<div class="act ${r ? 'no' : 'ok'}"><span class="mk">${r ? '⛔' : '⚔️'}</span><div>${r ? `<b>${a.name}</b><div class="why">${r}</div>` : `<button data-attack="${i}" class="attack">⚔️ ${a.name}: ${pv.dmg} damage${pv.dmg >= hpLeft(o) ? ' (Knock Out!)' : ''}</button>${pv.steps.length > 1 ? `<div class="why">${pv.steps.join(' → ')}</div>` : ''}`}</div></div>`;
    });
    h += `<button id="endTurn" class="end">${G.turn === 1 ? '⏭️ End my turn' : '⏭️ End my turn without attacking'}</button></div>`;
    const plan = aiPlan(p);
    h += `<div class="c-hint">💡 <b>Idea:</b> ${describePlan(plan, p)} <span class="why">${plan.why}</span> <button id="showMe">Show me</button></div>`;
  } else if (G.phase === 'main' && cur().isAI) {
    h += `<div class="c-wait">🤖 The computer is playing. Watch the board! Speed: ${Object.keys(SPEEDS).map(s => `<button data-speed="${s}" class="${UI.speed === s ? 'on' : ''}">${s}</button>`).join('')}</div>`;
  }
  const lim = G.phase === 'main' && !p.isAI ? `<div class="limits"${tip('Some things you can do only once per turn. This shows what you have used.')}>This turn: Energy ${p.energyDone ? '✔️' : '⬜'}${R().trainers ? ` · Supporter ${p.supporterDone ? '✔️' : '⬜'}` : ''}${R().retreat ? ` · Retreat ${p.retreatDone ? '✔️' : '⬜'}` : ''}</div>` : '';
  h += lim;
  h += `<details class="c-log"><summary>What happened so far</summary>${G.log.slice().reverse().map(l => `<div class="${l.cls || ''}">${l.text}</div>`).join('')}</details>`;
  el.innerHTML = h;
}

// ---------------- Input ----------------
function runAction(fn) {
  if (G.busy) return;
  G.busy = true; G.hl = null; UI.render();
  Promise.resolve().then(fn).catch(e => { console.error(e); UI.say('⚠️ Oops, something went wrong: ' + e.message); })
    .finally(() => { G.busy = false; UI.render(); });
}

async function humanRetreat(p) {
  const m = p.active, cost = topc(m).retreat;
  let toDiscard = [];
  const remaining = m.energy.slice();
  for (let k = 0; k < cost; k++) {
    const types = [...new Set(remaining.map(e => e.id))];
    let pick;
    if (types.length === 1) pick = remaining[0];
    else {
      pick = await UI.ask(`Retreating costs ${cost} Energy. Pick an Energy to discard (${k + 1} of ${cost}).`, types.map(id => ({ label: `${TYPES[CARDS[id].etype].icon} ${CARDS[id].name}`, value: remaining.find(e => e.id === id) })), { cancel: true });
      if (pick === null) return;
    }
    remaining.splice(remaining.indexOf(pick), 1); toDiscard.push(pick);
  }
  const to = await UI.ask(`Which Benched creature should come out and be your new Active creature?`, p.bench.map(b => ({ label: `${topc(b).art} ${topc(b).name} (${hpLeft(b)} HP)`, value: b, mon: b.uid })), { cancel: true });
  if (to === null) return;
  await actRetreat(p, to, toDiscard);
}

async function useSelOn(p, card, m) {
  G.sel = null;
  const c = def(card);
  if (c.kind === 'energy') await actEnergy(p, card, m);
  else if (c.kind === 'mon') await actEvolve(p, card, m);
  else await actTrainer(p, card, m);
}

function onClick(e) {
  if (!G) return;
  const optBtn = e.target.closest('[data-opt]');
  if (optBtn && G.pending) { const v = optBtn.dataset.opt; G.pending.resolve(v === 'cancel' ? null : G.pending.options[+v].value); return; }
  const monEl = e.target.closest('[data-mon]');
  if (monEl && G.pending) { const o = G.pending.options.find(o => o.mon === +monEl.dataset.mon); if (o) G.pending.resolve(o.value); return; }
  const sp = e.target.closest('[data-speed]');
  if (sp) { UI.speed = sp.dataset.speed; localStorage.setItem('cc-speed', UI.speed); UI.renderCoach(); return; }
  const discEl = e.target.closest('[data-discard]');
  if (discEl) { const p = G.players[+discEl.dataset.discard]; UI.say(`${p.name}'s discard pile: ${p.discard.length ? p.discard.map(c => def(c).name).join(', ') : 'empty'}.`); return; }

  // Setup placing
  if (G.phase === 'place' && G.placing) {
    const p = G.placing;
    if (e.target.closest('#placeDone') && p.active) { G.placeDone(); return; }
    const cEl = e.target.closest('[data-card]');
    if (cEl) {
      const card = p.hand.find(c => c.uid === +cEl.dataset.card);
      if (!isBasic(def(card))) { UI.say(`⛔ <b>${def(card).name}</b> isn't a Basic creature. Only Basic creatures can be put into play when you set up. ${def(card).kind === 'mon' ? `It evolves from ${CARDS[def(card).from].name}, so it has to wait.` : ''}`); return; }
      if (!p.active) { removeFromHand(p, card); p.active = makeMon(card); UI.say(`<b>${def(card).name}</b> is your Active creature! (In the real game it goes face down for now.) Now you may put more Basic creatures on your Bench, or click Done.`); }
      else if (p.bench.length < 5) { removeFromHand(p, card); p.bench.push(makeMon(card)); UI.say(`<b>${def(card).name}</b> goes on your Bench.`); }
      else UI.say('Your Bench is full! 5 is the most.');
      UI.render(); return;
    }
    if (monEl) {
      const uid = +monEl.dataset.mon;
      const bm = p.bench.find(m => m.uid === uid);
      if (bm) { p.bench.splice(p.bench.indexOf(bm), 1); p.hand.push(bm.cards[0]); }
      else if (p.active && p.active.uid === uid) { p.hand.push(p.active.cards[0]); p.active = p.bench.length ? p.bench.shift() : null; }
      UI.render(); return;
    }
    return;
  }

  if (!isHumanTurn()) return;
  const p = cur();
  if (e.target.closest('#endTurn')) { runAction(() => endTurn()); return; }
  if (e.target.closest('#unsel')) { G.sel = null; UI.render(); return; }
  if (e.target.closest('#playSel') && G.sel) { const c = G.sel; G.sel = null; runAction(() => actTrainer(p, c)); return; }
  const atk = e.target.closest('[data-attack]');
  if (atk) { runAction(() => actAttack(p, +atk.dataset.attack)); return; }
  const btn = e.target.closest('[data-btn]');
  if (btn) {
    if (btn.dataset.btn === 'retreat') runAction(() => humanRetreat(p));
    if (btn.dataset.btn === 'stadium') runAction(() => actStadiumUse(p));
    return;
  }
  if (e.target.closest('#showMe')) {
    const a = aiPlan(p);
    G.hl = { cards: new Set(a.card ? [a.card.uid] : []), mons: new Set([a.mon, a.target, a.to].filter(Boolean).map(m => m.uid)) };
    if (a.t === 'attack' || a.t === 'end') UI.say(a.t === 'attack' ? `Look at the green ⚔️ attack button on the right. ${a.why}` : `Click "End my turn" on the right. ${a.why}`);
    UI.render(); return;
  }
  const actEl = e.target.closest('[data-act]');
  if (actEl) {
    const it = actionItems(p)[+actEl.dataset.act];
    G.hl = { cards: new Set((it.cards || []).map(c => c.uid)) };
    UI.render(); return;
  }
  const cEl = e.target.closest('[data-card]');
  if (cEl) {
    const card = p.hand.find(c => c.uid === +cEl.dataset.card);
    if (!card) return;
    if (G.sel === card) { G.sel = null; UI.render(); return; }
    const reason = handCardReason(p, card);
    if (reason) { G.sel = null; UI.say(`⛔ You can't play <b>${def(card).name}</b> right now. ${reason}`); UI.render(); return; }
    const c = def(card);
    if (isBasic(c)) { runAction(() => actBench(p, card)); return; }
    G.sel = card; G.hl = null;
    UI.render(); return;
  }
  if (monEl && G.sel) {
    const m = [...inPlay(p), ...inPlay(opp())].find(m => m.uid === +monEl.dataset.mon);
    if (m && cardTargets(p, G.sel).includes(m)) { const c = G.sel; runAction(() => useSelOn(p, c, m)); return; }
    UI.say(`That's not a place where ${def(G.sel).name} can go. Look for the glowing creatures.`);
  }
}

// Tooltips
function setupTooltips() {
  const tt = $('#tooltip');
  document.addEventListener('mouseover', e => {
    const el = e.target.closest('[data-tip]');
    if (!el || TIPS[+el.dataset.tip] === undefined) { tt.classList.remove('show'); return; }
    tt.innerHTML = TIPS[+el.dataset.tip];
    tt.classList.add('show');
  });
  document.addEventListener('mousemove', e => {
    if (!tt.classList.contains('show')) return;
    const w = tt.offsetWidth, h = tt.offsetHeight;
    let x = e.clientX + 16, y = e.clientY + 16;
    if (x + w > innerWidth - 8) x = e.clientX - w - 16;
    if (y + h > innerHeight - 8) y = e.clientY - h - 16;
    tt.style.left = Math.max(4, x) + 'px'; tt.style.top = Math.max(4, y) + 'px';
  });
  document.addEventListener('mouseleave', () => tt.classList.remove('show'));
}

// ---------------- Start screen ----------------
const DEFAULT_SETTINGS = { mode: 'ai', names: ['Mira', 'Computer'], decks: ['A', 'B'], rules: { ...LEVELS[0].rules }, prizes: 6 };
function loadSettings() { try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('cc-settings') || '{}') }; } catch { return { ...DEFAULT_SETTINGS }; } }

function showStart() {
  const s = loadSettings();
  const ov = $('#overlay');
  const deckOpts = sel => Object.entries(DECKS).map(([k, d]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${d.emoji} ${d.name}</option>`).join('');
  ov.innerHTML = `<div class="panel start">
    <h1>🌟 Critter Cards</h1>
    <p class="sub">Learn to play a creature battle card game by playing it. The coach on the right always tells you what you can do. <b>Hold the mouse over anything</b> to find out what it is.</p>
    <div class="row"><b>Who's playing?</b>
      <label><input type="radio" name="mode" value="ai" ${s.mode === 'ai' ? 'checked' : ''}> 🤖 Me against the computer</label>
      <label><input type="radio" name="mode" value="2p" ${s.mode === '2p' ? 'checked' : ''}> 👫 Two players, taking turns at the computer</label></div>
    <div class="row players">
      <div><b>Player 1</b><input id="n0" value="${s.names[0]}"><select id="d0">${deckOpts(s.decks[0])}</select></div>
      <div><b>Player 2</b><input id="n1" value="${s.mode === 'ai' ? 'Computer' : s.names[1]}"><select id="d1">${deckOpts(s.decks[1])}</select></div>
    </div>
    <div class="row"><b>Rules</b> <span class="small">Start with Level 1. Turn on more rules once you know the basics.</span>
      <div class="levels">${LEVELS.map((l, i) => `<button data-level="${i}">${l.name}</button>`).join('')}</div>
      <div class="rules">${Object.entries(RULE_INFO).map(([k, r]) => `<label title="${r.tip}"><input type="checkbox" data-rule="${k}" ${s.rules[k] ? 'checked' : ''}> <b>${r.label}</b> <span class="small">${r.tip}</span></label>`).join('')}</div>
      <div class="small">Always on, because they're the heart of the game: drawing a card each turn, the Active Spot and Bench, 1 Energy per turn, attacking, Knock Outs, Prize cards, mulligans, and no attacking on the very first turn.</div>
    </div>
    <div class="row"><b>Prize cards</b>
      <label><input type="radio" name="prizes" value="6" ${s.prizes === 6 ? 'checked' : ''}> 6 (the real game)</label>
      <label><input type="radio" name="prizes" value="3" ${s.prizes === 3 ? 'checked' : ''}> 3 (a shorter game)</label></div>
    <div class="decks small">${Object.values(DECKS).map(d => `<div>${d.emoji} <b>${d.name}</b>: ${d.blurb} 60 cards.</div>`).join('')}</div>
    <button class="go" id="startBtn">▶ Start the game!</button>
    <p class="small">These creatures and cards are made up for this game, but the rules work the same way as the real trading card games.</p>
  </div>`;
  ov.classList.add('show');
  ov.querySelectorAll('[name=mode]').forEach(r => r.onchange = () => { $('#n1').value = r.value === 'ai' ? 'Computer' : (s.names[1] === 'Computer' ? 'Dad' : s.names[1]); });
  ov.querySelectorAll('[data-level]').forEach(b => b.onclick = () => {
    const L = LEVELS[+b.dataset.level].rules;
    ov.querySelectorAll('[data-rule]').forEach(cb => cb.checked = L[cb.dataset.rule]);
  });
  $('#startBtn').onclick = () => {
    const ns = {
      mode: ov.querySelector('[name=mode]:checked').value,
      names: [$('#n0').value.trim() || 'Player 1', $('#n1').value.trim() || 'Player 2'],
      decks: [$('#d0').value, $('#d1').value],
      rules: Object.fromEntries([...ov.querySelectorAll('[data-rule]')].map(cb => [cb.dataset.rule, cb.checked])),
      prizes: +ov.querySelector('[name=prizes]:checked').value,
    };
    localStorage.setItem('cc-settings', JSON.stringify(ns));
    ov.classList.remove('show');
    startGame(ns);
  };
}

function startGame(settings) {
  newGame(settings);
  UI.feed = [];
  G.viewer = 0;
  UI.render();
  runAction(() => runSetup());
}

function rulesSummary() {
  const r = G.rules;
  return Object.entries(RULE_INFO).map(([k, v]) => `${r[k] ? '✅' : '⬜'} ${v.label}`).join('<br>');
}

function fitBoard() {
  const z = Math.max(0.55, Math.min(1.3, innerHeight / 880, (innerWidth - 370) / 1180));
  $('#board').style.zoom = z;
}
window.addEventListener('resize', fitBoard);
window.addEventListener('DOMContentLoaded', () => {
  fitBoard();
  document.addEventListener('click', onClick);
  setupTooltips();
  $('#newGame').onclick = () => showStart();
  $('#rulesBtn').onclick = () => { if (G) UI.say(`<b>Rules in this game:</b><br>${rulesSummary()}<br>To change them, click "New game".`); };
  if (FAST) return autotest(+new URLSearchParams(location.search).get('autotest') || 50);
  showStart();
});

// ---------------- Self-test: computer vs computer ----------------
async function autotest(n) {
  window.__results = [];
  const errors = [];
  for (let g = 0; g < n; g++) {
    const level = g % LEVELS.length;
    const s = { mode: 'ai', names: ['A', 'B'], decks: g % 2 ? ['A', 'B'] : ['B', 'A'], rules: { ...LEVELS[level].rules }, prizes: 6 };
    newGame(s);
    G.players[0].isAI = true; G.players[1].isAI = true;
    try {
      const p = runSetup();
      await Promise.race([p, sleep(20000).then(() => { throw new Error('timeout'); })]);
      if (!G.over) errors.push(`game ${g}: ended without a winner at turn ${G.turn}`);
      if (G.turn > 400) errors.push(`game ${g}: too long`);
      // card conservation: every card is somewhere
      const count = G.players.map(p => p.deck.length + p.hand.length + p.discard.length + p.prizes.length + inPlay(p).reduce((a, m) => a + m.cards.length + m.energy.length + (m.tool ? 1 : 0), 0) + (G.stadium && G.stadium.owner === p.idx ? 1 : 0));
      if (count[0] !== 60 || count[1] !== 60) errors.push(`game ${g}: card count ${count}`);
    } catch (e) { errors.push(`game ${g} (level ${level + 1}): ${e.message} ${e.stack}`); }
  }
  window.__done = { results: window.__results, errors };
}
