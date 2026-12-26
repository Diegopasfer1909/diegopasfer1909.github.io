'use strict';

const q = s => document.querySelector(s);
const qa = s => Array.from(document.querySelectorAll(s));

let english = false;

/* ---------- Shared helpers ---------- */

const eur = cents => (cents / 100).toLocaleString(english ? 'en-GB' : 'es-ES', {
  style: 'currency', currency: 'EUR', useGrouping: english ? true : 'always' // es-ES leaves 1210,00 ungrouped by default
});

function setChoice(selector, element) {
  for (const b of qa(selector)) b.setAttribute('aria-pressed', String(element === b));
}

// Emptying the region first makes screen readers repeat a message that has not changed.
const liveTimers = new Map();
function say(selector, text) {
  const el = q(selector);
  clearTimeout(liveTimers.get(el));
  el.textContent = '';
  liveTimers.set(el, setTimeout(() => { el.textContent = text; }, 60));
}
function hushAll() {
  for (const el of qa('#ff-live, #sync-live, #inv-live, #chart-live, #maze-live')) {
    clearTimeout(liveTimers.get(el));
    el.textContent = '';
  }
}

// Calls step(0..1) with an ease-out curve and returns a function that cancels it.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
function tween(ms, step) {
  if (reducedMotion.matches) {
    step(1);
    return () => {};
  }
  let frame, start;
  const run = now => {
    start ??= now;
    const t = Math.min(1, (now - start) / ms);
    if (t < 1) frame = requestAnimationFrame(run);
    step(1 - (1 - t) ** 3);
  };
  frame = requestAnimationFrame(run);
  return () => cancelAnimationFrame(frame);
}

const prng = seed => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const priceRandom = prng(290), mazeRandom = prng(2421161074);

/* ---------- Phones ---------- */

// Both phones run the same screens. They are cloned first so the language switch finds their text.
const phones = { a: q('#phone-a'), b: q('#phone-b') };
for (const phone of Object.values(phones)) {
  phone.append(q('#phone-app').content.cloneNode(true));
  phone.querySelector('.me').textContent = phone.dataset.initial;
}

/* ---------- Language ---------- */

const translated = qa('[data-en]').map(el => [el, el.textContent]);
const labelled = qa('[data-en-label]').map(el => [el, el.getAttribute('aria-label')]);
const metaDescription = q('meta[name="description"]');
const description = {
  es: metaDescription.content,
  en: 'Projects by Diego Pascual Ferrer: FamilyFinance for tracking savings and investments, Household Rhythm for organising the home, PDF invoices to Excel and portfolio analysis in Python.'
};

function changeLanguage(lang) {
  english = lang === 'en';
  document.documentElement.lang = lang;
  document.title = 'Diego Pascual Ferrer · ' + (english ? 'Software engineering' : 'Ingeniería de software');
  metaDescription.content = description[lang];
  q('meta[property="og:description"]').content = description[lang];
  for (const [el, es] of translated) el.textContent = english ? el.dataset.en : es;
  for (const [el, es] of labelled) el.setAttribute('aria-label', english ? el.dataset.enLabel : es);
  setChoice('[data-lang]', q('[data-lang="' + lang + '"]'));
  q('#rotate').title = english ? 'Rotate shape' : 'Girar figura';
  q('#rotate').setAttribute('aria-label', q('#rotate').title);
  stillText();
  hushAll();
  chartText();
  renderWealth();
  renderSync();
  renderInvoices();
  renderMazeText();
}

function initialLang() {
  const known = lang => lang === 'en' || lang === 'es';
  const asked = new URLSearchParams(location.search).get('lang');
  if (known(asked)) return asked;
  try {
    const kept = localStorage.getItem('dpf-lang');
    if (known(kept)) return kept;
  } catch { /* storage can be blocked */ }
  return 'es';
}

function rememberLang(lang) {
  try { localStorage.setItem('dpf-lang', lang); } catch { /* storage can be blocked */ }
  try {
    const url = new URL(location.href);
    if (lang === 'en') url.searchParams.set('lang', 'en');
    else url.searchParams.delete('lang');
    history.replaceState(history.state, '', url);
  } catch { /* some embedded views refuse history changes */ }
}

for (const button of qa('[data-lang]')) button.onclick = () => {
  changeLanguage(button.dataset.lang);
  rememberLang(button.dataset.lang);
};

/* ---------- Current section in the menu ---------- */

const sections = qa('.site-nav a').map(a => [a, q(a.getAttribute('href'))]);
let marking = false;

function markSection() {
  marking = false;
  let current = null;
  for (const [a, target] of sections) {
    if (target.getBoundingClientRect().top <= innerHeight * 0.35) current = a;
  }
  // The footer may be too short to reach the reading line.
  if (scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2) current = sections.at(-1)[0];
  for (const [a] of sections) {
    if (a === current) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  }
}
function queueMark() {
  if (marking) return;
  marking = true;
  requestAnimationFrame(markSection);
}
addEventListener('scroll', queueMark, { passive: true });
addEventListener('resize', queueMark);

/* ---------- 3D knot ---------- */

