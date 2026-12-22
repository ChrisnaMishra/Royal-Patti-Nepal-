const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const inlineScript = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n');
assert.ok(inlineScript.includes('function newHand()'), 'game script should include newHand()');

class FakeElement {
  constructor(id = '') {
    this.id = id;
    this.textContent = '';
    this.value = '';
    this.className = '';
    this.disabled = false;
    this.children = [];
    this._innerHTML = '';
    this.handlers = {};
    this.classList = { toggle: () => {} };
    this.attributes = {};
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  set innerHTML(value) { this._innerHTML = value; this.children = []; }
  get innerHTML() { return this._innerHTML; }
  appendChild(child) { this.children.push(child); return child; }
  addEventListener(name, fn) { this.handlers[name] = fn; }
  showModal() { this.open = true; }
  close() { this.open = false; }
}

function bootGame(storage = new Map()) {
  const elements = new Map();
  const getElementById = id => {
    if (!elements.has(id)) elements.set(id, new FakeElement(id));
    return elements.get(id);
  };
  const document = {
    getElementById,
    createElement: tag => new FakeElement(tag)
  };
  const context = {
    document,
    navigator: {},
    localStorage: {
      getItem: key => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    },
    Math,
    Number,
    Array,
    String,
    alert: () => {},
    console
  };
  vm.createContext(context);
  vm.runInContext(inlineScript + '\nthis.__state = () => ({chips, played, wins, round, finished, myCards, botHands, deck});', context);
  return { context, get: getElementById, state: () => context.__state() };
}

test('guest can start a round with three cards and three computer hands', () => {
  const game = bootGame();
  game.get('playerName').value = 'Test Player';
  game.get('guestBtn').onclick();
  assert.equal(game.get('welcomeTitle').textContent, 'Welcome, Test Player');
  game.get('startBtn').onclick();
  const state = game.state();
  assert.equal(state.round, 1);
  assert.equal(state.myCards.length, 3);
  assert.equal(state.botHands.length, 3);
  assert.ok(state.botHands.every(hand => hand.length === 3));
  assert.equal(game.get('roundBadge').textContent, 'PRACTICE ROUND 1');
  assert.equal(game.get('playBtn').disabled, false);
});

test('reveal completes a round only once and disables repeat actions', () => {
  const game = bootGame();
  game.get('guestBtn').onclick();
  game.get('startBtn').onclick();
  const initial = game.state();
  game.get('playBtn').onclick();
  const afterFirstReveal = game.state();
  const pointsAfterFirstReveal = afterFirstReveal.chips;
  assert.equal(afterFirstReveal.played, 1);
  assert.equal(afterFirstReveal.finished, true);
  assert.equal(game.get('playBtn').disabled, true);
  assert.equal(game.get('seeBtn').disabled, true);
  game.get('playBtn').onclick();
  assert.equal(game.state().played, 1);
  assert.equal(game.state().chips, pointsAfterFirstReveal);
  assert.ok(game.get('message').textContent.includes('Round') || game.get('message').textContent.includes('hand') || game.get('message').textContent.includes('player') || game.get('message').textContent.includes('tied') || game.get('message').textContent.includes('beat'));
  assert.equal(initial.chips, 1000);
});

test('starting another round resets finished state and deals fresh hands', () => {
  const game = bootGame();
  game.get('guestBtn').onclick();
  game.get('startBtn').onclick();
  game.get('playBtn').onclick();
  game.get('newHandBtn').onclick();
  const state = game.state();
  assert.equal(state.round, 2);
  assert.equal(state.finished, false);
  assert.equal(state.myCards.length, 3);
  assert.equal(state.botHands.length, 3);
  assert.equal(game.get('playBtn').disabled, false);
  assert.equal(game.get('roundBadge').textContent, 'PRACTICE ROUND 2');
});

test('cards start face-down and See hand reveals them without completing the round', () => {
  const game = bootGame();
  game.get('guestBtn').onclick();
  game.get('startBtn').onclick();
  assert.equal(game.get('hand').children.length, 3);
  assert.ok(game.get('hand').children.every(card => card.className === 'back'));
  game.get('seeBtn').onclick();
  const state = game.state();
  assert.equal(state.finished, false);
  assert.equal(state.played, 0);
  assert.match(game.get('handLabel').textContent, /YOUR HAND/);
  assert.ok(game.get('hand').children.every(card => card.className.includes('card')));
  assert.equal(game.get('seeBtn').disabled, true);
  assert.equal(game.get('playBtn').disabled, false);
});

test('Reveal & compare exposes the player cards even if they were not seen first', () => {
  const game = bootGame();
  game.get('guestBtn').onclick();
  game.get('startBtn').onclick();
  assert.ok(game.get('hand').children.every(card => card.className === 'back'));
  game.get('playBtn').onclick();
  assert.ok(game.get('hand').children.every(card => card.className.includes('card')));
  assert.equal(game.state().finished, true);
});

test('practice bonus is reflected in both displayed balances', () => {
  const game = bootGame();
  assert.equal(game.state().chips, 1000);
  game.get('bonusBtn').onclick();
  assert.equal(game.state().chips, 1100);
  assert.equal(game.get('chipCount').textContent, '1,100');
  assert.equal(game.get('lobbyChips').textContent, '1,100');
  assert.equal(game.get('bonusBtn').disabled, true);
});


test('guest profile, practice points, and statistics survive a reload', () => {
  const storage = new Map();
  const first = bootGame(storage);
  first.get('playerName').value = 'Krishna';
  first.get('guestBtn').onclick();
  first.get('startBtn').onclick();
  first.get('playBtn').onclick();

  const saved = JSON.parse(storage.get('royalPattiProfile'));
  assert.equal(saved.player, 'Krishna');
  assert.equal(saved.played, 1);
  assert.equal(saved.hasProfile, true);

  const reloaded = bootGame(storage);
  const restored = reloaded.state();
  assert.equal(restored.chips, saved.chips);
  assert.equal(restored.played, 1);
  assert.equal(restored.wins, saved.wins);
  assert.equal(reloaded.get('welcomeTitle').textContent, 'Welcome, Krishna');
});

test('daily reward remains claimed after a reload', () => {
  const storage = new Map();
  const first = bootGame(storage);
  first.get('guestBtn').onclick();
  first.get('bonusBtn').onclick();
  assert.equal(first.state().chips, 1100);

  const reloaded = bootGame(storage);
  assert.equal(reloaded.state().chips, 1100);
  assert.equal(reloaded.get('bonusBtn').disabled, true);
  assert.equal(reloaded.get('bonusBtn').textContent, 'BONUS CLAIMED');
});

test('logging out does not reopen the previous guest session on reload', () => {
  const storage = new Map();
  const first = bootGame(storage);
  first.get('playerName').value = 'Guest One';
  first.get('guestBtn').onclick();
  first.get('logoutBtn').onclick();

  const reloaded = bootGame(storage);
  assert.equal(reloaded.get('welcomeTitle').textContent, '');
  assert.equal(JSON.parse(storage.get('royalPattiProfile')).hasProfile, false);
});


test('a dealt round uses twelve distinct physical cards from a standard 52-card deck', () => {
  const game = bootGame();
  game.get('guestBtn').onclick();
  game.get('startBtn').onclick();
  const state = game.state();
  const dealt = [...state.myCards, ...state.botHands.flat()];
  const physicalCards = dealt.map(card => card.v + ':' + card.s);
  assert.equal(state.deck.length, 40);
  assert.equal(dealt.length, 12);
  assert.equal(new Set(physicalCards).size, 12);
  assert.ok(dealt.every(card => Number.isInteger(card.v) && card.v >= 2 && card.v <= 14));
  assert.ok(dealt.every(card => ['♠', '♥', '♦', '♣'].includes(card.s)));
});
