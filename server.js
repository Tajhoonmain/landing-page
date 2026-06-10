/* ============================================================
   Lumen — zero-dependency Node server
   Serves the static frontend + a small JSON API:
     POST /api/analyze  { text }            -> { findings:[{k,t}], status }
     POST /api/signup   { name, email }     -> { ok, id }
     GET  /api/health                       -> { ok, uptime }
   No npm install required. Run:  node server.js
   ============================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const LEADS_FILE = path.join(__dirname, 'leads.json');

/* ---------- the analysis engine (server-side source of truth) ---------- */
const TOPICS = [
  { test: /churn|cancel|leav|retention|unsubscrib|trial/i, res: [
    { k: 'pattern', t: 'Cancellations cluster right after the <b>trial-to-paid transition</b> — a conversion problem, not a product problem.' },
    { k: 'opp', t: 'Add a guided day-5 check-in during the trial. Accounts that hit an activation milestone retain <b>3–4× longer</b>.' },
    { k: 'risk', t: 'If churn holds here, it erases roughly one month of new-customer growth every quarter. Treat as <b>high priority</b>.' },
    { k: 'auto', t: 'Trigger an automated win-back sequence the moment a cancellation reason mentions price or value.' }
  ]},
  { test: /api|timeout|timing out|latency|downtime|integration|endpoint|server|slow|crash/i, res: [
    { k: 'risk', t: 'Timeouts at <b>peak hours</b> point to a capacity ceiling — every failed request during checkout is lost revenue.' },
    { k: 'insight', t: 'Failures concentrated at peak suggest the issue is <b>load</b>, not code. A cache or queue in front of the endpoint usually resolves it.' },
    { k: 'auto', t: 'Set a latency alert at 2× baseline so the problem reaches you before it reaches customers.' },
    { k: 'opp', t: 'Recovering even half of failed peak-hour checkouts could lift conversion with zero new traffic.' }
  ]},
  { test: /tag|categoriz|manual|hours|repetit|sort|organiz|admin|busywork|spend time/i, res: [
    { k: 'auto', t: 'A textbook automation: route incoming feedback by <b>topic and sentiment</b> automatically — no manual tagging.' },
    { k: 'opp', t: 'Reclaiming this time compounds — a few hours a week adds up to several work-weeks a year.' },
    { k: 'insight', t: 'Manual sorting also delays insight. Automating it surfaces patterns in <b>real time</b>, not at week’s end.' },
    { k: 'pattern', t: 'Tasks you repeat on a fixed cadence are the highest-ROI automation candidates in your workflow.' }
  ]},
  { test: /revenue|sales|flat|growth|traffic|convert|conversion|funnel|pricing|price|mrr/i, res: [
    { k: 'pattern', t: 'Traffic up while revenue is flat means the leak is in the <b>funnel</b>, not the top of it.' },
    { k: 'opp', t: 'Fix the step with the steepest drop-off first — small conversion gains there beat more traffic every time.' },
    { k: 'insight', t: 'Segment by source: if one channel converts far better, shifting spend toward it lifts revenue on the same budget.' },
    { k: 'auto', t: 'Auto-flag any week where traffic rises but conversion falls, so funnel leaks never go unnoticed.' }
  ]},
  { test: /feedback|customer|support|ticket|complaint|review|nps|survey/i, res: [
    { k: 'insight', t: 'Recurring themes in feedback are your roadmap — when the same request appears 3+ times, it is a signal, not noise.' },
    { k: 'opp', t: 'Turn your most-requested feature into a public commitment; it converts hesitant prospects and reduces churn risk.' },
    { k: 'pattern', t: 'Sentiment shifts often precede churn by weeks. Tracking them gives you an early-warning system.' },
    { k: 'auto', t: 'Auto-summarize daily support volume into one digest so you read the signal, not every ticket.' }
  ]}
];
const GENERIC = [
  { k: 'insight', t: 'Lumen connects this note to related activity across your workspace to surface what it really means in context.' },
  { k: 'opp', t: 'There is likely a quick win here — the highest-leverage move is usually the one you can act on this week.' },
  { k: 'pattern', t: 'Watching how this trends over the next 7 days will show whether it is a blip or a pattern worth acting on.' },
  { k: 'auto', t: 'Anything you would check on a schedule, Lumen can monitor for you and alert only when it matters.' }
];
const ORDER = { risk: 0, opp: 1, insight: 2, pattern: 3, auto: 4 };

