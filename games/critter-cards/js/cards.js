'use strict';
// Critter Cards: an original creature card game that uses the same basic rules
// as the big trading card games (Active Spot, Bench, one Energy per turn,
// evolving, Weakness/Resistance, Prize cards, Special Conditions).

const TYPES = {
  R: { name: 'Fire',      icon: '🔥', color: '#e4572e', light: '#fde3d8' },
  W: { name: 'Water',     icon: '💧', color: '#2f86de', light: '#d9ebfd' },
  L: { name: 'Lightning', icon: '⚡', color: '#e0a800', light: '#fff3c4' },
  F: { name: 'Fighting',  icon: '✊', color: '#a95a2a', light: '#f2e0d2' },
  P: { name: 'Psychic',   icon: '🌀', color: '#9452c2', light: '#efe1f8' },
  G: { name: 'Grass',     icon: '🌿', color: '#45a049', light: '#def2de' },
  C: { name: 'Colorless', icon: '⭐', color: '#8d8d8d', light: '#f1f1f1' },
};

// fx: extra things an attack does.
//   flipPlus: N   flip a coin; heads = N more damage
//   status: 'asleep'|'burned'|'confused'|'paralyzed'|'poisoned'   (flip: true = only on heads)
//   discard: N    discard N Energy from this creature
//   healSelf: N   heal N damage from this creature
const CARDS = {
  // ---------- Deck A: Blaze & Boulder (Fire + Fighting) ----------
  emberpup: { kind: 'mon', name: 'Emberpup', stage: 0, type: 'R', hp: 70, weak: 'W', resist: null, retreat: 1, art: '🐕',
    flavor: 'Its tail glows like a little campfire when it is happy.',
    attacks: [
      { name: 'Warm Nuzzle', cost: ['C'], damage: 10 },
      { name: 'Flame Fang', cost: ['R', 'C'], damage: 30 },
    ] },
  blazehound: { kind: 'mon', name: 'Blazehound', stage: 1, from: 'emberpup', type: 'R', hp: 110, weak: 'W', resist: null, retreat: 2, art: '🐺',
    flavor: 'It runs so fast that it leaves a trail of sparks.',
    attacks: [
      { name: 'Fire Dash', cost: ['R'], damage: 30 },
      { name: 'Blazing Charge', cost: ['R', 'R', 'C'], damage: 100, text: 'Discard an Energy from this creature.', fx: { discard: 1 } },
    ] },
  volcanine: { kind: 'mon', name: 'Volcanine', stage: 2, from: 'blazehound', type: 'R', hp: 170, weak: 'W', resist: null, retreat: 3, art: '🦁',
    flavor: 'When it roars, nearby volcanoes rumble back.',
    attacks: [
      { name: 'Heat Wave', cost: ['R', 'C'], damage: 60 },
      { name: 'Inferno Roar', cost: ['R', 'R', 'C', 'C'], damage: 180, text: 'Discard 2 Energy from this creature.', fx: { discard: 2 } },
    ] },
  sparkbug: { kind: 'mon', name: 'Sparkbug', stage: 0, type: 'R', hp: 50, weak: 'W', resist: null, retreat: 1, art: '🐞',
    flavor: 'Its spots are warm, like little toasty coals.',
    attacks: [
      { name: 'Hot Wings', cost: ['R'], damage: 10, text: "Flip a coin. If heads, your opponent's Active creature is now Burned.", fx: { status: 'burned', flip: true } },
    ] },
  cindermoth: { kind: 'mon', name: 'Cindermoth', stage: 1, from: 'sparkbug', type: 'R', hp: 90, weak: 'W', resist: null, retreat: 1, art: '🦋',
    flavor: 'The dust on its wings is hot enough to toast marshmallows.',
    attacks: [
      { name: 'Scorching Dust', cost: ['R', 'C'], damage: 40, text: "Your opponent's Active creature is now Burned.", fx: { status: 'burned' } },
    ] },
  pebblit: { kind: 'mon', name: 'Pebblit', stage: 0, type: 'F', hp: 80, weak: 'P', resist: null, retreat: 2, art: '🪨',
    flavor: 'It naps in riverbeds and looks just like a stone.',
    attacks: [
      { name: 'Rock Toss', cost: ['F'], damage: 20 },
      { name: 'Tumble', cost: ['F', 'C'], damage: 30, dmgText: '30+', text: 'Flip a coin. If heads, this attack does 30 more damage.', fx: { flipPlus: 30 } },
    ] },
  rockmole: { kind: 'mon', name: 'Rockmole', stage: 1, from: 'pebblit', type: 'F', hp: 130, weak: 'P', resist: 'L', retreat: 3, art: '🦔',
    flavor: 'It digs tunnels so deep that lightning cannot reach it.',
    attacks: [
      { name: 'Dig Strike', cost: ['F', 'C'], damage: 50 },
      { name: 'Quake Stomp', cost: ['F', 'F', 'C'], damage: 90, text: "Your opponent's Active creature is now Confused.", fx: { status: 'confused' } },
    ] },
  magmaroo: { kind: 'mon', name: 'Magmaroo ex', stage: 0, ex: true, type: 'R', hp: 200, weak: 'W', resist: null, retreat: 2, art: '🦘',
    flavor: 'Each hop leaves a glowing footprint in the ground.',
    attacks: [
      { name: 'Hot Hop', cost: ['R'], damage: 30 },
      { name: 'Lava Burst', cost: ['R', 'R', 'C'], damage: 140 },
    ] },

  // ---------- Deck B: Splash & Spark (Water + Lightning) ----------
  splashling: { kind: 'mon', name: 'Splashling', stage: 0, type: 'W', hp: 70, weak: 'L', resist: null, retreat: 1, art: '🐟',
    flavor: 'It loves puddles and jumps in every single one.',
    attacks: [
      { name: 'Splash', cost: ['C'], damage: 10 },
      { name: 'Water Gun', cost: ['W', 'C'], damage: 30 },
    ] },
  tidefin: { kind: 'mon', name: 'Tidefin', stage: 1, from: 'splashling', type: 'W', hp: 110, weak: 'L', resist: null, retreat: 2, art: '🐬',
    flavor: 'It rides the waves and whistles to its friends.',
    attacks: [
      { name: 'Wave Slap', cost: ['W'], damage: 30 },
      { name: 'Riptide', cost: ['W', 'W', 'C'], damage: 90 },
    ] },
  tsunamaw: { kind: 'mon', name: 'Tsunamaw', stage: 2, from: 'tidefin', type: 'W', hp: 170, weak: 'L', resist: null, retreat: 3, art: '🐋',
    flavor: 'One flick of its tail makes a wave as tall as a house.',
    attacks: [
      { name: 'Aqua Jet', cost: ['W', 'C'], damage: 60 },
      { name: 'Giant Wave', cost: ['W', 'W', 'C', 'C'], damage: 160, text: 'Heal 30 damage from this creature.', fx: { healSelf: 30 } },
    ] },
  snoozle: { kind: 'mon', name: 'Snoozle', stage: 0, type: 'W', hp: 100, weak: 'L', resist: null, retreat: 3, art: '🦭',
    flavor: 'It sings lullabies so sweet that everyone yawns.',
    attacks: [
      { name: 'Lullaby Splash', cost: ['W', 'C'], damage: 20, text: "Your opponent's Active creature is now Asleep.", fx: { status: 'asleep' } },
      { name: 'Belly Flop', cost: ['W', 'W', 'C'], damage: 70 },
    ] },
  zappit: { kind: 'mon', name: 'Zappit', stage: 0, type: 'L', hp: 60, weak: 'F', resist: null, retreat: 1, art: '🦎',
    flavor: 'It crackles with static when you pet it.',
    attacks: [
      { name: 'Zap', cost: ['L'], damage: 10 },
      { name: 'Static Hop', cost: ['L', 'C'], damage: 30 },
    ] },
  voltail: { kind: 'mon', name: 'Voltail', stage: 1, from: 'zappit', type: 'L', hp: 100, weak: 'F', resist: null, retreat: 1, art: '🐉',
    flavor: 'Its tail is a lightning rod. It loves thunderstorms.',
    attacks: [
      { name: 'Thunder Tail', cost: ['L', 'C'], damage: 40, text: "Flip a coin. If heads, your opponent's Active creature is now Paralyzed.", fx: { status: 'paralyzed', flip: true } },
      { name: 'Shock Bolt', cost: ['L', 'L', 'C'], damage: 100, text: 'Discard an Energy from this creature.', fx: { discard: 1 } },
    ] },
  glowjelly: { kind: 'mon', name: 'Glowjelly', stage: 0, type: 'L', hp: 70, weak: 'F', resist: null, retreat: 1, art: '🦑',
    flavor: 'It glows in the dark ocean like a tiny lamp.',
    attacks: [
      { name: 'Sting Zap', cost: ['L'], damage: 10, text: "Your opponent's Active creature is now Poisoned.", fx: { status: 'poisoned' } },
    ] },
  stormwing: { kind: 'mon', name: 'Stormwing ex', stage: 0, ex: true, type: 'L', hp: 190, weak: 'L', resist: 'F', retreat: 2, art: '🦅',
    flavor: 'It flies above the clouds, where punches cannot reach it.',
    attacks: [
      { name: 'Gust', cost: ['C'], damage: 20 },
      { name: 'Storm Dive', cost: ['L', 'L', 'C'], damage: 140 },
    ] },

  // ---------- Energy ----------
  eR: { kind: 'energy', etype: 'R', name: 'Fire Energy' },
  eW: { kind: 'energy', etype: 'W', name: 'Water Energy' },
  eL: { kind: 'energy', etype: 'L', name: 'Lightning Energy' },
  eF: { kind: 'energy', etype: 'F', name: 'Fighting Energy' },

  // ---------- Trainers ----------
  berry: { kind: 'trainer', ttype: 'item', name: 'Berry Snack', art: '🍓', effect: 'heal30',
    text: 'Heal 30 damage from 1 of your creatures.' },
  whistle: { kind: 'trainer', ttype: 'item', name: 'Swap Whistle', art: '📯', effect: 'switch',
    text: 'Switch your Active creature with 1 of your Benched creatures.' },
  basket: { kind: 'trainer', ttype: 'item', name: 'Nest Basket', art: '🧺', effect: 'nest',
    text: 'Search your deck for a Basic creature and put it onto your Bench. Then, shuffle your deck.' },
  recycler: { kind: 'trainer', ttype: 'item', name: 'Energy Recycler', art: '♻️', effect: 'recycle',
    text: 'Put up to 2 basic Energy cards from your discard pile into your hand.' },
  band: { kind: 'trainer', ttype: 'tool', name: 'Power Band', art: '💪', effect: 'band',
    text: "The attacks of the creature this card is attached to do 10 more damage to your opponent's Active creature (before applying Weakness and Resistance)." },
  bigdraw: { kind: 'trainer', ttype: 'supporter', name: 'Big Draw', art: '🧑‍🏫', effect: 'bigdraw',
    text: 'Discard your hand and draw 7 cards.' },
  helper: { kind: 'trainer', ttype: 'supporter', name: 'Friendly Helper', art: '🧒', effect: 'draw3',
    text: 'Draw 3 cards.' },
  challenge: { kind: 'trainer', ttype: 'supporter', name: 'Bold Challenge', art: '📣', effect: 'gust',
    text: "Switch in 1 of your opponent's Benched creatures to the Active Spot." },
  picnic: { kind: 'trainer', ttype: 'stadium', name: 'Picnic Park', art: '🧺', effect: 'picnic',
    text: "Once during each player's turn, that player may heal 10 damage from their Active creature." },
  lighthouse: { kind: 'trainer', ttype: 'stadium', name: 'Lucky Lighthouse', art: '🗼', effect: 'lighthouse',
    text: "Once during each player's turn, that player may flip a coin. If heads, they draw a card." },
};
for (const [id, c] of Object.entries(CARDS)) c.id = id;