// The three meshes are built locally from parametric curves. No model or tracking requests.
const canvas = q('#knot'), ctx = canvas.getContext('2d');
const tau = 2 * Math.PI, { sin, cos } = Math;
const unit = p => { const d = Math.hypot(...p) || 1; return p.map(n => n / d); };
const minus = (a, b) => a.map((v, i) => v - b[i]);
const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];
let shape = 0, theta = .28, tilt = -.21, spin = -.27, mesh = null, drag = null, requested = false;
let idleClock = 0, idleFrame = 0, idleAt = 0, restUntil = 0, knotSeen = true, still = false;
let drawCost = 0, skipped = false;

function curve(t) {
  if (shape === 0) return [sin(t) + 2 * sin(2 * t), cos(t) - 2 * cos(2 * t), -1.13 * sin(3 * t)];
  if (shape === 1) return [(2 + cos(2 * t)) * cos(3 * t), (2 + cos(2 * t)) * sin(3 * t), 1.2 * sin(4 * t)];
  return [2.4 * cos(t), 2.4 * sin(t), .27 * sin(3 * t)];
}

function rot([x, y, z]) {
  const a = x * cos(theta) + z * sin(theta), b = -x * sin(theta) + z * cos(theta);
  const c = y * cos(tilt) - b * sin(tilt), d = y * sin(tilt) + b * cos(tilt);
  return [a * cos(spin) - c * sin(spin), a * sin(spin) + c * cos(spin), d];
}

function build() {
  const n = [208, 246, 136][shape], s = 40, r = [.675, .435, .89][shape];
  const p = new Float32Array(n * s * 3), normal = new Float32Array(n * s * 3);
  let reach = 0;
  for (let i = 0; i < n; i++) {
    const t = tau * i / n, c = curve(t), tan = unit(minus(curve(t + .001), curve(t - .001)));
    const axis = unit(cross(tan, [0, 0, 1])), up = cross(tan, axis);
    for (let j = 0; j < s; j++) {
      const a = tau * j / s, at = (i * s + j) * 3;
      for (let k = 0; k < 3; k++) {
        normal[at + k] = axis[k] * cos(a) + up[k] * sin(a);
        p[at + k] = c[k] + r * normal[at + k];
      }
      reach = Math.max(reach, Math.hypot(p[at], p[at + 1], p[at + 2]));
    }
  }
  const size = n * s * 3;
  mesh = { n, s, p, normal, reach, P: new Float32Array(size), N: new Float32Array(size), depth: new Float32Array(n * s) };
  drawKnot();
}

// The scale depends on the shape and not on the angle, so the figure keeps its size while it turns.
function drawKnot() {
  requested = false;
  if (!ctx) return;
  const { n, s, p, normal, reach, P, N, depth } = mesh, W = canvas.width, H = canvas.height;
  const scale = Math.min(W, H) * .492 / reach, density = W / canvas.clientWidth || 2;

  // Idle motion turns the figure on its own axis; the rest of the rotation belongs to the visitor.
  const kept = theta, roll = .14 * idleClock;
  theta += .16 * sin(.38 * idleClock);
  const X = rot([cos(roll), sin(roll), 0]), Y = rot([-sin(roll), cos(roll), 0]), Z = rot([0, 0, 1]);
  theta = kept;
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
    P[i + k] = (X[k] * p[i] + Y[k] * p[i + 1] + Z[k] * p[i + 2]) * scale + (k === 0 ? W / 2 : k === 1 ? H / 2 : 0);
    N[i + k] = X[k] * normal[i] + Y[k] * normal[i + 1] + Z[k] * normal[i + 2];
  }

  const faces = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < s; j++) {
    const k = (i + 1) % n * s, h = (j + 1) % s, a = i * s + j;
    const A = a * 3, B = (k + j) * 3, C = (k + h) * 3, D = (i * s + h) * 3;
    if (N[A + 2] + N[B + 2] + N[C + 2] + N[D + 2] < -.26) continue;
    depth[a] = P[A + 2] + P[B + 2] + P[C + 2] + P[D + 2];
    faces.push(a);
  }
  faces.sort((a, b) => depth[a] - depth[b]);

  ctx.clearRect(0, 0, W, H);
  ctx.lineJoin = 'round';
  for (const a of faces) {
    const i = Math.floor(a / s), j = a % s, k = (i + 1) % n * s, h = (j + 1) % s;
    const A = a * 3, B = (k + j) * 3, C = (k + h) * 3, D = (i * s + h) * 3;
    const nx = (N[A] + N[C]) / 2, ny = (N[A + 1] + N[C + 1]) / 2, nz = (N[A + 2] + N[C + 2]) / 2;
    const near = depth[a] / (4 * scale * reach); // -1 at the back, 1 at the front
    const light = Math.max(0, -.40 * nx - .70 * ny + .59 * nz);
    const v = Math.max(.03, Math.min(1, .13 + .82 * light + .13 * near));
    const half = Math.max(0, -.24 * nx - .52 * ny + .82 * nz);
    const spec = .5 * half ** 8 + .5 * half ** 22; // soft sheen and a brighter core
    const edge = (1 - Math.max(0, nz)) ** 2.4, rim = edge * (.35 + .65 * Math.max(0, .75 * nx + .66 * ny));
    const shade = 'rgb(' + Math.round(6 + 32 * v + 96 * spec + 40 * rim) + ',' + Math.round(14 + 66 * v + 118 * spec + 92 * rim) + ',' + Math.round(78 + 176 * v + 30 * spec + 96 * rim) + ')';
    ctx.beginPath();
    ctx.moveTo(P[A], P[A + 1]); ctx.lineTo(P[B], P[B + 1]); ctx.lineTo(P[C], P[C + 1]); ctx.lineTo(P[D], P[D + 1]);
    ctx.closePath();
    ctx.fillStyle = ctx.strokeStyle = shade;
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(P[D], P[D + 1]); ctx.lineTo(P[A], P[A + 1]); ctx.lineTo(P[B], P[B + 1]);
    ctx.lineWidth = .62 * density;
    ctx.strokeStyle = 'rgba(190,226,255,' + (.16 + .3 * light + .12 * near).toFixed(2) + ')';
    ctx.stroke();
  }
}

