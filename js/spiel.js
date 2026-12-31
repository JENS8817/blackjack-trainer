/* Black Jack – Spiel mit Trainerfunktion */
(function () {
  'use strict';
  const BJ = window.BJStrategie;
  const STORE_KEY = 'bjSpielV1';
  const SUITS = [['♠', 'black'], ['♣', 'black'], ['♥', 'red'], ['♦', 'red']];
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const CHIPS = [[5, '#f5f5f4'], [10, '#60a5fa'], [25, '#4ade80'], [50, '#f87171'], [100, '#a1a1aa']];
  const MOVE_NAMES = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split', R: 'Aufgeben' };
  const MOVE_LONG = { H: 'Hit (Ziehen)', S: 'Stand (Halten)', D: 'Double (Verdoppeln)', P: 'Split (Teilen)', R: 'Aufgeben (Surrender)' };

  // ---------- Regel-Presets ----------
  const PRESETS = {
    'Bayern (Spielbanken Bayern)': { decks: 6, h17: false, holeCard: 'enhc', double: '9-11', das: true, maxHands: 99, rsa: false, hitSplitAces: false, surrender: false, bjPays: 1.5, insurance: true, minBet: 5, maxBet: 500 },
    'Europa (Standard)': { decks: 6, h17: false, holeCard: 'enhc', double: 'any', das: true, maxHands: 4, rsa: false, hitSplitAces: false, surrender: false, bjPays: 1.5, insurance: true, minBet: 5, maxBet: 500 },
    'USA – Las Vegas Strip': { decks: 6, h17: true, holeCard: 'peek', double: 'any', das: true, maxHands: 4, rsa: false, hitSplitAces: false, surrender: true, bjPays: 1.5, insurance: true, minBet: 10, maxBet: 1000 },
    'USA – Atlantic City': { decks: 8, h17: false, holeCard: 'peek', double: 'any', das: true, maxHands: 4, rsa: false, hitSplitAces: false, surrender: true, bjPays: 1.5, insurance: true, minBet: 10, maxBet: 1000 },
    'USA – 6:5-Tisch (Vorsicht)': { decks: 6, h17: true, holeCard: 'peek', double: 'any', das: true, maxHands: 4, rsa: false, hitSplitAces: false, surrender: false, bjPays: 1.2, insurance: true, minBet: 5, maxBet: 500 }
  };
  const DEFAULT_PRESET = 'Bayern (Spielbanken Bayern)';

  // ---------- Zustand ----------
  let store = {
    rulesName: DEFAULT_PRESET,
    rules: Object.assign({}, PRESETS[DEFAULT_PRESET]),
    customPresets: {},
    settings: { feedback: true, tipButton: true, learnMode: false, confirmDeviation: false, startCapital: 500, fast: false, boxes: 3, showTotals: true },
    session: null,
    sessions: [],
    lastBets: []
  };
  let strat = null;
  let R = null;              // laufende Runde
  const MAX_BOXES = 5;
  const UNLIMITED = 99;      // "unbegrenzt teilen"
  function nBoxes() { return Math.min(MAX_BOXES, Math.max(1, store.settings.boxes || 3)); }
  function zeros() { const a = []; for (let i = 0; i < nBoxes(); i++) a.push(0); return a; }
  function fitBets(a) { const z = zeros(); for (let i = 0; i < z.length; i++) z[i] = (a && a[i]) || 0; return z; }
  let pendingBets = [0, 0, 0];
  let selectedChip = 5;
  let busy = false;          // während der Dealer zieht
  let quiet = false;         // nur für automatische Tests: keine Darstellung

  function save() { if (quiet) return; try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* ohne Speicher weiter */ } }
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE_KEY));
      if (d && d.rules) {
        store = Object.assign(store, d);
        store.settings = Object.assign({ feedback: true, tipButton: true, learnMode: false, confirmDeviation: false, startCapital: 500, fast: false, boxes: 3, showTotals: true }, d.settings || {});
      }
    } catch (e) { /* nichts gespeichert */ }
  }

  function newSession() {
    store.session = {
      start: Date.now(), startCapital: store.settings.startCapital, bankroll: store.settings.startCapital,
      rulesName: store.rulesName, rounds: 0, hands: 0, wins: 0, losses: 0, pushes: 0, bjs: 0, wagered: 0,
      decisions: 0, correct: 0, errorCost: 0, errors: {}, history: [store.settings.startCapital]
    };
  }
  function archiveSession() {
    const s = store.session;
    if (s && s.rounds > 0) {
      store.sessions.unshift({
        start: s.start, end: Date.now(), rulesName: s.rulesName, startCapital: s.startCapital, bankroll: s.bankroll,
        rounds: s.rounds, hands: s.hands, decisions: s.decisions, correct: s.correct, errorCost: s.errorCost, wagered: s.wagered
      });
      store.sessions = store.sessions.slice(0, 30);
    }
  }

  // ---------- Hilfen ----------
  const $ = function (id) { return document.getElementById(id); };
  function euro(x, sign) {
    const v = Math.round(x * 100) / 100;
    const s = Math.abs(v).toFixed(Math.abs(v % 1) > 0.001 ? 2 : 0).replace('.', ',');
    return (v < 0 ? '−' : (sign && v > 0 ? '+' : '')) + s + ' €';
  }
  function pct(x) { return (x * 100).toFixed(2).replace('.', ',') + ' %'; }
  function cardVal(c) { return c.r === 'A' ? 11 : (['J', 'Q', 'K', '10'].indexOf(c.r) >= 0 ? 10 : parseInt(c.r, 10)); }
  function vals(cards) { return cards.map(cardVal); }
  function evalCards(cards) { return BJ.totalOf(vals(cards)); }
  function delay() { return store.settings.fast || quiet ? 0 : 380; }
  function wait(ms) { return ms ? new Promise(function (r) { setTimeout(r, ms); }) : Promise.resolve(); }
  function rulesFull() { return Object.assign({}, BJ.DEFAULT_RULES, store.rules); }

  // ---------- CSM: nach jeder Runde kommen alle Karten zurück ----------
  function newShoe(decks) {
    const a = [];
    for (let d = 0; d < decks; d++) for (let s = 0; s < 4; s++) RANKS.forEach(function (r) { a.push({ r: r, s: s }); });
    return a;
  }
  function draw() {
    const i = Math.floor(Math.random() * R.shoe.length);
    const c = R.shoe[i];
    R.shoe[i] = R.shoe[R.shoe.length - 1];
    R.shoe.pop();
    return c;
  }

  // ---------- Darstellung ----------
  function cardHTML(c) {
    if (!c) return '<div class="card back" aria-label="Verdeckte Karte"></div>';
    const s = SUITS[c.s];
    // Nur Wert oben links und ein Farbsymbol in der Mitte: übersichtlicher, Werte größer
    return '<div class="card ' + s[1] + '" aria-label="' + c.r + ' ' + s[0] + '">' +
      '<span class="rank' + (c.r === '10' ? ' ten' : '') + '">' + c.r + '</span>' +
      '<span class="center">' + s[0] + '</span></div>';
  }
  function totalsVisible() { return store.settings.showTotals || !R || R.phase === 'done'; }
  function totalLabel(cards) {
    const e = evalCards(cards);
    if (cards.length === 2 && e.total === 21) return 'BJ';
    return (e.soft && e.total < 21 ? 'Soft ' : '') + e.total;
  }

  function rulesSummary(r) {
    const hole = { peek: 'US-Regel (Dealer prüft BJ)', enhc: 'EU-Regel (keine verdeckte Karte)', obo: 'EU-Regel, nur Grundeinsatz verloren' }[r.holeCard];
    const dbl = { any: 'Verdoppeln immer', '9-11': 'Verdoppeln 9–11', '10-11': 'Verdoppeln 10–11' }[r.double];
    const pays = r.bjPays === 1.5 ? '3:2' : (r.bjPays === 1.2 ? '6:5' : '1:1');
    return r.decks + ' Decks · ' + (r.h17 ? 'H17' : 'S17') + ' · ' + hole + ' · ' + dbl + (r.das ? ' · DAS' : ' · kein DAS') +
      (r.maxHands >= UNLIMITED ? ' · Teilen unbegrenzt' : ' · Teilen bis ' + r.maxHands + ' Hände') + (r.surrender ? ' · Aufgeben' : '') + ' · BJ ' + pays + ' · Einsatz ' + r.minBet + '–' + r.maxBet + ' €';
  }

  function renderTop() {
    const s = store.session;
    const avail = s.bankroll - (R && R.phase !== 'done' ? 0 : pendingBets.reduce(function (a, b) { return a + b; }, 0));
    $('bankBadge').textContent = 'Guthaben: ' + euro(avail);
    // Einsätze, die gerade auf dem Tisch liegen, zählen noch nicht als Verlust
    let inPlay = 0;
    if (R && R.phase !== 'done') R.boxes.forEach(function (bx) { inPlay += bx.insurance; bx.hands.forEach(function (h) { if (!h.settled) inPlay += h.bet; }); });
    const net = s.bankroll + inPlay - s.startCapital;
    const nb = $('netBadge');
    nb.textContent = 'Sitzung: ' + euro(net, true);
    nb.className = 'stat-badge' + (net > 0 ? ' plus' : (net < 0 ? ' minus' : ''));
    $('rulesLine').textContent = store.rulesName + ': ' + rulesSummary(store.rules) + ' · Bankvorteil ca. ' + pct(strat.houseEdge);
  }

  function render() {
    if (quiet) return;
    renderTop();
    // Dealer
    if (R) {
      const shown = R.dealer.slice();
      const hidden = R.holeHidden;
      $('dealerCards').innerHTML = shown.map(function (c, i) { return (hidden && i === 1) ? cardHTML(null) : cardHTML(c); }).join('');
      $('dealerVal').textContent = !totalsVisible() ? '' : (hidden || R.dealer.length === 1 ? BJ.upLabel(cardVal(R.dealer[0])) : totalLabel(R.dealer));
    } else {
      $('dealerCards').innerHTML = '';
      $('dealerVal').textContent = '';
    }
    // Boxen
    let html = '';
    const betting = !R || R.phase === 'done';
    const count = betting ? nBoxes() : R.boxes.length;
    const boxesEl = $('boxes');
    boxesEl.style.gridTemplateColumns = 'repeat(' + count + ', minmax(0, 1fr))';
    boxesEl.classList.toggle('many', count >= 4);
    boxesEl.classList.toggle('single', count === 1);
    for (let b = 0; b < count; b++) {
      const bx = R && R.boxes[b] && R.boxes[b].hands.length ? R.boxes[b] : null;
      const showHands = bx && (!betting || R.showResults);
      const chip = betting ? pendingBets[b] : (bx ? bx.bet : 0);
      html += '<div class="box' + (chip > 0 ? ' has-bet' : '') + (betting ? '' : ' playing') + '" data-box="' + b + '">';
      html += '<div class="box-title">Box ' + (b + 1) + '</div>';
      if (chip > 0) html += '<span class="chip">' + euro(chip) + '</span>';
      else if (betting) html += '<span class="chip empty">Setzen</span>';
      if (showHands) {
        if (bx.insurance > 0) html += '<div class="hand-meta">Versichert: ' + euro(bx.insurance) + '</div>';
        bx.hands.forEach(function (h, hi) {
          const active = R.phase === 'play' && R.active && R.active[0] === b && R.active[1] === hi;
          html += '<div class="hand' + (active ? ' active' : '') + '">';
          html += '<div class="cards-row c' + Math.min(h.cards.length, 6) + '">' + h.cards.map(cardHTML).join('') + '</div>';
          html += '<div class="hand-meta">' + (totalsVisible() ? '<span class="hand-value">' + totalLabel(h.cards) + '</span>' : '') +
            (bx.hands.length > 1 || h.doubled ? '<span>' + euro(h.bet) + '</span>' : '') + '</div>';
          if (h.result) html += '<span class="result ' + h.result.cls + '">' + h.result.text + '</span>';
          html += '</div>';
        });
      }
      html += '</div>';
    }
    $('boxes').innerHTML = html;
    renderControls();
  }

  function setFeedback(cls, html) {
    if (quiet) return;
    const f = $('feedback');
    f.className = 'feedback-box' + (cls ? ' ' + cls : '');
    f.innerHTML = html;
  }

  // ---------- Steuerung ----------
  function renderControls() {
    const c = $('controls');
    if (!R || R.phase === 'done') {
      const total = pendingBets.reduce(function (a, b) { return a + b; }, 0);
      const s = store.session;
      const bankrupt = total === 0 && s.bankroll < store.rules.minBet;
      let h = '<div class="chips">' + CHIPS.map(function (ch) {
        return '<button class="chip-btn' + (selectedChip === ch[0] ? ' sel' : '') + '" style="background:' + ch[1] + '" data-chip="' + ch[0] + '">' + ch[0] + '</button>';
      }).join('') + '</div>';
      h += '<div class="hint">Chip wählen, dann eine oder mehrere Boxen antippen.</div>';
      h += '<div class="row three"><button class="action-btn btn-ghost" id="btnClear">Löschen</button>' +
        '<button class="action-btn btn-ghost" id="btnRebet">Wie zuletzt</button>' +
        '<button class="action-btn btn-main" id="btnDeal"' + (total > 0 ? '' : ' disabled') + '>Geben</button></div>';
      if (bankrupt) h = '<button class="action-btn btn-main" id="btnNewSession">Guthaben aufgebraucht – neue Sitzung starten</button>';
      c.innerHTML = h;
      return;
    }
    if (busy) { c.innerHTML = '<div class="hint">Dealer ist am Zug …</div>'; return; }
    if (R.phase === 'insurance') {
      const q = R.insQueue[0];
      const bx = R.boxes[q];
      const isBJ = bx.hands[0].natural;
      const cost = bx.bet / 2;
      const canPay = store.session.bankroll >= cost;
      c.innerHTML = '<div class="hint">Box ' + (q + 1) + ': ' + (isBJ ? 'Du hast Black Jack. Even Money (1:1 sofort) nehmen?' : 'Der Dealer zeigt ein Ass. Versicherung für ' + euro(cost) + '?') + '</div>' +
        '<div class="row"><button class="action-btn btn-ghost" id="insYes"' + (isBJ || canPay ? '' : ' disabled') + '>' + (isBJ ? 'Even Money' : 'Versichern') + '</button>' +
        '<button class="action-btn btn-main" id="insNo">' + (isBJ ? 'Nein, weiter' : 'Keine Versicherung') + '</button></div>';
      return;
    }
    if (R.phase === 'play') {
      const av = allowedMoves();
      const rec = (store.settings.learnMode) ? decision().best : null;
      const btn = function (m, cls, label) {
        return '<button class="action-btn ' + cls + (rec === m ? ' recommended' : '') + '" data-move="' + m + '"' + (av.indexOf(m) >= 0 ? '' : ' disabled') + '>' + label + '</button>';
      };
      let h = '<div class="row">' + btn('H', 'btn-hit', 'Hit') + btn('S', 'btn-stand', 'Stand') + btn('D', 'btn-double', 'Double') + btn('P', 'btn-split', 'Split') + '</div>';
      if (store.rules.surrender) h += btn('R', 'btn-surr', 'Aufgeben (halber Einsatz zurück)');
      if (store.settings.tipButton) h += '<button class="action-btn btn-tip" id="btnTip">Tipp anzeigen</button>';
      c.innerHTML = h;
    }
  }

  // ---------- Runde ----------
  function deal() {
    const rules = rulesFull();
    pendingBets = fitBets(pendingBets);
    const bets = pendingBets.slice();
    const total = bets.reduce(function (a, b) { return a + b; }, 0);
    if (total === 0) return;
    for (let b = 0; b < bets.length; b++) {
      if (bets[b] > 0 && bets[b] < rules.minBet) { setFeedback('err', 'Box ' + (b + 1) + ': Mindesteinsatz ist ' + euro(rules.minBet) + '.'); return; }
    }
    if (total > store.session.bankroll) { setFeedback('err', 'Nicht genug Guthaben.'); return; }
    store.lastBets = bets.slice();
    store.session.bankroll -= total;
    store.session.wagered += total;
    R = {
      phase: 'deal', rules: rules, shoe: newShoe(rules.decks), dealer: [], holeHidden: false,
      boxes: bets.map(function (bet) { return { bet: bet, hands: [], insurance: 0, evenMoney: false }; }),
      strat: strat, active: null, insQueue: [], showResults: false, startBank: store.session.bankroll + total, notes: []
    };
    const live = bets.map(function (x, i) { return i; }).filter(function (b) { return bets[b] > 0; });
    live.forEach(function (b) { R.boxes[b].hands.push(newHand([draw()], bets[b], false)); });
    R.dealer.push(draw());
    live.forEach(function (b) { R.boxes[b].hands[0].cards.push(draw()); });
    if (rules.holeCard === 'peek') { R.dealer.push(draw()); R.holeHidden = true; }
    live.forEach(function (b) {
      const h = R.boxes[b].hands[0];
      if (evalCards(h.cards).total === 21) { h.natural = true; h.done = true; }
    });
    setFeedback('', 'Viel Glück!');
    const up = cardVal(R.dealer[0]);
    if (up === 11 && rules.insurance) {
      R.insQueue = live.slice();
      R.phase = 'insurance';
      render();
      return;
    }
    afterInsurance();
  }

  function newHand(cards, bet, fromSplit) {
    return { moves: [], cards: cards, bet: bet, fromSplit: fromSplit, splitAces: false, doubled: false, surrendered: false, natural: false, done: false, result: null };
  }

  function insuranceAnswer(yes) {
    const b = R.insQueue.shift();
    const bx = R.boxes[b];
    const isBJ = bx.hands[0].natural;
    // Trainer: Versicherung/Even Money lohnt sich ohne Kartenzählen nie
    const p10 = tenProbability();
    const unit = isBJ ? bx.bet : bx.bet / 2;
    // Even Money: sicher +1 statt (1-p10)*1.5 + p10*0 → Differenz
    const cost = isBJ ? Math.max(0, (1 - p10) * R.rules.bjPays - 1) * bx.bet : Math.max(0, -(3 * p10 - 1)) * unit;
    const label = isBJ ? 'Even Money' : 'Versicherung';
    const doIt = function () {
      if (yes) {
        if (isBJ) { bx.evenMoney = true; } else { bx.insurance = unit; store.session.bankroll -= unit; store.session.wagered += unit; }
      }
      // für den Verlauf
      bx.insDecision = { evenMoney: isBJ, took: yes, ok: !yes, cost: Math.round(cost * 100) / 100 };
      gradeSimple(!yes, label + ' bei Dealer-Ass', yes ? (isBJ ? 'Even Money' : 'Versichert') : 'Abgelehnt', 'Ablehnen', cost,
        yes ? label + ' kostet dich im Schnitt ' + euro(cost) + '. Ohne Kartenzählen immer ablehnen.' : 'Richtig: ' + label + ' ablehnen.');
      if (R.insQueue.length) { render(); return; }
      afterInsurance();
    };
    if (yes && store.settings.confirmDeviation) {
      R.insQueue.unshift(b);
      askConfirm('Die Basisstrategie sagt: <b>' + label + ' ablehnen</b>. ' + label + ' kostet dich im Schnitt ca. ' + euro(cost) + '.',
        label + ' nehmen', function () { R.insQueue.shift(); doIt(); });
      return;
    }
    doIt();
  }

  function tenProbability() {
    // sichtbare Karten aus dem Schlitten: CSM-Schlitten enthält schon keine ausgeteilten Karten
    let tens = 0;
    R.shoe.forEach(function (c) { if (cardVal(c) === 10) tens++; });
    if (R.holeHidden) {
      // die verdeckte Karte liegt noch im "unbekannten" Teil
      const hv = cardVal(R.dealer[1]);
      return (tens + (hv === 10 ? 1 : 0)) / (R.shoe.length + 1);
    }
    return tens / R.shoe.length;
  }

  function afterInsurance() {
    const up = cardVal(R.dealer[0]);
    // Even Money sofort auszahlen
    R.boxes.forEach(function (bx) {
      if (bx.evenMoney) { const h = bx.hands[0]; h.done = true; store.session.bjs++; h.result = { cls: 'win', text: 'Even Money ' + euro(h.bet, true) }; h.delta = h.bet; h.settled = true; store.session.bankroll += 2 * h.bet; }
    });
    if (R.rules.holeCard === 'peek' && (up === 11 || up === 10)) {
      if (evalCards(R.dealer).total === 21) {
        R.holeHidden = false;
        setFeedback('info', '<b>Der Dealer hat Black Jack.</b>');
        settle();
        return;
      }
      if (up === 11 || up === 10) R.notes.push('Der Dealer hat keinen Black Jack.');
    }
    R.phase = 'play';
    R.active = [0, -1];
    nextHand();
  }

  function nextHand() {
    // nächste nicht fertige Hand suchen
    let b = R.active[0], h = R.active[1] + 1;
    for (; b < R.boxes.length; b++, h = 0) {
      const bx = R.boxes[b];
      for (; h < bx.hands.length; h++) {
        const hand = bx.hands[h];
        if (hand.done) continue;
        // geteilte Hand bekommt ihre zweite Karte
        if (hand.cards.length === 1) {
          hand.cards.push(draw());
          if (hand.splitAces && !R.rules.hitSplitAces && !canSplit(bx, hand)) hand.done = true;
        }
        if (evalCards(hand.cards).total === 21) hand.done = true;
        if (hand.done) continue;
        R.active = [b, h];
        render();
        if (store.settings.learnMode || R.notes.length) showLearnTip();
        return;
      }
    }
    R.active = null;
    dealerPlay();
  }

  function showLearnTip() {
    if (quiet) { R.notes = []; return; }
    const f = $('feedback');
    let add = '';
    if (R.notes.length) add += '<div>' + R.notes.join(' ') + '</div>';
    R.notes = [];
    if (store.settings.learnMode) add += '<div style="margin-top:6px">' + tipText(decision()) + '</div>';
    if (add) f.innerHTML += add;
  }

  function curBox() { return R.boxes[R.active[0]]; }
  function curHand() { return curBox().hands[R.active[1]]; }

  function canSplit(bx, hand) {
    if (hand.cards.length !== 2) return false;
    if (cardVal(hand.cards[0]) !== cardVal(hand.cards[1])) return false;
    if (bx.hands.length >= R.rules.maxHands) return false;
    if (cardVal(hand.cards[0]) === 11 && hand.fromSplit && !R.rules.rsa) return false;
    return store.session.bankroll >= hand.bet;
  }

  function allowedMoves() {
    const bx = curBox(), h = curHand();
    const e = evalCards(h.cards);
    const av = ['S'];
    if (!(h.splitAces && !R.rules.hitSplitAces)) av.push('H');
    if (h.cards.length === 2 && store.session.bankroll >= h.bet && (!h.fromSplit || R.rules.das) &&
        !(h.splitAces && !R.rules.hitSplitAces) && BJ.canDoubleTotal(R.rules, e.total, e.soft)) av.push('D');
    if (canSplit(bx, h)) av.push('P');
    if (R.rules.surrender && !h.fromSplit && h.cards.length === 2 && bx.hands.length === 1) av.push('R');
    return av;
  }

  function decision() {
    const h = curHand();
    const av = allowedMoves();
    const d = BJ.decide(R.strat, vals(h.cards), cardVal(R.dealer[0]), av);
    d.allowed = av;
    return d;
  }

  function situationLabel(h, forStats) {
    if (!forStats && !store.settings.showTotals && R.phase === 'play') {
      return 'Deine Karten ' + h.cards.map(function (c) { return c.r; }).join(', ') + ' gegen ' + R.dealer[0].r;
    }
    const e = evalCards(h.cards);
    const up = BJ.upLabel(cardVal(R.dealer[0]));
    let s;
    if (h.cards.length === 2 && cardVal(h.cards[0]) === cardVal(h.cards[1])) s = 'Paar ' + (cardVal(h.cards[0]) === 11 ? 'A,A' : cardVal(h.cards[0]) + ',' + cardVal(h.cards[0]));
    else s = (e.soft ? 'Soft ' : 'Hard ') + e.total;
    if (h.cards.length > 2) s += ' (3+ Karten)';
    else if (h.fromSplit) s += ' (nach Split)';
    return s + ' gegen ' + up;
  }

  function evLine(d, bet) {
    return d.allowed.filter(function (m) { return d.ev[m] !== undefined; })
      .sort(function (a, b) { return d.ev[b] - d.ev[a]; })
      .map(function (m) { return MOVE_NAMES[m] + ' ' + euro(d.ev[m] * bet, true); }).join(' · ');
  }

  function tipText(d) {
    const h = curHand();
    return '<b>Empfehlung: ' + MOVE_LONG[d.best] + '</b><small>' + situationLabel(h) + '. Erwartungswert bei ' + euro(h.bet) + ' Einsatz: ' + evLine(d, h.bet) + '</small>';
  }

  function onMove(m) {
    if (!R || R.phase !== 'play' || busy) return;
    const d = decision();
    if (d.allowed.indexOf(m) < 0) return;
    const h = curHand();
    if (m !== d.best && store.settings.confirmDeviation) {
      const cost = (d.ev[d.best] - d.ev[m]) * h.bet;
      askConfirm('Die Basisstrategie empfiehlt <b>' + MOVE_LONG[d.best] + '</b>, du wählst <b>' + MOVE_LONG[m] + '</b>.<br><small>' +
        situationLabel(h) + '. Das kostet im Schnitt ca. ' + euro(cost) + '. Erwartungswert: ' + evLine(d, h.bet) + '</small>',
        'Trotzdem ' + MOVE_NAMES[m], function () { doMove(m, d); });
      return;
    }
    doMove(m, d);
  }

  function doMove(m, d) {
    const bx = curBox(), h = curHand();
    const label = situationLabel(h, true);
    const shownLabel = situationLabel(h);
    const cost = Math.max(0, (d.ev[d.best] - d.ev[m]) * h.bet);
    const ok = m === d.best;
    recordDecision(ok, label, MOVE_NAMES[m], MOVE_NAMES[d.best], cost);
    h.moves.push({ m: m, ok: ok, best: d.best, cost: Math.round(cost * 100) / 100 });
    let extra = '';
    if (m === 'H') {
      h.cards.push(draw());
      const e = evalCards(h.cards);
      if (e.total > 21) { h.done = true; extra = store.settings.showTotals ? 'Überkauft mit ' + e.total + '.' : 'Überkauft.'; }
      else if (e.total === 21) h.done = true;
    } else if (m === 'S') {
      h.done = true;
    } else if (m === 'D') {
      store.session.bankroll -= h.bet; store.session.wagered += h.bet;
      h.bet *= 2; h.doubled = true;
      h.cards.push(draw());
      h.done = true;
      const e = evalCards(h.cards);
      if (e.total > 21) extra = store.settings.showTotals ? 'Überkauft mit ' + e.total + '.' : 'Überkauft.';
    } else if (m === 'P') {
      store.session.bankroll -= h.bet; store.session.wagered += h.bet;
      const aces = cardVal(h.cards[0]) === 11;
      const a = newHand([h.cards[0]], h.bet, true), b = newHand([h.cards[1]], h.bet, true);
      a.moves = h.moves.slice(); b.moves = h.moves.slice();
      a.splitAces = b.splitAces = aces;
      bx.hands.splice(R.active[1], 1, a, b);
      // erste Hand bekommt sofort ihre zweite Karte
      a.cards.push(draw());
      if (aces && !R.rules.hitSplitAces && !canSplit(bx, a)) a.done = true;
      if (evalCards(a.cards).total === 21) a.done = true;
    } else if (m === 'R') {
      h.surrendered = true; h.done = true;
    }
    if (store.settings.feedback) {
      if (ok) setFeedback('ok', '<b>✓ Richtig: ' + MOVE_LONG[m] + '</b>' + (extra ? ' ' + extra : '') + '<small>' + shownLabel + '. ' + evLine(d, h.bet / (m === 'D' ? 2 : 1)) + '</small>');
      else setFeedback('err', '<b>✗ Basisstrategie: ' + MOVE_LONG[d.best] + '</b> (du: ' + MOVE_NAMES[m] + ', kostet ca. ' + euro(cost) + ')' + (extra ? ' ' + extra : '') +
        '<small>' + shownLabel + '. Erwartungswert: ' + evLine(d, h.bet / (m === 'D' ? 2 : 1)) + '</small>');
    } else if (extra) setFeedback('', extra);
    save();
    if (m === 'P') {
      R.active[1]--;          // nextHand() beginnt wieder bei der ersten geteilten Hand
      nextHand();
    } else if (h.done) {
      nextHand();
    } else {
      render();
      if (store.settings.learnMode) {
        const d2 = decision();
        const f = $('feedback');
        f.innerHTML += '<div style="margin-top:6px">' + tipText(d2) + '</div>';
      }
    }
  }

  function recordDecision(ok, label, your, best, cost) {
    const s = store.session;
    s.decisions++;
    if (ok) { s.correct++; return; }
    s.errorCost += cost;
    const key = label + '|' + your;
    const e = s.errors[key] || (s.errors[key] = { label: label, your: your, best: best, count: 0, cost: 0 });
    e.count++; e.cost += cost;
  }
  function gradeSimple(ok, label, your, best, cost, text) {
    recordDecision(ok, label, your, best, cost);
    if (store.settings.feedback) setFeedback(ok ? 'ok' : 'err', (ok ? '<b>✓ ' : '<b>✗ ') + text + '</b>');
    save();
  }

  async function dealerPlay() {
    R.phase = 'dealer';
    busy = true;
    render();
    const rules = R.rules;
    if (R.holeHidden) { R.holeHidden = false; render(); await wait(delay()); }
    if (R.dealer.length === 1) { R.dealer.push(draw()); render(); await wait(delay()); }
    const dealerBJ = evalCards(R.dealer).total === 21;
    // Muss der Dealer weiter ziehen?
    let needPlay = false;
    R.boxes.forEach(function (bx) {
      bx.hands.forEach(function (h) {
        if (!h.settled && !h.surrendered && !h.natural && evalCards(h.cards).total <= 21) needPlay = true;
      });
    });
    if (needPlay && !dealerBJ) {
      while (true) {
        const e = evalCards(R.dealer);
        if (e.total > 17 || (e.total === 17 && !(rules.h17 && e.soft))) break;
        R.dealer.push(draw());
        render();
        await wait(delay());
      }
    }
    busy = false;
    settle();
  }

  function settle() {
    const rules = R.rules;
    const s = store.session;
    const dE = evalCards(R.dealer);
    const dealerBJ = R.dealer.length === 2 && dE.total === 21;
    R.holeHidden = false;
    let roundNet = 0;
    const lines = [];
    R.boxes.forEach(function (bx, b) {
      if (!bx.hands.length) return;
      // Versicherung
      if (bx.insurance > 0) {
        if (dealerBJ) { s.bankroll += 3 * bx.insurance; lines.push('Box ' + (b + 1) + ': Versicherung zahlt ' + euro(2 * bx.insurance, true)); }
        else lines.push('Box ' + (b + 1) + ': Versicherung verloren ' + euro(-bx.insurance));
      }
      const totalStake = bx.hands.reduce(function (a, h) { return a + h.bet; }, 0);
      bx.hands.forEach(function (h) {
        if (h.settled) { s.hands++; s.wins++; return; }
        const t = evalCards(h.cards).total;
        let back = 0, res;
        if (h.surrendered) {
          // Ohne verdeckte Karte gilt Aufgeben nur, wenn der Dealer keinen Black Jack hat
          if (dealerBJ && rules.holeCard !== 'peek') { back = 0; res = ['lose', 'Aufgegeben, Dealer BJ']; }
          else { back = h.bet / 2; res = ['lose', 'Aufgegeben']; }
        } else if (t > 21) { back = 0; res = ['lose', 'Bust']; }
        else if (h.natural) {
          s.bjs++;
          if (dealerBJ) { back = h.bet; res = ['push', 'Push']; }
          else { back = h.bet * (1 + rules.bjPays); res = ['win', 'Black Jack']; }
        } else if (dealerBJ) { back = 0; res = ['lose', 'Dealer BJ']; }
        else if (dE.total > 21 || t > dE.total) { back = 2 * h.bet; res = ['win', 'Gewonnen']; }
        else if (t < dE.total) { back = 0; res = ['lose', 'Verloren']; }
        else { back = h.bet; res = ['push', 'Push']; }
        s.bankroll += back;
        s.hands++;
        if (res[0] === 'win') s.wins++; else if (res[0] === 'lose') s.losses++; else s.pushes++;
        h.delta = back - h.bet;
        h.result = { cls: res[0], text: res[1] + ' ' + euro(back - h.bet, true) };
      });
      // EU-Regel "nur Grundeinsatz": bei Dealer-BJ werden Verdopplungen und Splits zurückgezahlt
      if (dealerBJ && rules.holeCard === 'obo' && !bx.hands[0].natural) {
        const refund = totalStake - bx.bet;
        if (refund > 0) { s.bankroll += refund; lines.push('Box ' + (b + 1) + ': ' + euro(refund) + ' zurück (nur Grundeinsatz verloren)'); }
      }
    });
    roundNet = s.bankroll - R.startBank;
    s.rounds++;
    logRound(dealerBJ, dE.total, roundNet, lines);
    s.history.push(Math.round(s.bankroll * 100) / 100);
    if (s.history.length > 2000) s.history = s.history.slice(-2000);
    R.phase = 'done';
    R.showResults = true;
    R.active = null;
    const prev = $('feedback').className.indexOf('err') >= 0 || $('feedback').className.indexOf('ok') >= 0 ? $('feedback').innerHTML + '<hr style="border:0;border-top:1px solid rgba(255,255,255,.25)">' : '';
    const dTxt = dealerBJ ? 'Dealer: Black Jack' : (dE.total > 21 ? 'Dealer überkauft (' + dE.total + ')' : 'Dealer: ' + dE.total);
    setFeedback(roundNet > 0 ? 'ok' : (roundNet < 0 ? 'err' : 'info'), prev + '<b>' + dTxt + ' · Runde: ' + euro(roundNet, true) + '</b>' + (lines.length ? '<small>' + lines.join(' · ') + '</small>' : ''));
    // Einsätze für die nächste Runde vorbelegen, wenn genug Guthaben da ist
    const need = store.lastBets.reduce(function (a, b) { return a + b; }, 0);
    pendingBets = need <= s.bankroll ? fitBets(store.lastBets) : zeros();
    save();
    render();
    if (s.bankroll < rules.minBet) setFeedback('err', '<b>Dein Guthaben ist aufgebraucht.</b> Starte eine neue Sitzung, deine Statistik wird gespeichert.');
  }

  // ---------- Verlauf der Runden ----------
  const LOG_MAX = 200;
  function logRound(dealerBJ, dTotal, net, lines) {
    const s = store.session;
    if (!s.log) s.log = [];
    s.log.unshift({
      n: s.rounds, t: Date.now(), net: Math.round(net * 100) / 100,
      dealer: R.dealer.map(function (c) { return c.r; }), dTotal: dTotal, dealerBJ: dealerBJ,
      notes: lines.slice(),
      boxes: R.boxes.map(function (bx, i) {
        if (!bx.hands.length) return null;
        return {
          box: i + 1, bet: bx.bet, ins: bx.insDecision || null, insurance: bx.insurance,
          hands: bx.hands.map(function (h) {
            return { cards: h.cards.map(function (c) { return c.r; }), moves: h.moves, bet: h.bet, doubled: h.doubled,
              surrendered: h.surrendered, natural: h.natural, res: h.result ? h.result.cls : '', text: h.result ? h.result.text : '', delta: h.delta || 0 };
          })
        };
      }).filter(Boolean)
    });
    if (s.log.length > LOG_MAX) s.log.length = LOG_MAX;
  }

  function rankChips(ranks) {
    return ranks.map(function (r) { return '<span class="mini-card">' + r + '</span>'; }).join('');
  }
  function totalOfRanks(ranks) {
    const e = BJ.totalOf(ranks.map(function (r) { return r === 'A' ? 11 : (['J', 'Q', 'K', '10'].indexOf(r) >= 0 ? 10 : parseInt(r, 10)); }));
    if (ranks.length === 2 && e.total === 21) return 'BJ';
    return (e.soft && e.total < 21 ? 'Soft ' : '') + e.total;
  }
  function openHistory(onlyErrors) {
    const log = store.session.log || [];
    const hasErr = function (e) {
      return e.boxes.some(function (b) { return (b.ins && !b.ins.ok) || b.hands.some(function (h) { return h.moves.some(function (m) { return !m.ok; }); }); });
    };
    const rows = log.filter(function (e) { return !onlyErrors || hasErr(e); });
    let html = '<label class="switch"><span>Nur Runden mit Fehlern</span><input type="checkbox" id="histErr"' + (onlyErrors ? ' checked' : '') + '></label>';
    if (!rows.length) html += '<p class="muted">' + (log.length ? 'Keine Runden mit Fehlern. Stark!' : 'Noch keine Runden in dieser Sitzung.') + '</p>';
    rows.forEach(function (e) {
      const time = new Date(e.t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      html += '<div class="hist-round"><div class="hist-head"><b>Runde ' + e.n + '</b><span class="muted">' + time + '</span>' +
        '<span class="hist-net ' + (e.net > 0 ? 'plus' : (e.net < 0 ? 'minus' : '')) + '">' + euro(e.net, true) + '</span></div>';
      html += '<div class="hist-line"><span class="hist-label">Dealer</span>' + rankChips(e.dealer) + '<span class="hist-total">' + (e.dealerBJ ? 'BJ' : (e.dTotal > 21 ? e.dTotal + ' Bust' : e.dTotal)) + '</span></div>';
      e.boxes.forEach(function (b) {
        if (b.ins) {
          const what = b.ins.evenMoney ? 'Even Money' : 'Versicherung';
          html += '<div class="hist-sub">Box ' + b.box + ': ' + what + ' ' + (b.ins.took ? 'genommen' : 'abgelehnt') +
            (b.ins.ok ? ' <span class="ok">✓</span>' : ' <span class="bad">✗ (ablehnen' + (b.ins.cost ? ', kostet ca. ' + euro(b.ins.cost) : '') + ')</span>') + '</div>';
        }
        b.hands.forEach(function (h, hi) {
          const name = 'Box ' + b.box + (b.hands.length > 1 ? '.' + (hi + 1) : '');
          const moves = h.moves.length ? h.moves.map(function (m) {
            return '<span class="' + (m.ok ? 'ok' : 'bad') + '">' + MOVE_NAMES[m.m] + (m.ok ? ' ✓' : ' ✗ (richtig: ' + MOVE_NAMES[m.best] + ')') + '</span>';
          }).join(' → ') : (h.natural ? 'Black Jack' : '<span class="muted">kein Zug</span>');
          html += '<div class="hist-line"><span class="hist-label">' + name + '<br><small>' + euro(h.bet) + '</small></span>' + rankChips(h.cards) +
            '<span class="hist-total">' + totalOfRanks(h.cards) + '</span>' +
            '<span class="hist-res ' + h.res + '">' + euro(h.delta, true) + '</span></div>' +
            '<div class="hist-moves">' + moves + '</div>';
        });
      });
      if (e.notes && e.notes.length) html += '<div class="hist-sub muted">' + e.notes.join(' · ') + '</div>';
      html += '</div>';
    });
    if (log.length) html += '<p class="muted">Gespeichert werden die letzten ' + LOG_MAX + ' Runden der aktuellen Sitzung.</p>';
    openModal('Verlauf der letzten Runden', html);
    $('histErr').addEventListener('change', function (ev) { openHistory(ev.target.checked); });
  }

  // ---------- Bestätigungsdialog ----------
  let confirmCb = null;
  function askConfirm(html, okLabel, cb) {
    $('confirmBody').innerHTML = html;
    $('confirmOk').textContent = okLabel;
    confirmCb = cb;
    $('confirm').classList.add('open');
  }
  $('confirmOk').addEventListener('click', function () { $('confirm').classList.remove('open'); const cb = confirmCb; confirmCb = null; if (cb) cb(); });
  $('confirmCancel').addEventListener('click', function () { $('confirm').classList.remove('open'); confirmCb = null; render(); });

  // ---------- Dialoge ----------
  function openModal(title, html) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = html;
    $('modal').classList.add('open');
  }
  function closeModal() { $('modal').classList.remove('open'); }
  $('modalClose').addEventListener('click', closeModal);
  $('modal').addEventListener('click', function (e) { if (e.target.id === 'modal') closeModal(); });

  function stratTableHTML(st) {
    const cats = [['hard', '1. Hard Hands'], ['soft', '2. Soft Hands (Ass = 11)'], ['pair', '3. Paare']];
    let html = '';
    cats.forEach(function (cat) {
      html += '<h3>' + cat[1] + '</h3><table class="strat-table"><thead><tr><th>Hand \\ D</th>' +
        BJ.VALS.map(function (u) { return '<th>' + BJ.upLabel(u) + '</th>'; }).join('') + '</tr></thead><tbody>';
      st.rows.filter(function (r) { return r.cat === cat[0]; }).forEach(function (r) {
        html += '<tr><th>' + r.label + '</th>' + BJ.VALS.map(function (u) {
          const c = st.cellFor(r.key, u).code;
          return '<td class="c-' + c[0] + '">' + c + '</td>';
        }).join('') + '</tr>';
      });
      html += '</tbody></table>';
    });
    return html;
  }

  function openCheat() {
    openModal('Spickzettel für deine Regeln',
      '<p class="muted">' + store.rulesName + ': ' + rulesSummary(store.rules) + '</p>' +
      '<p class="muted"><b>H</b> Hit · <b>S</b> Stand · <b>D</b> Double (sonst Hit) · <b>Ds</b> Double (sonst Stand) · <b>P</b> Split' +
      (store.rules.surrender ? ' · <b>Rh/Rs/Rp</b> Aufgeben (sonst Hit/Stand/Split)' : '') +
      '<br>Gilt für die ersten zwei Karten. Darfst du nicht verdoppeln (z. B. nach dem Ziehen), gilt der Zug in Klammern. Versicherung nie nehmen.</p>' +
      stratTableHTML(strat));
  }

  // Regeln
  function ruleFieldsHTML(r) {
    const opt = function (name, options, val) {
      return '<select data-rule="' + name + '">' + options.map(function (o) {
        return '<option value="' + o[0] + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>';
    };
    const yn = [['true', 'Ja'], ['false', 'Nein']];
    const f = function (label, ctrl) { return '<div class="field"><label>' + label + '</label>' + ctrl + '</div>'; };
    return f('Anzahl Decks (CSM)', opt('decks', [1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return [n, n + (n === 1 ? ' Deck' : ' Decks')]; }), r.decks)) +
      f('Dealer bei Soft 17', opt('h17', [['false', 'bleibt stehen (S17)'], ['true', 'zieht (H17)']], r.h17)) +
      f('Verdeckte Karte', opt('holeCard', [['peek', 'US: Dealer prüft sofort auf BJ'], ['enhc', 'EU: keine, bei BJ alles verloren'], ['obo', 'EU: keine, nur Grundeinsatz verloren']], r.holeCard)) +
      f('Verdoppeln erlaubt', opt('double', [['any', 'bei allen Händen'], ['9-11', 'nur bei 9, 10, 11'], ['10-11', 'nur bei 10, 11']], r.double)) +
      f('Verdoppeln nach Split', opt('das', yn, r.das)) +
      f('Teilen bis', opt('maxHands', [[2, '2 Hände (einmal)'], [3, '3 Hände'], [4, '4 Hände'], [UNLIMITED, 'unbegrenzt']], r.maxHands)) +
      f('Asse erneut teilen', opt('rsa', yn, r.rsa)) +
      f('Geteilte Asse weiterziehen', opt('hitSplitAces', yn, r.hitSplitAces)) +
      f('Aufgeben (Surrender)', opt('surrender', yn, r.surrender)) +
      f('Black Jack zahlt', opt('bjPays', [[1.5, '3:2'], [1.2, '6:5'], [1, '1:1']], r.bjPays)) +
      f('Versicherung angeboten', opt('insurance', yn, r.insurance)) +
      f('Mindesteinsatz pro Box', '<input type="number" min="1" step="1" data-rule="minBet" value="' + r.minBet + '">') +
      f('Höchsteinsatz pro Box', '<input type="number" min="1" step="1" data-rule="maxBet" value="' + r.maxBet + '">');
  }
  function readRuleFields() {
    const r = {};
    document.querySelectorAll('[data-rule]').forEach(function (el) {
      const k = el.getAttribute('data-rule');
      let v = el.value;
      if (v === 'true') v = true; else if (v === 'false') v = false;
      else if (['decks', 'maxHands', 'bjPays', 'minBet', 'maxBet'].indexOf(k) >= 0) v = parseFloat(v);
      r[k] = v;
    });
    if (!(r.minBet > 0)) r.minBet = 5;
    if (!(r.maxBet >= r.minBet)) r.maxBet = Math.max(r.minBet, 500);
    return r;
  }
  function allPresets() { return Object.assign({}, PRESETS, store.customPresets); }
  function openRules() {
    const presets = allPresets();
    const names = Object.keys(presets);
    const html = '<div class="field"><label>Vorlage</label><select id="presetSel">' +
      (names.indexOf(store.rulesName) < 0 ? '<option selected>' + store.rulesName + '</option>' : '') +
      names.map(function (n) { return '<option' + (n === store.rulesName ? ' selected' : '') + '>' + n + (store.customPresets[n] ? ' (eigene)' : '') + '</option>'; }).join('') +
      '</select></div>' +
      '<div id="ruleFields">' + ruleFieldsHTML(store.rules) + '</div>' +
      '<div class="edge-box" id="edgePreview"></div>' +
      '<div class="btn-line"><button class="small-btn primary" id="rulesApply">Übernehmen</button></div>' +
      '<h3>Als eigene Vorlage speichern</h3>' +
      '<div class="btn-line" style="margin-top:0"><input type="text" id="presetName" placeholder="z. B. Spielbank Wiesbaden" maxlength="40" style="flex:2">' +
      '<button class="small-btn" id="presetSave">Speichern</button></div>' +
      '<div class="btn-line"><button class="small-btn danger" id="presetDelete"' + (store.customPresets[store.rulesName] ? '' : ' disabled') + '>Eigene Vorlage „' + store.rulesName + '“ löschen</button></div>' +
      '<p class="muted">Neue Regeln gelten ab der nächsten Runde. Die Vorlagen für Bayern, Europa und die USA sind Richtwerte; vor Ort hängen die gültigen Regeln am Tisch aus.</p>';
    openModal('Regeln', html);
    const upd = function () {
      const r = readRuleFields();
      const st = BJ.compute(r);
      $('edgePreview').innerHTML = 'Bankvorteil mit Basisstrategie: <b>ca. ' + pct(st.houseEdge) + '</b><br><span class="muted">' +
        'Bei ' + euro(r.minBet) + ' Einsatz verlierst du im Schnitt ca. ' + euro(st.houseEdge * r.minBet * 100) + ' pro 100 Hände.</span>';
    };
    upd();
    $('ruleFields').addEventListener('change', upd);
    $('presetSel').addEventListener('change', function (e) {
      const n = e.target.value.replace(/ \(eigene\)$/, '');
      const p = allPresets()[n];
      if (!p) return;
      $('ruleFields').innerHTML = ruleFieldsHTML(p);
      $('ruleFields').dataset.preset = n;
      upd();
    });
    $('rulesApply').addEventListener('click', function () {
      const r = readRuleFields();
      const sel = $('presetSel').value.replace(/ \(eigene\)$/, '');
      const p = allPresets()[sel];
      const same = p && Object.keys(r).every(function (k) { return String(p[k]) === String(r[k]); });
      applyRules(same ? sel : 'Eigene Regeln', r);
      closeModal();
    });
    $('presetSave').addEventListener('click', function () {
      const name = $('presetName').value.trim();
      if (!name) { $('presetName').focus(); return; }
      if (PRESETS[name]) { $('presetName').value = ''; $('presetName').placeholder = 'Name schon vergeben'; return; }
      const r = readRuleFields();
      store.customPresets[name] = r;
      applyRules(name, r);
      openRules();
    });
    $('presetDelete').addEventListener('click', function () {
      if (!store.customPresets[store.rulesName]) return;
      delete store.customPresets[store.rulesName];
      applyRules(DEFAULT_PRESET, PRESETS[DEFAULT_PRESET]);
      openRules();
    });
  }
  function applyRules(name, r) {
    store.rulesName = name;
    store.rules = Object.assign({}, r);
    strat = BJ.compute(store.rules);
    save();
    render();
    if (R && R.phase !== 'done') setFeedback('info', 'Neue Regeln gelten ab der nächsten Runde.');
  }

  // Einstellungen
  function openSettings() {
    const s = store.settings;
    const sw = function (key, label, help) {
      return '<label class="switch"><span>' + label + '<small>' + help + '</small></span><input type="checkbox" data-set="' + key + '"' + (s[key] ? ' checked' : '') + '></label>';
    };
    openModal('Einstellungen',
      '<h3>Trainer im Spiel</h3>' +
      sw('feedback', 'Feedback nach jedem Zug', 'Richtig/Falsch mit Erwartungswerten und Kosten des Fehlers.') +
      sw('tipButton', 'Tipp-Knopf anzeigen', 'Auf Wunsch die Empfehlung vor dem Zug abrufen.') +
      sw('learnMode', 'Lernmodus', 'Empfehlung wird immer angezeigt und der richtige Knopf leuchtet.') +
      sw('confirmDeviation', 'Warnung bei Abweichung', 'Weichst du von der Basisstrategie ab, musst du den Zug bestätigen.') +
      '<h3>Spiel</h3>' +
      sw('showTotals', 'Summen anzeigen', 'Punktwerte von dir und dem Dealer einblenden. Aus: Du rechnest selbst, die Summen erscheinen erst nach der Runde.') +
      sw('fast', 'Schnelles Spiel', 'Dealer-Karten ohne Pause aufdecken.') +
      '<div class="field"><label>Anzahl Boxen</label><select id="boxCount">' +
      [1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (n === nBoxes() ? ' selected' : '') + '>' + n + (n === 1 ? ' Box' : ' Boxen') + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label>Startkapital für neue Sitzungen</label><input type="number" min="10" step="10" id="startCap" value="' + s.startCapital + '"></div>' +
      '<p class="muted">Das Startkapital gilt ab der nächsten Sitzung (Statistik → Sitzung beenden).</p>');
    document.querySelectorAll('[data-set]').forEach(function (el) {
      el.addEventListener('change', function () { s[el.getAttribute('data-set')] = el.checked; save(); render(); });
    });
    $('boxCount').addEventListener('change', function (e) {
      s.boxes = parseInt(e.target.value, 10);
      if (!R || R.phase === 'done') { pendingBets = fitBets(pendingBets); if (R) R.showResults = false; }
      save(); render();
      if (R && R.phase !== 'done') setFeedback('info', 'Die neue Anzahl Boxen gilt ab der nächsten Runde.');
    });
    $('startCap').addEventListener('change', function (e) { const v = parseFloat(e.target.value); if (v >= 10) { s.startCapital = Math.round(v); save(); } });
  }

  // Statistik
  function chartSVG(hist, start) {
    if (hist.length < 2) return '<p class="muted">Die Kurve erscheint nach der ersten Runde.</p>';
    const W = 600, H = 150, P = 8;
    const min = Math.min.apply(null, hist.concat([start])), max = Math.max.apply(null, hist.concat([start]));
    const span = max - min || 1;
    const x = function (i) { return P + (W - 2 * P) * i / (hist.length - 1); };
    const y = function (v) { return H - P - (H - 2 * P) * (v - min) / span; };
    const pts = hist.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
    const last = hist[hist.length - 1];
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Verlauf des Guthabens">' +
      '<line x1="0" x2="' + W + '" y1="' + y(start) + '" y2="' + y(start) + '" stroke="rgba(255,255,255,.35)" stroke-dasharray="4 4"/>' +
      '<polyline fill="none" stroke="' + (last >= start ? '#4ade80' : '#f87171') + '" stroke-width="2.5" vector-effect="non-scaling-stroke" points="' + pts + '"/></svg>' +
      '<div class="muted" style="display:flex;justify-content:space-between"><span>Start ' + euro(start) + '</span><span>max ' + euro(max) + ' · min ' + euro(min) + '</span></div>';
  }
  function openStats() {
    const s = store.session;
    const net = s.bankroll - s.startCapital;
    const quote = s.decisions ? Math.round(100 * s.correct / s.decisions) + ' %' : '–';
    const errs = Object.keys(s.errors).map(function (k) { return s.errors[k]; }).sort(function (a, b) { return b.cost - a.cost; });
    const kpi = function (v, l) { return '<div class="kpi"><b>' + v + '</b><span>' + l + '</span></div>'; };
    let html = '<div class="kpis">' +
      kpi(euro(net, true), 'Gewinn/Verlust') + kpi(s.rounds, 'Runden') + kpi(quote, 'richtige Züge') +
      kpi(s.wins + ' / ' + s.losses + ' / ' + s.pushes, 'Gew. / Verl. / Push') + kpi(s.bjs, 'Black Jacks') + kpi(euro(s.errorCost), 'Kosten deiner Fehler') +
      '</div>';
    html += '<h3>Guthaben-Verlauf</h3>' + chartSVG(s.history, s.startCapital);
    html += '<p class="muted">Eingesetzt: ' + euro(s.wagered) + ' · Erwartet bei perfektem Spiel: ca. ' + euro(-strat.houseEdge * s.wagered) +
      ' · Regeln: ' + s.rulesName + '</p>';
    html += '<h3>Deine Fehler in dieser Sitzung</h3>';
    if (!errs.length) html += '<p class="muted">Noch keine Fehler. Weiter so!</p>';
    else html += '<table class="list-table"><thead><tr><th>Situation</th><th>Du</th><th>Richtig</th><th class="num">x</th><th class="num">Kosten</th></tr></thead><tbody>' +
      errs.map(function (e) { return '<tr><td>' + e.label + '</td><td>' + e.your + '</td><td>' + e.best + '</td><td class="num">' + e.count + '</td><td class="num">' + euro(e.cost) + '</td></tr>'; }).join('') +
      '</tbody></table>';
    html += '<div class="btn-line"><button class="small-btn primary" id="endSession">Sitzung beenden &amp; neue starten</button></div>';
    if (store.sessions.length) {
      html += '<h3>Frühere Sitzungen</h3><table class="list-table"><thead><tr><th>Datum</th><th class="num">Runden</th><th class="num">Ergebnis</th><th class="num">Richtig</th></tr></thead><tbody>' +
        store.sessions.map(function (x) {
          const d = new Date(x.start);
          return '<tr><td>' + d.toLocaleDateString('de-DE') + '<br><span class="muted">' + x.rulesName + '</span></td><td class="num">' + x.rounds + '</td><td class="num">' +
            euro(x.bankroll - x.startCapital, true) + '</td><td class="num">' + (x.decisions ? Math.round(100 * x.correct / x.decisions) + ' %' : '–') + '</td></tr>';
        }).join('') + '</tbody></table>';
      html += '<div class="btn-line"><button class="small-btn danger" id="clearAll">Alle Spiel-Statistiken löschen</button></div>';
    }
    html += '<p class="muted">Die Spiel-Statistik ist getrennt von der Statistik im Trainer.</p>';
    openModal('Statistik', html);
    $('endSession').addEventListener('click', function () {
      if (R && R.phase !== 'done') { setFeedback('info', 'Beende zuerst die laufende Runde.'); closeModal(); return; }
      archiveSession(); newSession(); R = null; pendingBets = zeros(); save(); closeModal(); render();
      setFeedback('info', 'Neue Sitzung mit ' + euro(store.session.bankroll) + ' gestartet.');
    });
    const ca = $('clearAll');
    if (ca) ca.addEventListener('click', function () {
      if (!ca.dataset.armed) { ca.dataset.armed = '1'; ca.textContent = 'Wirklich alles löschen? Nochmal tippen'; return; }
      if (R && R.phase !== 'done') { closeModal(); return; }
      store.sessions = []; newSession(); R = null; pendingBets = zeros(); save(); closeModal(); render();
    });
  }

  // ---------- Ereignisse ----------
  document.querySelectorAll('[data-open]').forEach(function (b) {
    b.addEventListener('click', function () {
      ({ rules: openRules, settings: openSettings, stats: openStats, cheat: openCheat, history: function () { openHistory(false); } })[b.getAttribute('data-open')]();
    });
  });

  $('boxes').addEventListener('click', function (e) {
    const el = e.target.closest('.box');
    if (!el || (R && R.phase !== 'done')) return;
    const b = +el.getAttribute('data-box');
    pendingBets = fitBets(pendingBets);
    const rules = store.rules;
    const total = pendingBets.reduce(function (a, x) { return a + x; }, 0);
    if (R && R.showResults) { R.showResults = false; }
    if (pendingBets[b] + selectedChip > rules.maxBet) { setFeedback('err', 'Höchsteinsatz pro Box: ' + euro(rules.maxBet) + '.'); render(); return; }
    if (total + selectedChip > store.session.bankroll) { setFeedback('err', 'Nicht genug Guthaben für diesen Chip.'); render(); return; }
    pendingBets[b] += selectedChip;
    render();
  });

  $('controls').addEventListener('click', function (e) {
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    if (t.dataset.chip) { selectedChip = +t.dataset.chip; render(); return; }
    if (t.dataset.move) { onMove(t.dataset.move); return; }
    switch (t.id) {
      case 'btnClear': pendingBets = zeros(); if (R) R.showResults = false; render(); break;
      case 'btnRebet': {
        const need = store.lastBets.reduce(function (a, b) { return a + b; }, 0);
        if (need > store.session.bankroll) { setFeedback('err', 'Nicht genug Guthaben für den letzten Einsatz.'); break; }
        pendingBets = fitBets(store.lastBets); render(); break;
      }
      case 'btnDeal': if (R) R.showResults = false; deal(); break;
      case 'insYes': insuranceAnswer(true); break;
      case 'insNo': insuranceAnswer(false); break;
      case 'btnTip': setFeedback('info', tipText(decision())); break;
      case 'btnNewSession': archiveSession(); newSession(); R = null; pendingBets = zeros(); save(); render(); setFeedback('info', 'Neue Sitzung mit ' + euro(store.session.bankroll) + ' gestartet.'); break;
    }
  });

  // ---------- Start ----------
  load();
  if (!store.session) newSession();
  pendingBets = zeros();
  strat = BJ.compute(store.rules);
  render();
  setFeedback('', 'Wähle einen Chip und tippe auf eine Box, um zu setzen. Dann „Geben“.');

  // Für automatische Tests
  window.__bj = { get R() { return R; }, store: function () { return store; }, deal: deal, onMove: onMove, insuranceAnswer: insuranceAnswer, decision: decision,
    setBets: function (b) { pendingBets = b.slice(); render(); }, allowedMoves: allowedMoves, applyRules: applyRules, strat: function () { return strat; },
    quiet: function (v) { quiet = v; }, render: function () { render(); showLearnTip(); }, newSession: function () { newSession(); R = null; pendingBets = zeros(); render(); } };
})();
