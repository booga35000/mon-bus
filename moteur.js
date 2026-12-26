// Moteur de Mon Bus : jours, trajets et temps réel. Aucun accès à l'écran, testable avec Node.
// Toutes les heures sont en minutes depuis minuit (08:04 = 484).
const Moteur = (() => {
  const VACANCES = [["2026-12-19", "2027-01-03"], ["2027-02-13", "2027-02-28"], ["2027-04-10", "2027-04-25"], ["2027-05-07", "2027-05-07"], ["2027-07-04", "2027-08-31"]];
  const FERIES = ["2027-03-29", "2027-05-01", "2027-05-06", "2027-05-08", "2027-05-17", "2027-07-14", "2027-08-15"];
  const AUCUN = ["2026-12-25", "2027-01-01"]; // pas de bus du tout
  const MARCHE = 70;       // mètres par minute
  const DETOUR = 1.3;      // rues, par rapport au vol d'oiseau
  const CHANGE = 2;        // minutes au moins pour changer de bus
  const PEINE = 10;        // un changement doit faire gagner plus de 10 minutes
  const PIED_MAX = 450;    // mètres à pied entre deux bus
  const PIED_FIN = 1000;   // mètres à pied pour finir le trajet

  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const minutes = (d) => d.getHours() * 60 + d.getMinutes();
  const hhmm = (m) => { m = Math.round(m); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`; };
  const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  function metres(a, b) {
    const x = (b.lon - a.lon) * Math.cos((a.lat + b.lat) * Math.PI / 360), y = b.lat - a.lat;
    return Math.hypot(x, y) * 111195;
  }
  const aPied = (m) => (m < 60 ? 0 : Math.max(1, Math.round(m * DETOUR / MARCHE)));

  let J, Q = [], passages, voisins, finals, parNom;
  function charger(donnees) {
    J = donnees;
    Q = J.arrets.map(([nom, lat, lon], i) => ({ i, nom, lat, lon }));
    parNom = new Map();
    for (const q of Q) { if (!parNom.has(q.nom)) parNom.set(q.nom, []); parNom.get(q.nom).push(q); }
    // Les arrêts entre lesquels on peut marcher
    voisins = Q.map((a) => Q.filter((b) => b !== a && metres(a, b) <= PIED_MAX).map((b) => [b.i, aPied(metres(a, b))]));
    finals = new Map();
    J.parcours.forEach((p, i) => { p.i = i; });
    passages = Q.map(() => []);
    J.parcours.forEach((p) => p.a.forEach((q, k) => passages[q].push([p.i, k])));
  }

  const classe = (jour) => {
    const k = iso(jour), s = jour.getDay();
    if (AUCUN.includes(k)) return 0;
    if (s === 0 || FERIES.includes(k)) return 16;
    if (s === 6) return 4;
    if (VACANCES.some(([a, b]) => k >= a && k <= b)) return 8;
    return s === 3 ? 2 : 1;
  };
  const vacances = (jour) => VACANCES.some(([a, b]) => iso(jour) >= a && iso(jour) <= b);

  // Les bus d'un jour, rangés par parcours. h = heures prévues ; retard, direct : remplis par le temps réel.
  function busDuJour(jour) {
    const bit = classe(jour), k = iso(jour), version = k < J.bascule ? 1 : 2;
    return J.parcours.map((p) => p.h.flatMap(([profil, courses]) => courses
      .filter(([, j, v]) => (j & bit) && (!v || v === version))
      .map(([d, , v]) => ({ id: `${p.i}/${d}/${v}/${profil[profil.length - 1]}`, p, ligne: J.lignes[p.l], vers: p.v, h: profil.map((o) => d + o), retard: 0, direct: false, vieux: k > J.lignes[p.l].fin })))
      .sort((a, b) => a.h[0] - b.h[0]));
  }

  // Points de départ possibles : { lat, lon } ou nom d'arrêt. Renvoie [[quai, minutes à pied]].
  function acces(depuis) {
    if (typeof depuis === "string") {
      const ici = parNom.get(depuis) || [];
      return ici.map((q) => [q.i, 0]);
    }
    const d = Q.map((q) => [q.i, metres(depuis, q)]).sort((a, b) => a[1] - b[1]);
    const rayon = Math.max(700, Math.min(3000, d[0][1] + 300));
    return d.filter(([, x]) => x <= rayon).map(([q, x]) => [q, aPied(x)]);
  }

  // Arrêts d'où l'on peut finir à pied : Map quai -> minutes
  function finirAPied(vers) {
    if (!finals.has(vers)) {
      const but = parNom.get(vers) || [];
      finals.set(vers, new Map(Q.map((q) => [q.i, Math.min(...but.map((b) => (b === q ? 0 : metres(q, b))))]).filter(([, m]) => m <= PIED_FIN).map(([q, m]) => [q, aPied(m)])));
    }
    return finals.get(vers);
  }

  // Meilleur trajet à partir de t0. sauf : bus à ne pas prendre en premier.
  function chercher(bus, depuis, vers, t0, sauf) {
    const depart = acces(depuis), cible = (parNom.get(vers) || [])[0];
    if (!cible || !depart.length) return null;
    // On ne finit à pied que sur un petit bout du trajet (un quart de la distance)
    const loin = metres(Q[depart[0][0]], cible) / 4, but = new Map([...finirAPied(vers)].filter(([q, m]) => m <= 2 || metres(Q[q], cible) <= loin));
    if (!but.size || !depart.length || depuis === vers) return null;
    const INF = 1e9, tours = [new Map()];
    for (const [q, t] of depart) tours[0].set(q, { t: t0 + t, pied: t, prec: null });
    const sur = new Map([...tours[0]].map(([q, e]) => [q, e.t]));
    let best = null;
    for (let k = 1; k <= 3; k++) {
      const avant = tours[k - 1], apres = new Map(), aVoir = new Map();
      for (const q of avant.keys()) for (const [p, i] of passages[q]) if (!aVoir.has(p) || aVoir.get(p) > i) aVoir.set(p, i);
      for (const [p, i0] of aVoir) {
        const par = J.parcours[p], l = bus[p];
        if (!l.length) continue;
        let b = null, monte = -1, etat = null;
        for (let i = i0; i < par.a.length; i++) {
          const q = par.a[i];
          if (b && i > monte) {
            const t = b.h[i] + b.retard;
            if (t < (sur.get(q) ?? INF)) { sur.set(q, t); apres.set(q, { t, bus: b, monte, descend: i, etat }); }
          }
          const e = avant.get(q);
          if (!e || i === par.a.length - 1) continue;
          const pret = e.t + (k > 1 ? CHANGE : 0);
          const x = l.find((c) => c.h[i] + c.retard >= pret && !(k === 1 && sauf && sauf.has(c.id)));
          // Un bus plus tôt, ou le même bus à un arrêt où l'on marche moins
          if (x && (!b || x.h[i] + x.retard < b.h[i] + b.retard || (x === b && (e.marche ?? e.pied ?? 0) < (etat.marche ?? etat.pied ?? 0)))) { b = x; monte = i; etat = e; }
        }
      }
      // Finir à pied compte double : on préfère le bus qui dépose à l'arrêt
      for (const [q, m] of but) {
        const e = apres.get(q);
        if (e) { const cout = e.t + 2 * m + PEINE * (k - 1); if (!best || cout < best.cout) best = { e, cout, m }; }
      }
      // À pied jusqu'aux arrêts voisins, pour changer
      for (const [q, e] of [...apres]) for (const [v, m] of voisins[q]) {
        const t = e.t + m;
        if (t < (sur.get(v) ?? INF)) { sur.set(v, t); apres.set(v, { ...e, t, marche: m }); }
      }
      if (!apres.size) break;
      tours.push(apres);
    }
    if (!best) return null;
    const etapes = [];
    for (let e = best.e; e && e.bus; e = e.etat) etapes.unshift({ bus: e.bus, monte: e.monte, descend: e.descend, apres: e.marche || 0 });
    etapes[etapes.length - 1].apres = best.m;
    return finir(etapes, tours[0].get(etapes[0].bus.p.a[etapes[0].monte]).pied, best.cout);
  }
  function finir(etapes, pied, cout) {
    const t = { etapes, pied, cout };
    for (const e of etapes) {
      e.de = Q[e.bus.p.a[e.monte]]; e.a = Q[e.bus.p.a[e.descend]];
      e.departPrevu = e.bus.h[e.monte]; e.depart = e.departPrevu + e.bus.retard; e.arrivee = e.bus.h[e.descend] + e.bus.retard;
    }
    const der = etapes[etapes.length - 1];
    t.depart = etapes[0].depart; t.arrivee = der.arrivee + der.apres;
    t.id = etapes.map((e) => e.bus.id).join("+");
    return t;
  }

  // Plusieurs trajets, du plus tôt arrivé au plus tard, chacun avec un premier bus différent.
  function trajets(bus, depuis, vers, t0, combien = 4) {
    const res = [], sauf = new Set();
    for (let n = 0; n < combien + 6 && res.length < combien; n++) {
      let t = chercher(bus, depuis, vers, t0, sauf);
      if (!t) break;
      // Avec un changement, partir plus tard si l'on arrive à la même heure
      for (let i = 0; i < 6 && t.etapes.length > 1; i++) {
        const mieux = chercher(bus, depuis, vers, t.depart - t.pied + 1, sauf);
        if (!mieux || mieux.arrivee > t.arrivee || mieux.etapes.length > t.etapes.length) break;
        t = mieux;
      }
      sauf.add(t.etapes[0].bus.id);
      // Un détour qui part plus tôt sans arriver plus tôt ne sert à rien
      const inutile = (x, y) => x.etapes.length > 1 && y.depart - y.pied >= x.depart - x.pied && y.arrivee <= x.arrivee + PEINE * Math.max(0, x.etapes.length - y.etapes.length);
      if (res.some((x) => inutile(t, x) || x.id === t.id)) continue;
      for (let i = res.length - 1; i >= 0; i--) if (inutile(res[i], t)) res.splice(i, 1);
      res.push(t);
    }
    return res.sort((a, b) => a.cout - b.cout || b.depart - a.depart);
  }

  // Prochain trajet, aujourd'hui ou un autre jour (8 jours au plus)
  function prochainJour(depuis, vers, maintenant) {
    for (let j = 1; j <= 8; j++) {
      const d = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() + j);
      const t = trajets(busDuJour(d), depuis, vers, 0, 1)[0];
      if (t) return { jour: d, dans: j, trajet: t };
    }
    return null;
  }

  // ---------- Temps réel (page officielle Baïa des QR codes) ----------
  const cles = (nom) => J.direct[nom] || [];
  // Les lignes du tableau : [{ ligne, dest, dans, theorique }]
  function lireDirect(html) {
    const res = [];
    for (const r of html.split(/<div style=['"]display:table-row;['"]>/).slice(1)) {
      const l = r.match(/>\s*(\w+)\s*<\/text>/), d = r.match(/class=['"][^'"]*\bdestination\b[^'"]*['"][^>]*>([^<]*)/), a = r.match(/class=['"]row-cell schedule['"][^>]*>([\s\S]*?)<\/div>/);
      if (!l || !d || !a) continue;
      const h = a[1].match(/(\d+):(\d\d)/), proche = /approche|imminent|quai/i.test(a[1]);
      if (!h && !proche) continue;
      res.push({ ligne: l[1], dest: d[1].trim(), dans: h ? h[1] * 60 + +h[2] : 0, theorique: /images\/T\.png/i.test(a[1]) });
    }
    return res;
  }
  const memeSens = (dest, bus) => {
    const d = norm(dest), fin = norm(Q[bus.p.a[bus.p.a.length - 1]].nom), v = norm(bus.vers);
    return d === v || d === fin || (d.length > 5 && (v.includes(d) || fin.includes(d) || d.includes(v) || d.includes(fin)));
  };
  // Reporte les temps d'attente lus à un arrêt sur les bus du jour. Renvoie le nombre de bus reconnus.
  function appliquerDirect(bus, nomArret, rangs, m) {
    const quais = new Set((parNom.get(nomArret) || []).map((q) => q.i)), libres = [];
    for (const l of bus) for (const b of l) b.p.a.forEach((q, i) => { if (quais.has(q) && i < b.p.a.length - 1) libres.push({ b, i, h: b.h[i] }); });
    const paires = [];
    rangs.forEach((r, n) => {
      const t = m + r.dans;
      for (const x of libres) if (x.b.ligne.n === r.ligne && memeSens(r.dest, x.b)) {
        const e = t - x.h;
        if (e >= -8 && e <= 25) paires.push({ n, x, e, r });
      }
    });
    paires.sort((a, b) => Math.abs(a.e) - Math.abs(b.e));
    const lus = new Set(), pris = new Set();
    for (const { n, x, e, r } of paires) {
      if (lus.has(n) || pris.has(x.b)) continue;
      lus.add(n); pris.add(x.b);
      x.b.direct = !r.theorique; x.b.vu = true; x.b.retard = r.theorique ? 0 : Math.abs(e) <= 1 && r.dans > 1 ? 0 : e;
    }
    // Un bus attendu tout de suite, absent alors que l'arrêt annonce d'autres bus : on le signale
    if (rangs.length) for (const x of libres) if (!x.b.vu && x.h >= m && x.h <= m + 15) x.b.absent = true;
    for (const l of bus) l.sort((a, b) => a.h[0] + a.retard - b.h[0] - b.retard);
    return lus.size;
  }

  // Où en est-on dans le bus : renvoie le rang du prochain arrêt, ou null si la position est loin du parcours
  function dansLeBus(etape, pos) {
    const a = etape.bus.p.a; let mieux = null;
    if (metres(pos, etape.de) < 250) return null;
    for (let i = etape.monte; i < etape.descend; i++) {
      const p = Q[a[i]], q = Q[a[i + 1]], k = Math.cos(p.lat * Math.PI / 180);
      const vx = (q.lon - p.lon) * k, vy = q.lat - p.lat, wx = (pos.lon - p.lon) * k, wy = pos.lat - p.lat;
      const n = vx * vx + vy * vy, u = n ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / n)) : 0;
      const d = Math.hypot(wx - u * vx, wy - u * vy) * 111195;
      if (!mieux || d < mieux.d) mieux = { d, i, u };
    }
    return mieux && mieux.d < 400 ? { prochain: mieux.i + 1, x: mieux.i + mieux.u } : null;
  }

  return { charger, busDuJour, trajets, prochainJour, classe, vacances, cles, lireDirect, appliquerDirect, dansLeBus, metres, minutes, hhmm, iso, norm, aPied,
    get arrets() { return Q; }, get noms() { return [...parNom.keys()]; }, quais: (nom) => parNom.get(nom) || [], get lignes() { return J.lignes; }, get donnees() { return J; } };
})();
if (typeof module !== "undefined") module.exports = Moteur;