function schedule() {
  if (requested) return;
  requested = true;
  requestAnimationFrame(drawKnot);
}

function fit() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const d = Math.min(2, Math.max(1.5, devicePixelRatio || 1));
  const W = Math.round(w * d), H = Math.round(h * d);
  if (W === canvas.width && H === canvas.height) return;
  canvas.width = W;
  canvas.height = H;
  drawKnot();
}

// Each turn adds to the pending goal, so quick clicks and key presses all count.
let goal = null, stopTurn = () => {};
function haltKnot() {
  stopTurn();
  goal = null;
}
function turn(dTheta, dTilt, dSpin, ms) {
  stopTurn();
  restKnot(2500);
  const from = [theta, tilt, spin], [a, b, c] = goal || from;
  const to = goal = [a + dTheta, b + dTilt, c + dSpin];
  stopTurn = tween(ms, p => {
    [theta, tilt, spin] = from.map((v, i) => v + (to[i] - v) * p);
    if (p === 1) goal = null;
    schedule();
  });
}

// Idle rotation. It waits while someone turns the figure, and stops when the page or the figure is out of
// sight, with the pause button, or when the system asks for reduced motion.
function restKnot(ms) {
  restUntil = performance.now() + ms;
}
const mayIdle = () => !still && knotSeen && !document.hidden && !reducedMotion.matches;
function idle(now) {
  idleFrame = mayIdle() ? requestAnimationFrame(idle) : 0;
  const dt = Math.min(.05, (now - idleAt) / 1000);
  idleAt = now;
  if (!idleFrame || drag || goal || now < restUntil) return;
  idleClock += dt * Math.min(1, (now - restUntil) / 900); // picks up speed gently after a rest
  if (drawCost > 9 && (skipped = !skipped)) return; // slow devices draw every other frame
  const began = performance.now();
  drawKnot();
  drawCost += (performance.now() - began - drawCost) * .1;
}
function wakeKnot() {
  if (idleFrame || !mayIdle()) return;
  idleAt = performance.now();
  idleFrame = requestAnimationFrame(idle);
}
function stillText() {
  const button = q('#still');
  button.title = still ? (english ? 'Resume animation' : 'Reanudar animación') : (english ? 'Pause animation' : 'Pausar animación');
  button.setAttribute('aria-label', button.title);
}

const fullTurn = () => turn(.68, 0, .28, 420);