const DECKS = {
  A: {
    name: 'Blaze & Boulder', types: ['R', 'F'], emoji: '🔥✊',
    blurb: 'Fire and Fighting creatures. Strong attacks and Burns.',
    mons: [['emberpup', 4], ['blazehound', 3], ['volcanine', 2], ['sparkbug', 3], ['cindermoth', 2], ['pebblit', 4], ['rockmole', 2], ['magmaroo', 1]],
    energy: [['eR', 13], ['eF', 11]],
    stadium: 'picnic',
  },
  B: {
    name: 'Splash & Spark', types: ['W', 'L'], emoji: '💧⚡',
    blurb: 'Water and Lightning creatures. Sleep, Poison and Paralysis.',
    mons: [['splashling', 4], ['tidefin', 3], ['tsunamaw', 2], ['snoozle', 3], ['zappit', 4], ['voltail', 2], ['glowjelly', 2], ['stormwing', 1]],
    energy: [['eW', 13], ['eL', 11]],
    stadium: 'lighthouse',
  },
};
const TRAINER_LIST = [['berry', 3], ['whistle', 2], ['basket', 2], ['recycler', 1], ['band', 1], ['bigdraw', 2], ['helper', 2], ['challenge', 1]];

// Every deck is 60 cards. When a rule is turned off, the cards that use it are
// swapped for simpler ones so the deck still has 60.
function deckList(key, rules) {
  const d = DECKS[key];
  const list = [];
  const basicsInDeck = d.mons.filter(([id]) => CARDS[id].stage === 0 && !CARDS[id].ex).map(([id]) => id);
  const basicOf = id => { let c = CARDS[id]; while (c.from) c = CARDS[c.from]; return c.id; };
  for (const [id, n] of d.mons) {
    const c = CARDS[id];
    let use = id;
    if (c.stage > 0 && !rules.evolution) use = basicOf(id);
    if (c.ex && !rules.ex) use = basicsInDeck[0];
    for (let i = 0; i < n; i++) list.push(use);
  }
  for (const [id, n] of d.energy) for (let i = 0; i < n; i++) list.push(id);
  if (rules.trainers) {
    for (const [id, n] of TRAINER_LIST) for (let i = 0; i < n; i++) list.push(id);
    list.push(d.stadium);
  } else {
    // 15 trainer slots become 7 more Basic creatures and 8 more Energy.
    for (let i = 0; i < 7; i++) list.push(basicsInDeck[i % basicsInDeck.length]);
    for (let i = 0; i < 8; i++) list.push(d.energy[i % 2][0]);
  }
  return list;
}
