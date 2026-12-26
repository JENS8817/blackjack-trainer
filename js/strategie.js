/*
 * Black Jack Strategie-Rechenkern
 * Berechnet für jede Regelkombination die Basisstrategie (nach Punktwert, wie in
 * gedruckten Tabellen), die Erwartungswerte jedes Zuges und den Bankvorteil.
 *
 * Verfahren: Für jede Starthand (2 Karten) gegen jede Dealer-Karte werden diese
 * drei Karten aus dem Schlitten genommen, danach wird mit festen Wahrscheinlichkeiten
 * exakt gerechnet. Die Erwartungswerte aller Kartenkombinationen einer Tabellenzeile
 * werden nach Häufigkeit gewichtet zusammengefasst.
 */
(function (G) {
  'use strict';

  const VALS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const UPS = VALS;

  const DEFAULT_RULES = {
    decks: 6,          // 1–8
    h17: false,        // Dealer zieht bei Soft 17
    holeCard: 'enhc',  // 'peek' (US), 'enhc' (EU, alles verloren), 'obo' (EU, nur Grundeinsatz)
    double: 'any',     // 'any', '9-11', '10-11'
    das: true,         // Verdoppeln nach Teilen
    maxHands: 4,       // 2, 3, 4 oder 99 (= unbegrenzt) Hände durch Teilen
    rsa: false,        // Asse erneut teilen
    hitSplitAces: false,
    surrender: false,  // spätes Aufgeben
    bjPays: 1.5,       // 1.5 = 3:2, 1.2 = 6:5, 1 = 1:1
    insurance: true
  };

  function shoeCounts(decks) {
    const c = {};
    VALS.forEach(function (v) { c[v] = (v === 10 ? 16 : 4) * decks; });
    return c;
  }

  function probsWithout(shoe, removed) {
    const c = Object.assign({}, shoe);
    removed.forEach(function (v) { c[v]--; });
    let n = 0;
    VALS.forEach(function (v) { n += Math.max(c[v], 0); });
    const p = {};
    VALS.forEach(function (v) { p[v] = Math.max(c[v], 0) / n; });
    return p;
  }

  // soft = Anzahl Asse, die als 11 zählen (0 oder 1)
  function addCard(t, soft, c) {
    t += c;
    if (c === 11) soft++;
    if (t > 21 && soft) { t -= 10; soft--; }
    return [t, soft];
  }

  // Endverteilung des Dealers unter der Bedingung "kein Dealer-Black-Jack".
  // d = [17, 18, 19, 20, 21, Bust], bj = Wahrscheinlichkeit für Dealer-Black-Jack
  function dealerDist(p, up, h17) {
    const memo = {};
    function rec(t, s) {
      const key = t * 4 + s;
      if (memo[key]) return memo[key];
      let out = [0, 0, 0, 0, 0, 0];
      if (t > 21) out[5] = 1;
      else if (t >= 18 || (t === 17 && !(h17 && s))) out[t - 17] = 1;
      else {
        VALS.forEach(function (c) {
          const n = addCard(t, s, c);
          const r = rec(n[0], n[1]);
          for (let i = 0; i < 6; i++) out[i] += p[c] * r[i];
        });
      }
      memo[key] = out;
      return out;
    }
    const st = addCard(0, 0, up);
    const res = [0, 0, 0, 0, 0, 0];
    let bj = 0;
    VALS.forEach(function (h) {
      const n = addCard(st[0], st[1], h);
      if (n[0] === 21) { bj += p[h]; return; }
      const r = rec(n[0], n[1]);
      for (let i = 0; i < 6; i++) res[i] += p[h] * r[i];
    });
    for (let i = 0; i < 6; i++) res[i] /= (1 - bj);
    return { d: res, bj: bj };
  }

  function canDoubleTotal(rules, t, soft) {
    if (rules.double === 'any') return true;
    if (soft) return false;
    if (rules.double === '9-11') return t >= 9 && t <= 11;
    return t === 10 || t === 11;
  }

  // Erwartungswerte eines Spielers bei fester Kartenverteilung p und Dealer-Verteilung D
  function playerCalc(p, D, rules) {
    const hm = {};
    function stand(t) {
      if (t > 21) return -1;
      let e = D[5];
      for (let i = 0; i < 5; i++) {
        const d = 17 + i;
        if (t > d) e += D[i]; else if (t < d) e -= D[i];
      }
      return e;
    }
    function hit(t, s) {
      const key = t * 4 + s;
      if (hm[key] !== undefined) return hm[key];
      let e = 0;
      VALS.forEach(function (c) {
        const n = addCard(t, s, c);
        e += p[c] * (n[0] > 21 ? -1 : Math.max(stand(n[0]), hit(n[0], n[1])));
      });
      hm[key] = e;
      return e;
    }
    function dbl(t, s) {
      let e = 0;
      VALS.forEach(function (c) { e += p[c] * stand(addCard(t, s, c)[0]); });
      return 2 * e;
    }
    // Wert einer Hand nach dem Teilen: Paarkarte v plus Karte c
    function afterSplit(v, c) {
      const n = addCard(addCard(0, 0, v)[0], v === 11 ? 1 : 0, c);
      if (v === 11 && !rules.hitSplitAces) return stand(n[0]);
      let best = Math.max(stand(n[0]), hit(n[0], n[1]));
      if (rules.das && canDoubleTotal(rules, n[0], n[1] > 0)) best = Math.max(best, dbl(n[0], n[1]));
      return best;
    }
    function split(v) {
      // "unbegrenzt" (99): ab etwa 12 Händen ändert sich der Wert nicht mehr
      let resplits = Math.min(rules.maxHands, 12) - 2;
      if (v === 11 && !rules.rsa) resplits = 0;
      let E = 0;
      for (let d = 0; d <= resplits; d++) {
        let e = 0;
        VALS.forEach(function (c) {
          let val = afterSplit(v, c);
          if (c === v && d > 0) val = Math.max(val, 2 * E);
          e += p[c] * val;
        });
        E = e;
      }
      return 2 * E;
    }
    return { stand: stand, hit: hit, dbl: dbl, split: split };
  }

  // Erwartungswerte aller Züge für eine konkrete Starthand (c1, c2) gegen up.
  // Werte sind Gesamt-Erwartungswerte pro 1 Einheit Grundeinsatz; bei EU-Regel
  // "alles verloren" ist das Risiko eines Dealer-Black-Jacks eingerechnet.
  function handEVs(shoe, rules, c1, c2, up) {
    const p = probsWithout(shoe, [c1, c2, up]);
    const dd = dealerDist(p, up, rules.h17);
    const pc = playerCalc(p, dd.d, rules);
    const st = addCard(addCard(0, 0, c1)[0], c1 === 11 ? 1 : 0, c2);
    const t = st[0], s = st[1];
    const ev = { S: pc.stand(t), H: pc.hit(t, s) };
    if (canDoubleTotal(rules, t, s > 0)) ev.D = pc.dbl(t, s);
    if (c1 === c2) ev.P = pc.split(c1);
    if (rules.surrender) ev.R = -0.5;
    // Einsatz, der bei einem Dealer-Black-Jack nach EU-Regel verloren geht
    if (rules.holeCard === 'enhc' && dd.bj > 0) {
      const stake = { S: 1, H: 1, D: 2, P: 2, R: 1 };
      Object.keys(ev).forEach(function (k) { ev[k] = (1 - dd.bj) * ev[k] - dd.bj * stake[k]; });
    }
    return { ev: ev, bj: dd.bj };
  }

  function rowKeyFor(c1, c2) {
    if (c1 === c2) return 'pair|' + (c1 === 11 ? 'A' : c1);
    if (c1 === 11 || c2 === 11) return 'soft|' + (c1 === 11 ? c2 : c1);
    return 'hard|' + (c1 + c2);
  }

  const ROWS = (function () {
    const r = [];
    for (let t = 19; t >= 5; t--) r.push({ key: 'hard|' + t, cat: 'hard', label: String(t) });
    for (let x = 9; x >= 2; x--) r.push({ key: 'soft|' + x, cat: 'soft', label: 'A,' + x + ' (' + (11 + x) + ')' });
    ['A', 10, 9, 8, 7, 6, 5, 4, 3, 2].forEach(function (v) { r.push({ key: 'pair|' + v, cat: 'pair', label: v + ',' + v }); });
    return r;
  })();

  function upLabel(u) { return u === 11 ? 'A' : String(u); }

  // Komplette Strategie für einen Regelsatz
  function compute(rulesIn) {
    const rules = Object.assign({}, DEFAULT_RULES, rulesIn || {});
    const shoe = shoeCounts(rules.decks);
    const pFull = probsWithout(shoe, []);
    const table = {};   // table[rowKey][up] = { ev:{...}, w }
    let houseEdge = 0;

    UPS.forEach(function (up) {
      // Gewicht von up (mit Ziehen ohne Zurücklegen grob genug)
      VALS.forEach(function (c1) {
        VALS.forEach(function (c2) {
          if (c2 < c1) return;
          // Wahrscheinlichkeit der Kombination (Reihenfolge egal)
          const n = probsWithout(shoe, [c1]);
          let w = pFull[c1] * n[c2];
          if (c1 !== c2) w *= 2;
          const pu = probsWithout(shoe, [c1, c2])[up];
          const wAll = w * pu;
          if (c1 + c2 === 21) {
            // Black Jack des Spielers: keine Entscheidung
            const pd = probsWithout(shoe, [c1, c2, up]);
            const dbj = up === 11 ? pd[10] : (up === 10 ? pd[11] : 0);
            houseEdge += wAll * (1 - dbj) * rules.bjPays;
            return;
          }
          const h = handEVs(shoe, rules, c1, c2, up);
          const key = rowKeyFor(c1, c2);
          table[key] = table[key] || {};
          const cell = table[key][up] = table[key][up] || { ev: {}, w: 0 };
          Object.keys(h.ev).forEach(function (k) { cell.ev[k] = (cell.ev[k] || 0) + h.ev[k] * w; });
          cell.w += w;
          cell.bj = h.bj;
          // Für den Bankvorteil: bei US-Regel / OBO kostet ein Dealer-BJ genau 1 Einsatz
          cell._edge = (cell._edge || []);
          cell._edge.push({ ev: h.ev, wAll: wAll, bj: h.bj });
        });
      });
    });

    Object.keys(table).forEach(function (key) {
      Object.keys(table[key]).forEach(function (up) {
        const cell = table[key][up];
        Object.keys(cell.ev).forEach(function (k) { cell.ev[k] /= cell.w; });
        cell.best = bestOf(cell.ev, Object.keys(cell.ev));
        cell.code = codeFor(cell.ev);
        // Bankvorteil mit der Tabellen-Strategie
        cell._edge.forEach(function (x) {
          const v = x.ev[cell.best];
          if (rules.holeCard === 'enhc') houseEdge += x.wAll * v;
          else houseEdge += x.wAll * ((1 - x.bj) * v - x.bj);
        });
        delete cell._edge;
      });
    });

    // Tabelle für Hände mit 3+ Karten: nur Hit oder Stand
    const multi = {};
    UPS.forEach(function (up) {
      const p = probsWithout(shoe, [up]);
      const dd = dealerDist(p, up, rules.h17);
      const pc = playerCalc(p, dd.d, rules);
      for (let t = 4; t <= 21; t++) {
        [0, 1].forEach(function (s) {
          if (s && t < 12) return;
          let S = pc.stand(t), H = pc.hit(t, s);
          if (rules.holeCard === 'enhc') { S = (1 - dd.bj) * S - dd.bj; H = (1 - dd.bj) * H - dd.bj; }
          multi[(s ? 'soft' : 'hard') + '|' + t + '|' + up] = { S: S, H: H };
        });
      }
    });

    return {
      rules: rules,
      rows: ROWS,
      table: table,
      multi: multi,
      houseEdge: -houseEdge,
      cellFor: function (rowKey, up) { return table[rowKey] && table[rowKey][up]; }
    };
  }

  function bestOf(ev, allowed) {
    let best = null;
    allowed.forEach(function (k) {
      if (ev[k] === undefined) return;
      if (best === null || ev[k] > ev[best] + 1e-12) best = k;
    });
    return best;
  }

  // Tabellen-Kürzel wie auf dem Spickzettel
  function codeFor(ev) {
    const best = bestOf(ev, Object.keys(ev));
    const hs = ev.H >= ev.S ? 'h' : 's';
    if (best === 'D') return hs === 'h' ? 'D' : 'Ds';
    if (best === 'R') {
      if (ev.P !== undefined && ev.P > ev.H && ev.P > ev.S) return 'Rp';
      return hs === 'h' ? 'Rh' : 'Rs';
    }
    return best;
  }

  /*
   * Beste Entscheidung in einer konkreten Spielsituation.
   * hand: { cards: [Werte 2–11], fromSplit, splitAces }
   * allowed: Liste erlaubter Züge, z. B. ['H','S','D','P','R']
   */
  function decide(strat, cardsVals, up, allowed) {
    let ev;
    if (cardsVals.length === 2) {
      const c1 = Math.min(cardsVals[0], cardsVals[1]);
      const c2 = Math.max(cardsVals[0], cardsVals[1]);
      if (c1 + c2 === 21) {
        // 21 nach dem Teilen: Stand
        ev = { S: 1, H: -1 };
      } else {
        const cell = strat.cellFor(rowKeyFor(c1, c2), up);
        ev = cell.ev;
      }
    } else {
      let t = 0, s = 0;
      cardsVals.forEach(function (c) { const n = addCard(t, s, c); t = n[0]; s = n[1]; });
      if (t >= 21) ev = { S: t === 21 ? 1 : -1, H: -1 };
      else ev = strat.multi[(s ? 'soft' : 'hard') + '|' + t + '|' + up];
    }
    const best = bestOf(ev, allowed);
    return { best: best, ev: ev };
  }

  function totalOf(cardsVals) {
    let t = 0, s = 0;
    cardsVals.forEach(function (c) { const n = addCard(t, s, c); t = n[0]; s = n[1]; });
    return { total: t, soft: s > 0 };
  }

  const API = {
    VALS: VALS,
    DEFAULT_RULES: DEFAULT_RULES,
    compute: compute,
    decide: decide,
    totalOf: totalOf,
    canDoubleTotal: canDoubleTotal,
    rowKeyFor: rowKeyFor,
    upLabel: upLabel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  G.BJStrategie = API;
})(typeof window !== 'undefined' ? window : globalThis);