function analyze(text) {
  const picks = [], used = {};
  for (const topic of TOPICS) {
    if (topic.test.test(text)) {
      for (const r of topic.res) { if (!used[r.k + r.t]) { picks.push(r); used[r.k + r.t] = 1; } }
    }
  }
  if (picks.length < 3) {
    for (const r of GENERIC) { if (picks.length < 4 && !picks.some(p => p.k === r.k)) picks.push(r); }
  }
  picks.sort((a, b) => ORDER[a.k] - ORDER[b.k]);
  const seen = {}, ordered = [];
  for (const p of picks) { if (!seen[p.k]) { ordered.push(p); seen[p.k] = 1; } }
  for (const p of picks) { if (ordered.indexOf(p) === -1 && ordered.length < 5) ordered.push(p); }
  return ordered.slice(0, 5);
}

/* ---------- helpers ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2'
};

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req, limit = 1e5) {
  return new Promise((resolve, reject) => {
    let data = '', size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) { reject(new Error('payload too large')); req.destroy(); return; }
      data += chunk;
    });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('invalid json')); } });
    req.on('error', reject);
  });
}

function serveStatic(req, res) {
  let urlPath = decodeURIComponent((req.url.split('?')[0]) || '/');
  if (urlPath === '/') urlPath = '/index.html';
  // prevent path traversal
  const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      // SPA-style fallback to index.html for unknown non-API GETs
      fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, idx) => {
        if (e2) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end(idx);
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

/* ---------- server ---------- */
const started = Date.now();
const server = http.createServer(async (req, res) => {
  const url = (req.url || '').split('?')[0];

  // tiny permissive CORS so the page works from any origin during dev
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  if (url === '/api/health') return json(res, 200, { ok: true, uptime: Math.round((Date.now() - started) / 1000) });

  if (url === '/api/analyze' && req.method === 'POST') {
    try {
      const { text } = await readBody(req);
      if (typeof text !== 'string' || !text.trim()) return json(res, 400, { error: 'A non-empty `text` field is required.' });
      const findings = analyze(text.trim());
      return json(res, 200, { status: 'ok', count: findings.length, findings });
    } catch (e) {
      return json(res, 400, { error: e.message || 'Bad request' });
    }
  }

  if (url === '/api/signup' && req.method === 'POST') {
    try {
      const { name, email } = await readBody(req);
      const validEmail = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
      if (!name || !String(name).trim()) return json(res, 400, { error: 'Name is required.' });
      if (!validEmail) return json(res, 400, { error: 'A valid email is required.' });
      const lead = { id: 'ld_' + Date.now().toString(36), name: String(name).trim(), email: email.trim().toLowerCase(), at: new Date().toISOString() };
      // append to a local JSON file (best-effort; never blocks the response on failure)
      fs.readFile(LEADS_FILE, 'utf8', (err, raw) => {
        let arr = [];
        if (!err) { try { arr = JSON.parse(raw); } catch { arr = []; } }
        arr.push(lead);
        fs.writeFile(LEADS_FILE, JSON.stringify(arr, null, 2), () => {});
      });
      return json(res, 200, { ok: true, id: lead.id });
    } catch (e) {
      return json(res, 400, { error: e.message || 'Bad request' });
    }
  }

  if (url.startsWith('/api/')) return json(res, 404, { error: 'Unknown endpoint' });

  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);

  res.writeHead(405); res.end('Method Not Allowed');
});

server.listen(PORT, () => {
  console.log(`\n  Lumen running →  http://localhost:${PORT}\n  API: POST /api/analyze · POST /api/signup · GET /api/health\n`);
});