const knotKeys = {
  ArrowLeft: () => turn(-.28, 0, 0, 200),
  ArrowRight: () => turn(.28, 0, 0, 200),
  ArrowUp: () => turn(0, .28, 0, 200),
  ArrowDown: () => turn(0, -.28, 0, 200),
  ' ': fullTurn,
  Enter: fullTurn
};
canvas.onkeydown = e => {
  if (e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(knotKeys, e.key)) return;
  e.preventDefault();
  knotKeys[e.key]();
};
canvas.onpointerdown = e => {
  if (!e.isPrimary || e.button) return;
  haltKnot();
  drag = [e.clientX, e.clientY, theta, tilt];
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = e => {
  if (!drag || !e.isPrimary) return;
  theta = drag[2] + (e.clientX - drag[0]) * .009;
  tilt = drag[3] - (e.clientY - drag[1]) * .009;
  schedule();
};
canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = e => {
  if (!drag || !e.isPrimary) return;
  drag = null;
  restKnot(2500);
};

for (const button of qa('[data-shape]')) button.onclick = () => {
  haltKnot();
  restKnot(1200);
  shape = Number(button.dataset.shape);
  theta = [.28, .28, .8][shape];
  tilt = [-.21, -.51, -.78][shape];
  spin = [-.27, .17, -.41][shape];
  setChoice('[data-shape]', button);
  build();
};
q('#rotate').onclick = fullTurn;
q('#still').onclick = () => {
  still = !still;
  document.documentElement.toggleAttribute('data-still', still);
  stillText();
  wakeKnot();
};

build();
fit();
if ('ResizeObserver' in window) new ResizeObserver(fit).observe(canvas);
else addEventListener('resize', fit);
if ('IntersectionObserver' in window) new IntersectionObserver(entries => {
  knotSeen = entries.at(-1).isIntersecting;
  wakeKnot();
}).observe(canvas);
document.addEventListener('visibilitychange', wakeKnot);
reducedMotion.addEventListener('change', wakeKnot);
wakeKnot();

/* ---------- FamilyFinance ---------- */

// Fictitious balances in euros. Each transfer moves money between two accounts of the same owner.
const ffPeople = {
  ana: { cash: 4600, equity: 14450, bonds: 4000, transfer: ['Revolut', 'IBKR', 800] },
  leo: { cash: 2700, equity: 6500, bonds: 4000, transfer: ['BBVA', 'MyInvestor', 450] },
  ines: { cash: 12000, equity: 0, bonds: 0, goal: 16000, transfer: ['ING', 'Revolut', 500] }
};
let ffOwner = 'all', ffMonths = 24, ffPrivate = false;

// Four samples a month, ending at today's balances. All periods use the same history.
const ffRandom = prng(813);
for (const person of Object.values(ffPeople)) {
  const invested = person.equity + person.bonds;
  person.history = Array.from({ length: 97 }, (_, i) => {
    const t = i / 96, noise = () => i === 96 ? 0 : ffRandom() - .5;
    const cash = person.goal ? person.cash - 400 * Math.ceil((96 - i) / 4) : person.cash * (.65 + .35 * t) + 1250 * noise();
    const growth = person === ffPeople.leo ? Math.min(t * 1.4, 1 + 1.6 * (1 - t)) : t;
    const value = invested * (.48 + .52 * growth + .08 * noise() + .04 * Math.sin(i * Math.PI / 12));
    return { cash: Math.round(cash), total: Math.round(cash + value) };
  });
}

function ffMoney(value, sign = false) {
  if (ffPrivate) return '••••••';
  const prefix = value < 0 ? '−' : sign && value > 0 ? '+' : '';
  return prefix + eur(Math.round(Math.abs(value) * 100));
}

function ffPercent(value, digits, signed = false) {
  return value.toLocaleString(english ? 'en-GB' : 'es-ES', {
    style: 'percent', signDisplay: signed ? 'exceptZero' : 'auto',
    minimumFractionDigits: digits, maximumFractionDigits: digits
  }).replace('-', '−');
}

function drawWaterline(people, target) {
  const points = people[0].history.map((_, i) => {
    const sum = key => people.reduce((n, p) => n + p.history[i][key], 0);
    return { cash: sum('cash'), total: sum('total') };
  }).slice(-4 * ffMonths - 1);
  const { cash, total } = points.at(-1);
  const ceiling = Math.max(target || 0, ...points.map(p => p.total));
  const y = n => (143 - 131 * n / ceiling).toFixed(2);
  const line = key => points.map((p, i) => (4 + 312 * i / (points.length - 1)) + ' ' + y(p[key]));
  const base = line('cash'), top = line('total');
  q('#ff-base').setAttribute('d', 'M' + base.join('L') + 'V144H4Z');
  q('#ff-cash-line').setAttribute('d', 'M' + base.join('L'));
  q('#ff-top').setAttribute('d', target ? '' : 'M' + top.join('L') + 'L' + base.reverse().join('L') + 'Z');
  q('#ff-invested-line').setAttribute('d', target ? '' : 'M' + top.join('L'));
  q('#ff-goal').setAttribute('d', target ? 'M4 ' + y(target) + 'H316' : '');
  q('#ff-tip').setAttribute('cy', y(total));
  q('#ff-tip').setAttribute('fill', target ? 'var(--cash)' : 'var(--equity)');

  const change = total / points[0].total - 1;
  const span = english ? 'over ' + ffMonths + ' months' : 'en ' + ffMonths + ' meses';
  const delta = ffPercent(change, 2, true);
  const key = target ? (english ? 'House deposit' : 'Entrada del piso') : (english ? 'Invested' : 'Invertido');
  const progress = target ? ffPercent(cash / target, 1) : '';
  const goalLabel = english ? 'of goal' : 'del objetivo';
  q('#ff-from').textContent = new Date(Date.UTC(2026, 11 - ffMonths, 1)).toLocaleDateString(english ? 'en-GB' : 'es-ES', {
    month: 'short', year: 'numeric', timeZone: 'UTC'
  });
  q('#ff-total').textContent = ffMoney(total);
  q('#ff-change').textContent = target ? progress : delta;
  q('#ff-change').classList.toggle('loss', change < 0);
  q('#ff-span').textContent = target ? goalLabel : span;
  q('#ff-cash').textContent = ffMoney(cash);
  q('#ff-key').textContent = key;
  q('#ff-other').textContent = ffMoney(target || total - cash);
  q('.ff-split').toggleAttribute('data-goal', !!target);
  const split = target ? key + ', ' + progress + ' ' + goalLabel + '.'
    : (english ? 'Cash below, investments above.' : 'Efectivo debajo e inversiones encima.');
  const summary = (english ? 'Net worth' : 'Patrimonio neto') + ' ' + delta + ' ' + span + '. ' + split;
  q('#ff-chart').setAttribute('aria-label', summary);
  return summary;
}

function renderHoldings(people) {
  const sum = key => people.reduce((n, p) => n + p[key], 0);
  const total = sum('cash') + sum('equity') + sum('bonds');
  const assets = [
    ['cash', english ? 'Cash' : 'Efectivo'],
    ['equity', english ? 'Global equity fund' : 'Fondo de bolsa global'],
    ['bonds', english ? 'Euro bond fund' : 'Fondo de bonos en euros']
  ];
  q('#ff-assets').textContent = ffMoney(total);
  const list = q('#ff-holdings'), bar = q('.ff-bar');
  list.replaceChildren();
  bar.replaceChildren();
  for (const [key, name] of assets) {
    const value = sum(key);
    if (!value) continue;
    const mark = document.createElement('i'), row = document.createElement('div');
    mark.style.background = row.style.borderColor = 'var(--' + key + ')';
    mark.style.flex = value / total;
    bar.append(mark);
    const label = document.createElement('dt'), amount = document.createElement('dd');
    label.textContent = name;
    amount.textContent = ffMoney(value) + ' · ' + ffPercent(value / total, 1);
    row.append(label, amount);
    list.append(row);
  }
  const cash = ffPercent(sum('cash') / total, 1);
  return english ? 'Portfolio. ' + cash + ' cash.' : 'Cartera. ' + cash + ' en efectivo.';
}

function renderTransfer([source, target, amount]) {
  q('#ff-moved').textContent = ffMoney(amount);
  q('#ff-source').textContent = source;
  q('#ff-target').textContent = target;
  q('#ff-out').textContent = ffMoney(-amount);
  q('#ff-in').textContent = ffMoney(amount, true);
  q('#ff-net').textContent = ffMoney(0);
  return english ? 'Transfer from ' + source + ' to ' + target + '. Net worth unchanged.'
    : 'Traspaso de ' + source + ' a ' + target + '. El patrimonio no cambia.';
}

function renderWealth(announce = false) {
  const person = ffPeople[ffOwner], people = person ? [person] : Object.values(ffPeople);
  const eye = q('#ff-eye');
  eye.setAttribute('aria-pressed', String(ffPrivate));
  eye.title = ffPrivate ? (english ? 'Show amounts' : 'Mostrar importes') : eye.getAttribute('aria-label');
  const name = person ? q('.ff-owners [aria-pressed="true"] span').textContent : q('[data-owner="all"]').getAttribute('aria-label');
  const hidden = english ? 'Amounts hidden.' : 'Importes ocultos.';
  const summary = {
    'ff-overview': drawWaterline(people, person?.goal),
    'ff-portfolio': renderHoldings(people),
    'ff-transfers': renderTransfer(people[0].transfer)
  };
  const screen = q('.ff-tabs [aria-pressed="true"]').getAttribute('aria-controls');
  for (const panel of qa('.ff-body > div')) panel.toggleAttribute('data-on', panel.id === screen);
  if (announce) {
    const amount = ffPrivate ? hidden : q('#' + screen + ' .ff-total').textContent + '.';
    say('#ff-live', name + '. ' + amount + ' ' + summary[screen]);
  }
}

for (const button of qa('[data-owner], [data-range], .ff-tabs button, #ff-eye')) button.onclick = () => {
  if (button.dataset.owner) {
    ffOwner = button.dataset.owner;
    setChoice('[data-owner]', button);
  } else if (button.dataset.range) {
    ffMonths = Number(button.dataset.range);
    setChoice('[data-range]', button);
  } else if (button.id === 'ff-eye') ffPrivate = !ffPrivate;
  else setChoice('.ff-tabs button', button);
  renderWealth(true);
};

/* ---------- Shared household ---------- */

// Two simulated phones, all local. `shared` is the server copy and `seen` is the last copy Ana received.
// A tick stays in `pending` until it reaches the server; while Ana is offline, hers wait there.
// Groceries and chores share the same queue: positions 0 to 4 are products and the rest are chores.
const GROCERIES = 5;
const buttonsOf = d => Array.from(phones[d].querySelectorAll('[data-i]'));
const syncButtons = { a: buttonsOf('a'), b: buttonsOf('b') }, glow = {};
const nameOf = i => (i < GROCERIES ? syncButtons.a[i] : syncButtons.a[i].parentElement).querySelector('.nm').textContent.replace('\u00ad', ''); // without the soft hyphen
const SYNC_MS = 420;

/* sync-model:start */
const shared = [false, true, false, false, false, false, false, false], seen = shared.slice();
const pending = { a: new Map(), b: new Map() };
let link = 'online', linkRun = 0; // 'online' | 'offline' | 'syncing'

const base = (d, i) => (d === 'a' ? seen : shared)[i];
const view = (d, i) => pending[d].has(i) ? pending[d].get(i).value : base(d, i);

function commit(d, i, op) {
  if (pending[d].get(i) !== op || (d === 'a' && link !== 'online')) return false;
  pending[d].delete(i);
  shared[i] = op.value;
  if (link === 'online') seen[i] = op.value;
  return true;
}

function tick(d, i) {
  const value = !view(d, i);
  if (value === base(d, i)) pending[d].delete(i); // ticked back: nothing left to send
  else {
    const op = { value };
    pending[d].set(i, op);
    if (link === 'online') carry(d);
    if (d === 'b' || link === 'online') setTimeout(() => {
      if (!commit(d, i, op)) return;
      const arrived = d === 'a' || link === 'online';
      if (arrived) flash(d === 'a' ? 'b' : 'a');
      renderSync();
      say('#sync-live', sharedText(d, i, arrived));
    }, SYNC_MS);
  }
  if (d === 'a' && link === 'offline') say('#sync-live', queuedText(pending.a.size));
  renderSync();
}

function toggleLink() {
  const run = ++linkRun;
  if (link !== 'offline') {
    link = 'offline';
    renderSync();
    say('#sync-live', english ? 'Ana is offline.' : 'Ana está sin conexión.');
    return;
  }
  link = 'syncing';
  renderSync();
  setTimeout(() => {
    if (run !== linkRun) return;
    link = 'online';
    const queued = [...pending.a]; // Ana's queued changes win when she reconnects
    for (const [i, op] of queued) commit('a', i, op);
    shared.forEach((value, i) => { seen[i] = value; });
    flash('a');
    flash('b');
    renderSync();
    say('#sync-live', (english ? 'Ana is back online.' : 'Ana vuelve a estar en línea.') + (queued.length ? ' ' + syncedText(queued.length) : ''));
  }, SYNC_MS);
}
/* sync-model:end */

function sharedText(d, i, arrived) {
  const item = nameOf(i), other = d === 'a' ? 'Leo' : 'Ana';
  if (arrived) return english ? `“${item}” updated on ${other}’s phone.` : `Cambio en «${item}» compartido con ${other}.`;
  return english ? `“${item}” updated. Ana will see it when she reconnects.` : `Cambio en «${item}» guardado. Ana lo verá cuando se reconecte.`;
}
function queuedText(n) {
  if (!n) return english ? 'No changes waiting to sync.' : 'No hay cambios en cola.';
  if (english) return n + (n === 1 ? ' change' : ' changes') + ' waiting to sync.';
  return n + (n === 1 ? ' cambio' : ' cambios') + ' en cola.';
}
function syncedText(n) {
  if (english) return n + (n === 1 ? ' change' : ' changes') + ' synced.';
  return n + (n === 1 ? ' cambio sincronizado.' : ' cambios sincronizados.');
}

function flash(d) {
  const phone = phones[d];
  phone.classList.add('synced');
  clearTimeout(glow[d]);
  glow[d] = setTimeout(() => phone.classList.remove('synced'), 750);
}

// Sends a dot across the bridge between the two phones.
function carry(d) {
  const bridge = q('#bridge');
  delete bridge.dataset.carry;
  void bridge.offsetWidth; // restarts the animation
  bridge.dataset.carry = d;
}

function renderSync() {
  for (const d of ['a', 'b']) {
    syncButtons[d].forEach((b, i) => {
      const waiting = d === 'a' && link !== 'online' && pending.a.has(i);
      b.setAttribute('aria-pressed', String(view(d, i)));
      if (waiting) {
        b.dataset.pending = '';
        b.setAttribute('aria-describedby', 'sync-pending');
      } else {
        delete b.dataset.pending;
        b.removeAttribute('aria-describedby');
      }
    });
    const left = syncButtons[d].map((_, i) => !view(d, i));
    phones[d].querySelector('[data-count="groceries"]').textContent = left.slice(0, GROCERIES).filter(Boolean).length;
    phones[d].querySelector('[data-count="tasks"]').textContent = left.slice(GROCERIES).filter(Boolean).length;
  }
  const online = english ? 'Online' : 'En línea', n = pending.a.size, status = q('#status-a'), button = q('#offline');
  const state = link === 'online' ? online
    : link === 'syncing' ? (english ? 'Syncing…' : 'Sincronizando…')
    : (english ? 'Offline' : 'Sin conexión');
  const queue = document.createElement('span');
  queue.className = 'queue';
  if (link === 'offline' && n) queue.textContent = ' · ' + n + (english ? ' queued' : ' en cola');
  status.replaceChildren(state, queue);
  status.classList.toggle('off', link !== 'online');
  if (link !== 'online') phones.a.querySelector('.banner span').textContent = state + queue.textContent.replace(' · ', '\u00a0· ').replace(/(\d+) /, '$1\u00a0');
  phones.a.dataset.link = q('#bridge').dataset.link = link;
  q('#status-b').textContent = online;
  button.toggleAttribute('data-off', link !== 'online');
  if (link === 'offline') button.textContent = english ? 'Reconnect Ana' : 'Reconectar a Ana';
  else button.textContent = english ? 'Disconnect Ana' : 'Desconectar a Ana';
}

// Both phones always show the same screen, so a change on one can be seen arriving on the other.
function openScreen(name) {
  for (const phone of Object.values(phones)) {
    for (const panel of phone.querySelectorAll('[data-panel]')) panel.toggleAttribute('data-on', panel.dataset.panel === name);
    for (const tab of phone.querySelectorAll('[data-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.tab === name));
  }
  const title = phones.a.querySelector(`[data-tab="${name}"] span`).textContent;
  say('#sync-live', english ? `Both phones now show ${title}.` : `Los dos móviles muestran ${title}.`);
}

for (const d of ['a', 'b']) {
  syncButtons[d].forEach((b, i) => { b.onclick = () => tick(d, i); });
  for (const tab of phones[d].querySelectorAll('[data-tab]')) tab.onclick = () => openScreen(tab.dataset.tab);
  // The tile disappears with its screen, so focus moves to the matching tab.
  for (const tile of phones[d].querySelectorAll('[data-go]')) tile.onclick = () => {
    openScreen(tile.dataset.go);
    phones[d].querySelector(`[data-tab="${tile.dataset.go}"]`).focus({ preventScroll: true });
  };
}
q('#offline').onclick = toggleLink;

/* ---------- Invoices ---------- */

// The fictitious batch that ships with the pilot, in cents.
const invoices = {
  'DEMO-001': { file: 'demo-001.pdf', page: 1, base: 100000, vat: 21000, irpf: 0, total: 121000 },
  'DEMO-002': { file: 'demo-002.pdf', page: 1, base: 100000, vat: 21000, irpf: 15000, total: 106000 },
  'DEMO-003': { file: 'demo-003.pdf', page: 1, base: 100000, vat: 21000, irpf: 0, total: 120900 }
};
const invSum = v => v.base + v.vat - v.irpf;
const invBad = id => invSum(invoices[id]) !== invoices[id].total;
const invShown = () => Object.keys(invoices).filter(id => invFilter === 'all' || invBad(id));
let invChosen = 'DEMO-003', invFilter = 'all';

function invoiceWhy(id) {
  const v = invoices[id], sum = invSum(v);
  const terms = (english ? 'Net + VAT' : 'Base + IVA') + (v.irpf ? ' − IRPF' : '');
  if (!invBad(id)) return terms + (english ? ' matches the invoice total.' : ' coinciden con el total de la factura.');
  const gap = eur(Math.abs(sum - v.total));
  return english
    ? terms + ' comes to ' + eur(sum) + ', but the invoice says ' + eur(v.total) + '. Difference: ' + gap + '.'
    : terms + ' suman ' + eur(sum) + ', pero la factura indica ' + eur(v.total) + '. Diferencia: ' + gap + '.';
}

function renderInvoices() {
  const v = invoices[invChosen], shown = invShown(), why = q('#inv-why');
  for (const row of qa('#inv-rows tr')) {
    const id = row.dataset.invoice, chosen = id === invChosen;
    row.hidden = !shown.includes(id);
    row.toggleAttribute('data-selected', chosen);
    row.querySelector('button').setAttribute('aria-pressed', String(chosen));
    row.querySelector('td span').textContent = eur(invoices[id].total);
  }
  q('#inv-file').textContent = v.file;
  q('#inv-page').textContent = v.page;
  q('#inv-base').textContent = eur(v.base);
  q('#inv-vat').textContent = eur(v.vat);
  q('#inv-irpf-row').hidden = !v.irpf;
  q('#inv-irpf').textContent = v.irpf ? '−' + eur(v.irpf) : '';
  q('#inv-sum').textContent = eur(invSum(v));
  q('#inv-total').textContent = eur(v.total);
  why.textContent = invoiceWhy(invChosen);
  why.classList.toggle('bad', invBad(invChosen));
}

q('#inv-rows').onclick = e => {
  const row = e.target.closest('tr');
  if (!row) return;
  invChosen = row.dataset.invoice;
  renderInvoices();
  say('#inv-live', invChosen + '. ' + invoiceWhy(invChosen));
};
for (const button of qa('[data-inv-filter]')) button.onclick = () => {
  invFilter = button.dataset.invFilter;
  const shown = invShown(), n = shown.length;
  if (!shown.includes(invChosen)) invChosen = shown[0];
  setChoice('[data-inv-filter]', button);
  renderInvoices();
  const count = english ? n + (n === 1 ? ' invoice shown. ' : ' invoices shown. ') : n + (n === 1 ? ' factura visible. ' : ' facturas visibles. ');
  say('#inv-live', count + invChosen + '. ' + invoiceWhy(invChosen));
};

/* ---------- Portfolio chart ---------- */

// Fixed synthetic values, twelve per month. Each period is measured from its own first value.
const prices = [100];
for (let i = 1; i <= 144; i++) prices.push(prices[i - 1] + .135 + (priceRandom() - .51) * 2.65 + .21 * Math.sin(i / 6));
const startOf = p => prices.length - 1 - 12 * p;
let period = 12, chartFrom = startOf(period), stopZoom = () => {};

// `from` can fall between two points while the chart zooms.
function drawLine(from) {
  chartFrom = from;
  const last = prices.length - 1, first = Math.floor(from), part = from - first;
  const data = [[from, prices[first] + (part ? (prices[first + 1] - prices[first]) * part : 0)]];
  for (let i = first + 1; i <= last; i++) data.push([i, prices[i]]);
  const values = data.map(p => p[1]), lo = Math.min(...values), hi = Math.max(...values);
  const x = i => (5 + 487 * (i - from) / (last - from)).toFixed(2);
  const y = v => (172 - 154 * (v - lo) / (hi - lo || 1)).toFixed(2);
  const d = 'M' + data.map(([i, v]) => x(i) + ' ' + y(v)).join(' L');
  q('#line').setAttribute('d', d);
  q('#fill').setAttribute('d', d + ' L492 188 H5 Z');
  q('#zero').setAttribute('d', 'M5 ' + y(values[0]) + 'H494');
  q('#tip').setAttribute('cx', 492);
  q('#tip').setAttribute('cy', y(values.at(-1)));
}

function chartText() {
  const data = prices.slice(startOf(period));
  const percent = n => n.toLocaleString(english ? 'en-GB' : 'es-ES', {
    style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2
  }).replace('-', '−');
  let peak = data[0], drop = 0;
  for (const v of data) {
    peak = Math.max(peak, v);
    drop = Math.min(drop, v / peak - 1);
  }
  const change = percent(data.at(-1) / data[0] - 1);
  const span = english ? 'over ' + period + ' months' : 'en ' + period + ' meses';
  const worst = (english ? 'Simulated maximum drawdown: ' : 'Caída máxima simulada: ') + percent(drop);
  q('#value').textContent = change;
  q('#value-label').textContent = span;
  q('#chart-stat').textContent = worst;
  const summary = change + ' ' + span + '. ' + worst + '.';
  q('#chart').setAttribute('aria-label', (english ? 'Simulated portfolio performance: ' : 'Evolución simulada de una cartera: ') + summary);
  return summary;
}

for (const button of qa('[data-month]')) button.onclick = () => {
  period = Number(button.dataset.month);
  setChoice('[data-month]', button);
  stopZoom();
  const from = chartFrom, to = startOf(period);
  stopZoom = tween(320, p => drawLine(from + (to - from) * p));
  say('#chart-live', chartText());
};

/* ---------- Maze ---------- */

let mazeSteps = 0, stopTrace = () => {};

function drawMaze() {
  const columns = 21, rows = 8, N = columns * rows, start = 0, end = N - 1;
  const adj = i => [i % columns ? i - 1 : -1, i % columns < columns - 1 ? i + 1 : -1, i - columns, i + columns].filter(k => k >= 0 && k < N);
  let blocked, path;
  for (let round = 0; round < 240; round++) {
    blocked = Array.from({ length: N }, (_, i) => i !== start && i !== end && mazeRandom() < .285);
    const todo = [start], parent = new Map([[start, null]]);
    for (let k = 0; k < todo.length; k++) {
      const a = todo[k];
      if (a === end) break;
      for (const b of adj(a)) if (!parent.has(b) && !blocked[b]) { todo.push(b); parent.set(b, a); }
    }
    if (!parent.has(end)) continue;
    path = [];
    for (let i = end; i !== null; i = parent.get(i)) path.unshift(i);
    if (path.length > 29) break;
  }
  if (!path) {
    blocked = Array(N).fill(false);
    path = [...Array.from({ length: columns }, (_, i) => i), ...Array.from({ length: rows - 1 }, (_, i) => (i + 2) * columns - 1)];
  }
  const x = i => i % columns * 24 + 12, y = i => Math.floor(i / columns) * 24 + 12;
  let s = blocked.map((wall, i) => wall
    ? '<rect class="maze-wall" x="' + (x(i) - 9.8) + '" y="' + (y(i) - 9.8) + '" width="19.6" height="19.6" rx="3"/>'
    : '<circle class="maze-dot" cx="' + x(i) + '" cy="' + y(i) + '" r="1.7"/>').join('');
  const points = path.map(i => x(i) + ',' + y(i)).join(' ');
  for (const layer of ['maze-halo', 'maze-path']) s += '<polyline class="' + layer + '" pathLength="1" points="' + points + '"/>';
  s += '<circle class="maze-start" cx="' + x(start) + '" cy="' + y(start) + '" r="7.5"/>';
  s += '<rect class="maze-end" x="' + (x(end) - 6.5) + '" y="' + (y(end) - 6.5) + '" width="13" height="13" rx="1.5" transform="rotate(45 ' + x(end) + ' ' + y(end) + ')"/>';
  q('#map').innerHTML = s;
  mazeSteps = path.length - 1;
}

// Draws the route from start to end; p goes from 0 to 1.
function traceMaze(p) {
  for (const layer of qa('#map polyline')) {
    layer.style.strokeDasharray = p < 1 ? p + ' 2' : '';
    layer.style.visibility = p ? '' : 'hidden';
  }
}

function renderMazeText() {
  const steps = mazeSteps + (english ? ' steps' : ' pasos');
  q('#steps').textContent = steps;
  q('#map').setAttribute('aria-label', (english ? 'Shortest path through the maze: ' : 'Camino más corto entre dos puntos: ') + steps);
}

q('#again').onclick = () => {
  drawMaze();
  renderMazeText();
  stopTrace();
  if (!reducedMotion.matches) traceMaze(0);
  stopTrace = tween(900, traceMaze);
  say('#maze-live', (english ? 'New maze. Shortest path: ' : 'Nuevo laberinto. Camino más corto: ') + q('#steps').textContent + '.');
};

/* ---------- Scroll reveal ---------- */

// Only hides what is still below the fold, and only when this script can bring it back.
function setUpReveal() {
  if (!('IntersectionObserver' in window) || reducedMotion.matches) return;
  const root = document.documentElement;
  const seer = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) if (isIntersecting) {
      target.classList.add('is-in');
      seer.unobserve(target);
    }
  }, { rootMargin: '0px 0px -7% 0px' });
  for (const el of qa('.sectionhead, .project, .section > h2, .cards article, .stack-groups, .steps li, .end > div')) {
    if (el.getBoundingClientRect().top < innerHeight) continue;
    el.classList.add('reveal');
    seer.observe(el);
  }
  root.classList.add('js-reveal');
  reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) root.classList.remove('js-reveal'); });
}

/* ---------- Start ---------- */

drawMaze();
drawLine(chartFrom);
changeLanguage(initialLang());
markSection();
setUpReveal();
