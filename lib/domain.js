'use strict';
// The checks. Code does every number: it reads the eligibility, claims and participation files, applies the contract's
// terms as the reading gives them, and computes each guarantee's actual result, the verdict, the fees at risk and the
// refund. A reading (from the agent, the stored sample reading or the pattern reader) only says what the contract's
// terms are, and every term must quote the contract word for word and carry its figure inside that quote, or it is
// rejected here before any number uses it.
const S = require('./sample');

// ---------- small helpers
const pad = n => String(n).padStart(2, '0');
const norm = s => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
const r2 = v => Math.round(v * 100) / 100;
const fmt$ = v => v == null || isNaN(v) ? 'n/a' : (v < 0 ? '-$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const fmtPct = (v, d) => v == null || isNaN(v) ? 'n/a' : (v * 100).toFixed(d == null ? 1 : d) + '%';
const fmtX = v => v == null || isNaN(v) ? 'n/a' : v.toFixed(2) + 'x';
// A stated figure in short form: "five percent (5%)" becomes "5%", "two times (2.0x)" becomes "2.0x".
const short = f => !f ? '' : f.unit === '%' ? +(f.value * 100).toFixed(2) + '%' : f.unit === 'x' ? f.value.toFixed(1) + 'x' : f.unit === '$' ? fmt$(f.value) : String(f.value);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const mi = s => +s.slice(0, 4) * 12 + (+s.slice(5, 7) - 1);
const mstart = i => Math.floor(i / 12) + '-' + pad(i % 12 + 1) + '-01';
const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const addMonthsEnd = (s, n) => { const i = mi(s) + n; return new Date(Date.UTC(Math.floor(i / 12), i % 12 + 1, 0)).toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
function fmtDate(iso) { if (!iso) return ''; const m = MONTHS[+iso.slice(5, 7) - 1]; return m[0].toUpperCase() + m.slice(1) + ' ' + (+iso.slice(8, 10)) + ', ' + iso.slice(0, 4); }

function isoDate(s) {
  s = String(s == null ? '' : s).trim(); if (!s) return null; let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad(m[1]) + '-' + pad(m[2]);
  if ((m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/))) { const k = MONTHS.findIndex(x => x.startsWith(m[1].toLowerCase().slice(0, 3))); if (k >= 0) return m[3] + '-' + pad(k + 1) + '-' + pad(m[2]); }
  if ((m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})$/))) { const k = MONTHS.findIndex(x => x.startsWith(m[2].toLowerCase().slice(0, 3))); if (k >= 0) return m[3] + '-' + pad(k + 1) + '-' + pad(m[1]); }
  return null;
}
function money(s) { s = String(s == null ? '' : s).trim(); if (!s) return null; const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/[$\s]/g, '')); const v = parseFloat(s.replace(/[^0-9.]/g, '')); return isNaN(v) ? null : neg ? -v : v; }

function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false; text = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',' || c === '\t') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}
const key = h => String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
function table(text, want) {
  const rows = parseCSV(text); if (rows.length < 2) return { error: 'empty' };
  const head = rows[0].map(key), col = {};
  for (const [k, names] of Object.entries(want)) { const i = head.findIndex(h => names.includes(h)); if (i >= 0) col[k] = i; }
  return { head, col, rows: rows.slice(1) };
}
const ELIG_COLS = { member: ['member_id', 'member', 'memberid', 'mbr_id', 'patient_id'], employee: ['employee_id', 'subscriber_id', 'emp_id', 'subscriber'], rel: ['relationship', 'rel', 'relation', 'member_type', 'relationship_code'], start: ['coverage_start', 'start', 'start_date', 'effective_date', 'eff_date', 'coverage_effective'], end: ['coverage_end', 'end', 'end_date', 'term_date', 'termination_date', 'coverage_term'] };
const CLAIM_COLS = { id: ['claim_id', 'claim', 'claim_number', 'id'], member: ['member_id', 'member', 'memberid', 'mbr_id', 'patient_id'], date: ['service_date', 'date_of_service', 'dos', 'incurred_date', 'from_date', 'service_from'], paid_date: ['paid_date', 'check_date', 'payment_date', 'processed_date'], dx: ['dx_category', 'diagnosis_category', 'category', 'dx_group', 'diagnosis_group', 'condition_category'], group: ['procedure_group', 'procedure', 'service', 'service_category', 'procedure_category', 'service_type'], amount: ['paid_amount', 'paid', 'plan_paid', 'amount_paid', 'net_paid', 'paid_amt'] };
const PART_COLS = { member: ['member_id', 'member', 'memberid', 'mbr_id', 'participant_member_id'], enrolled: ['enrolled_on', 'enrollment_date', 'enrolled', 'enroll_date', 'enrolled_date', 'start_date'] };
const isEE = r => /^(ee|e|employee|subscriber|self|emp|primary)$/i.test(String(r || '').trim());
const isMSK = d => /musc|msk|ortho/i.test(String(d || ''));

// ---------- reading the inputs
const FIELDS = ['contract', 'scorecard', 'eligibility', 'claims', 'participation'];
const SAMPLE_IN = () => ({ contract: S.CONTRACT, scorecard: S.SCORECARD, eligibility: S.ELIGIBILITY, claims: S.CLAIMS, participation: S.PARTICIPATION, received_on: S.RECEIVED_ON });
const clean = s => String(s == null ? '' : s).replace(/\r\n?/g, '\n').trim();

function prepare(body) {
  body = body || {};
  const empty = !FIELDS.some(k => clean(body[k]));
  const src = empty ? Object.assign(SAMPLE_IN(), { as_of: body.as_of }) : body;
  const isSample = FIELDS.every(k => clean(src[k]) === clean(SAMPLE_IN()[k]));
  if (!clean(src.contract)) return { error: 'Paste the contract text with the performance guarantees.' };
  const warnings = [];

  const et = table(src.eligibility, ELIG_COLS);
  if (et.error || et.col.member == null || et.col.start == null) return { error: 'The eligibility file needs at least member_id and coverage_start columns.' };
  const members = new Map(); let badElig = 0;
  for (const r of et.rows) {
    const id = String(r[et.col.member] || '').trim(), s = isoDate(r[et.col.start]), e = et.col.end != null ? isoDate(r[et.col.end]) : null;
    if (!id || !s) { badElig++; continue; }
    const m = members.get(id) || { id, emp: et.col.employee != null ? String(r[et.col.employee] || '').trim() : '', rel: et.col.rel != null ? String(r[et.col.rel] || '').trim() : '', spans: [] };
    m.spans.push([s, e]); members.set(id, m);
  }
  if (badElig) warnings.push(badElig + ' eligibility row' + (badElig > 1 ? 's' : '') + ' had no member ID or start date and were left out.');
  const hasRel = et.col.rel != null;

  const ct = table(src.claims, CLAIM_COLS);
  if (ct.error || ['member', 'date', 'amount'].some(k => ct.col[k] == null)) return { error: 'The claims file needs member_id, service_date and paid_amount columns (paid_date, dx_category and procedure_group are used when present).' };
  const claims = []; let badClaims = 0;
  ct.rows.forEach((r, i) => {
    const date = isoDate(r[ct.col.date]), amt = money(r[ct.col.amount]);
    if (!date || amt == null) { badClaims++; return; }
    claims.push({ id: ct.col.id != null ? String(r[ct.col.id]).trim() : 'row ' + (i + 2), member: String(r[ct.col.member] || '').trim(), date, paid: ct.col.paid_date != null ? isoDate(r[ct.col.paid_date]) : null,
      dx: ct.col.dx != null ? String(r[ct.col.dx] || '').trim() : 'Musculoskeletal', group: ct.col.group != null ? String(r[ct.col.group] || '').trim() : '', amount: amt });
  });
  if (badClaims) warnings.push(badClaims + ' claim row' + (badClaims > 1 ? 's' : '') + ' had no service date or amount and were left out.');
  if (ct.col.dx == null) warnings.push('The claims file has no diagnosis category column, so every claim was treated as an MSK claim.');
  if (ct.col.paid_date == null) warnings.push('The claims file has no paid date column, so the runout window could not be applied.');

  let participants = [], sessionsWindow = null, sessionsCol = null;
  if (clean(src.participation)) {
    const pt = table(src.participation, PART_COLS);
    if (pt.error || pt.col.member == null || pt.col.enrolled == null) return { error: 'The participation file needs member_id and enrolled_on columns.' };
    sessionsCol = pt.head.findIndex(h => /^sessions?(_completed)?(_first|_in_first|_within)?_\d+_days?$/.test(h));
    if (sessionsCol < 0) sessionsCol = pt.head.findIndex(h => /^sessions?(_completed)?$/.test(h)); else sessionsWindow = +pt.head[sessionsCol].match(/(\d+)/)[1];
    if (sessionsCol < 0) sessionsCol = null;
    participants = pt.rows.map(r => ({ member: String(r[pt.col.member] || '').trim(), enrolled: isoDate(r[pt.col.enrolled]), sessions: sessionsCol != null ? money(r[sessionsCol]) : null })).filter(p => p.member && p.enrolled);
  }

  const contract = clean(src.contract), scorecard = clean(src.scorecard);
  const paras = []; contract.split(/\n/).forEach(l => { l = l.trim(); if (!l) return; const m = l.match(/^((?:[A-Z]{1,2}\.)?\d+(?:\.\d+)*\.?|\([a-z]\)|Section\s+[\w.]+)\s/); paras.push({ n: paras.length + 1, label: m ? m[1].replace(/\.$/, '') : '', text: l }); });
  const sentences = scorecard ? scorecard.split(/\n+/).map(s => s.trim()).filter(Boolean).flatMap(l => l.split(/(?<=[.!?])\s+(?=[A-Z])/)).map((t, i) => ({ n: i + 1, text: t })) : [];
  const asOf = isoDate(src.as_of) || new Date().toISOString().slice(0, 10);
  return { ctx: { contract, contractN: norm(contract), paras, scorecard, scorecardN: norm(scorecard), sentences, members, hasRel, claims, participants, sessionsWindow, hasSessions: sessionsCol != null,
    groups: [...new Set(claims.map(c => c.group).filter(Boolean))], receivedOn: isoDate(src.received_on), asOf, isSample, warnings } };
}

// ---------- reading a stated figure
const WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
function parseStated(s) {
  s = String(s == null ? '' : s).trim(); if (!s) return null;
  const par = s.match(/\(([^)]*\d[^)]*)\)/); const t = par ? par[1] : s;
  let m = t.match(/(-?\$?\s?-?[\d,]*\.?\d+)\s*(?:(k|m|thousand|million)(?![a-z]))?\s*(%|percent|x|times|days?|months?|points?)?/i);
  if (!m) { const w = norm(s).split(/[\s-]+/).map(x => WORDS[x]).filter(x => x != null); if (!w.length) return null; const v = w.reduce((a, b) => b === 100 ? (a || 1) * 100 : a + b, 0); const u = /percent/i.test(s) ? '%' : /times/i.test(s) ? 'x' : /day/i.test(s) ? 'days' : /month/i.test(s) ? 'months' : 'n'; return { value: u === '%' ? v / 100 : v, unit: u }; }
  let v = parseFloat(m[1].replace(/[$,\s]/g, '')); const mult = (m[2] || '').toLowerCase(); if (mult === 'k' || mult === 'thousand') v *= 1e3; if (mult === 'm' || mult === 'million') v *= 1e6;
  const after = (m[3] || '').toLowerCase() || (/percent/i.test(s) ? '%' : /\btimes\b/i.test(s) ? 'x' : /\bdays?\b/i.test(s) ? 'days' : /\bmonths?\b/i.test(s) ? 'months' : '');
  if (/\$/.test(m[1])) return { value: v, unit: '$' };
  if (after === '%' || after === 'percent') return { value: v / 100, unit: '%' };
  if (after === 'x' || after === 'times') return { value: v, unit: 'x' };
  if (/^day/.test(after)) return { value: v, unit: 'days' };
  if (/^month/.test(after)) return { value: v, unit: 'months' };
  return { value: v, unit: 'n' };
}
const inText = (needle, hayN) => { const n = norm(needle); return !!n && hayN.includes(n); };

// ---------- applying a reading: every term must be quoted from the contract, with its figure inside the quote
const METRICS = { engagement_rate: 'engagement rate', surgery_reduction: 'surgery reduction', savings_multiple: 'savings multiple', satisfaction: 'member satisfaction', other: 'other' };
const UNIT = { engagement_rate: '%', surgery_reduction: '%', savings_multiple: 'x' };

function apply(ctx, reading) {
  reading = reading || {}; const rejected = [], terms = { guarantees: [], vendor: {} };
  const rej = (what, why) => rejected.push({ what, why });
  const cq = (quote) => inText(quote, ctx.contractN);
  // A figure the reading gives: it must be written inside its quote, and the quote must be in the contract.
  function fig(label, o, unit, hay) {
    hay = hay || ctx.contractN; if (!o || !o.stated) return null;
    if (!o.quote || !inText(o.quote, hay)) { rej(label + ': "' + o.stated + '"', 'its quote is not in the ' + (hay === ctx.scorecardN ? 'scorecard' : 'contract') + ' word for word'); return null; }
    if (!inText(o.stated, norm(o.quote))) { rej(label + ': "' + o.stated + '"', 'the figure is not written in its quote'); return null; }
    const p = parseStated(o.stated); if (!p) { rej(label + ': "' + o.stated + '"', 'not a figure'); return null; }
    if (unit && p.unit !== unit && !(unit === 'n' && p.unit === 'days') && !(unit === '%' && p.unit === 'n' && false)) { rej(label + ': "' + o.stated + '"', 'expected ' + ({ '%': 'a percent', x: 'a multiple such as 2.0x', $: 'a dollar amount', n: 'a number', days: 'a number of days', months: 'a number of months' }[unit]) + ' and got ' + p.unit); return null; }
    return { value: p.value, unit: p.unit, stated: o.stated, quote: o.quote, section: o.section || '' };
  }
  const per = reading.periods || {};
  for (const k of ['baseline', 'measurement']) {
    const p = per[k]; if (!p) continue; const s = isoDate(p.start), e = isoDate(p.end);
    if (!p.quote || !cq(p.quote)) { rej(k + ' period', 'its quote is not in the contract word for word'); continue; }
    if (!s || !e || !inText(p.start, norm(p.quote)) || !inText(p.end, norm(p.quote))) { rej(k + ' period', 'its dates are not written in its quote'); continue; }
    if (s >= e) { rej(k + ' period', 'it ends before it starts'); continue; }
    terms[k] = { start: s, end: e, quote: p.quote };
  }
  terms.runout = fig('Claims runout', reading.runout, 'months');
  if (reading.runout && reading.runout.stated && !terms.runout) { const p = parseStated(reading.runout.stated); if (p && p.unit === 'n' && /month/i.test(reading.runout.quote || '') && inText(reading.runout.stated, norm(reading.runout.quote || '')) && cq(reading.runout.quote)) { rejected.pop(); terms.runout = { value: p.value, unit: 'months', stated: reading.runout.stated, quote: reading.runout.quote }; } }
  const f = reading.fees || {}; terms.pepm = fig('Program fee', { stated: f.pepm, quote: f.quote, section: f.section }, '$');
  terms.atRisk = fig('Fees at risk', reading.at_risk, '%');
  terms.dispute = fig('Dispute window', reading.dispute, 'n');
  const seen = new Set();
  for (const g of (Array.isArray(reading.guarantees) ? reading.guarantees : [])) {
    const id = String(g.id || ('G' + (terms.guarantees.length + 1))).slice(0, 12), name = String(g.name || id).slice(0, 80), metric = METRICS[g.metric] ? g.metric : 'other';
    if (seen.has(id)) { rej('Guarantee ' + id, 'the same id was given twice'); continue; }
    if (!g.quote || !cq(g.quote)) { rej('Guarantee "' + name + '"', 'its quote is not in the contract word for word'); continue; }
    const target = fig(name + ' target', { stated: g.target, quote: g.quote, section: g.section }, UNIT[metric] || null);
    if (!target) { if (!g.target) rej('Guarantee "' + name + '"', 'no target given'); continue; }
    seen.add(id);
    // The share of the fees at risk is often a separate sentence, so it may be anywhere in the paragraph the quote comes from.
    const para = ctx.paras.find(p => norm(p.text).includes(norm(g.quote))) || ctx.paras.find(p => norm(g.quote).includes(norm(p.text)));
    const share = g.at_risk_share ? fig(name + ' share of fees at risk', { stated: g.at_risk_share, quote: g.share_quote || (para && para.text.length > g.quote.length ? para.text : g.quote) }, '%') : null;
    const P = g.params || {}, params = {};
    if (metric === 'engagement_rate') { params.min_sessions = fig(name + ': sessions', P.min_sessions, 'n'); params.window_days = fig(name + ': days to complete them', P.window_days, 'n'); }
    if (metric === 'surgery_reduction') {
      const sg = P.surgery_groups || {}; const gs = Array.isArray(sg.groups) ? sg.groups : [];
      if (gs.length && (!sg.quote || !cq(sg.quote))) rej(name + ': surgery list', 'its quote is not in the contract word for word');
      else {
        const ok = [];
        for (const x of gs) {
          const hit = ctx.groups.find(c => norm(c) === norm(x));
          if (!hit) rej(name + ': surgery "' + x + '"', 'no claims carry that procedure group');
          else if (!inText(x.replace(/ies$/, 'y').replace(/s$/, ''), norm(sg.quote))) rej(name + ': surgery "' + x + '"', 'the contract quote does not name it');
          else if (!ok.includes(hit)) ok.push(hit);
        }
        if (ok.length) params.surgery_groups = { groups: ok, quote: sg.quote };
      }
    }
    if (metric === 'savings_multiple') { params.trend = fig(name + ': trend factor', P.trend, '%'); params.hcc_threshold = fig(name + ': high-cost claimant threshold', P.hcc_threshold, '$'); }
    terms.guarantees.push({ id, name, metric, section: String(g.section || '').slice(0, 20), quote: g.quote, target, share, params });
  }
  for (const v of (Array.isArray(reading.vendor_claims) ? reading.vendor_claims : [])) {
    const g = terms.guarantees.find(x => x.id === v.guarantee); if (!g) { if (v.guarantee) rej('Vendor figure for ' + v.guarantee, 'no accepted guarantee has that id'); continue; }
    const x = fig('Vendor figure for ' + g.name, { stated: v.stated, quote: v.quote }, UNIT[g.metric] || null, ctx.scorecardN);
    if (x) terms.vendor[g.id] = Object.assign(x, { says_met: v.says_met === true || (v.says_met == null && /\bmet\b/i.test(v.quote) && !/not met/i.test(v.quote)) });
  }
  terms.questions = (Array.isArray(reading.questions) ? reading.questions : []).map(x => typeof x === 'string' ? { question: x } : x).filter(x => x && x.question).slice(0, 8).map(x => ({ question: String(x.question).slice(0, 400), section: String(x.section || '').slice(0, 20) }));
  terms.summary = String(reading.summary || '').slice(0, 400);
  return { terms, rejected };
}

// ---------- population and claims arithmetic
function monthsIn(m, a, b) { // calendar months whose first day falls inside a coverage span and inside [a, b]
  let n = 0; const lo = mi(a) + (a.slice(8) === '01' ? 0 : 1), hi = mi(b);
  for (let i = lo; i <= hi; i++) { const d = mstart(i); if (m.spans.some(([s, e]) => s <= d && (!e || e >= d))) n++; }
  return n;
}
const coveredOn = (m, d) => !!m && m.spans.some(([s, e]) => s <= d && (!e || e >= d));

function evaluate(ctx, terms, rejected) {
  const out = { guarantees: [], issues: [], warnings: ctx.warnings.slice(), missing: [] };
  const B = terms.baseline, M = terms.measurement;
  if (!M) out.missing.push('the measurement period');
  if (!B) out.missing.push('the baseline period');
  const runout = terms.runout ? terms.runout.value : null;
  const inPeriod = (c, P) => P && c.date >= P.start && c.date <= P.end;
  const paidOk = (c, P) => runout == null || !c.paid || c.paid <= addMonthsEnd(P.end, runout);
  const known = c => ctx.members.has(c.member);
  // Claims that count as MSK Claims in a period: MSK diagnosis, incurred in it, paid inside the runout, for a member on the eligibility file.
  const validIn = P => ctx.claims.filter(c => inPeriod(c, P) && isMSK(c.dx) && paidOk(c, P) && known(c));
  const vB = B ? validIn(B) : [], vM = M ? validIn(M) : [];
  // Issues in the files themselves
  for (const [P, nm] of [[B, 'baseline'], [M, 'measurement']]) { if (!P || runout == null) continue; const late = ctx.claims.filter(c => inPeriod(c, P) && isMSK(c.dx) && known(c) && c.paid && !paidOk(c, P));
    if (late.length) out.issues.push({ type: 'paid after the runout', count: late.length, amount: r2(late.reduce((s, c) => s + c.amount, 0)), text: late.length + ' MSK claim' + (late.length > 1 ? 's' : '') + ' incurred in the ' + nm + ' period, ' + fmt$(late.reduce((s, c) => s + c.amount, 0)) + ' in all, were paid after ' + fmtDate(addMonthsEnd(P.end, runout)) + ', the end of the ' + terms.runout.value + '-month runout, so they are left out.', section: '' }); }
  const strangers = ctx.claims.filter(c => !known(c) && isMSK(c.dx));
  if (strangers.length) out.issues.push({ type: 'not on eligibility', count: strangers.length, amount: r2(strangers.reduce((s, c) => s + c.amount, 0)), text: strangers.length + ' MSK claim' + (strangers.length > 1 ? 's are' : ' is') + ' for member IDs that are not on the eligibility file (' + [...new Set(strangers.map(c => c.member))].slice(0, 4).join(', ') + '), so ' + (strangers.length > 1 ? 'they are' : 'it is') + ' left out.' });
  const other = ctx.claims.filter(c => !isMSK(c.dx)); if (other.length) out.info = other.length + ' claims have a diagnosis outside the musculoskeletal category and do not enter any guarantee.';

  // Population and fees
  let memMonths = 0, eeMonths = 0; const pm = M ? mi(M.end) - mi(M.start) + 1 : 0;
  if (M) for (const m of ctx.members.values()) { const n = monthsIn(m, M.start, M.end); memMonths += n; if (isEE(m.rel)) eeMonths += n; }
  const avgElig = M && pm ? memMonths / pm : null;
  const fees = terms.pepm && eeMonths ? r2(terms.pepm.value * eeMonths) : null;
  if (terms.pepm && M && !eeMonths) out.warnings.push(ctx.hasRel ? 'No member on the eligibility file is marked as the employee, so the program fees could not be worked out.' : 'The eligibility file has no relationship column, so the program fees (billed per employee) could not be worked out.');
  if (!terms.pepm) out.missing.push('the program fee');
  out.population = { member_months: memMonths, employee_months: eeMonths, avg_eligible: avgElig == null ? null : r2(avgElig), fees, period_months: pm };

  // Participants as the contract counts them
  const eg = terms.guarantees.find(g => g.metric === 'engagement_rate');
  const minS = eg && eg.params.min_sessions ? eg.params.min_sessions.value : null, win = eg && eg.params.window_days ? eg.params.window_days.value : null;
  const enrolled = M ? ctx.participants.filter(p => p.enrolled >= M.start && p.enrolled <= M.end) : [];
  const notElig = enrolled.filter(p => !coveredOn(ctx.members.get(p.member), p.enrolled));
  const seenP = new Set(); const dupes = [];
  for (const p of enrolled) { if (seenP.has(p.member)) dupes.push(p); seenP.add(p.member); }
  let engaged = null, fewSessions = [];
  const sessionsReady = minS != null && ctx.hasSessions && (win == null || ctx.sessionsWindow == null || ctx.sessionsWindow === win);
  if (sessionsReady) {
    const first = new Map(); for (const p of enrolled) if (!first.has(p.member)) first.set(p.member, p);
    engaged = [...first.values()].filter(p => coveredOn(ctx.members.get(p.member), p.enrolled) && p.sessions != null && p.sessions >= minS);
    fewSessions = [...first.values()].filter(p => coveredOn(ctx.members.get(p.member), p.enrolled) && !(p.sessions != null && p.sessions >= minS));
  }
  if (notElig.length) out.issues.push({ type: 'participant not eligible', count: notElig.length, text: notElig.length + ' rows in the vendor\'s participation file are for people who were not on the medical plan on their enrollment date (' + notElig.slice(0, 3).map(p => p.member).join(', ') + (notElig.length > 3 ? ' and others' : '') + '). The contract counts only Eligible Members, so they are left out.' });
  if (dupes.length) out.issues.push({ type: 'duplicate enrollment', count: dupes.length, text: dupes.length + ' members appear more than once in the participation file; only their first enrollment counts.' });
  const engagedIds = engaged ? new Map(engaged.map(p => [p.member, p])) : null;
  out.participants = { enrolled: enrolled.length, not_eligible: notElig.length, fewer_sessions: fewSessions.length, engaged: engaged ? engaged.length : null };

  for (const g of terms.guarantees) {
    const r = { id: g.id, name: g.name, metric: g.metric, section: g.section, quote: g.quote, target: short(g.target), target_stated: g.target.stated, target_value: g.target.value, share: g.share ? short(g.share) : null, share_value: g.share ? g.share.value : null, verdict: 'cannot check', actual: null, shown: 'n/a', how: '', terms: [], vendor: terms.vendor[g.id] || null };
    const need = [];
    if (g.metric === 'engagement_rate') {
      if (!M) need.push('the measurement period'); if (minS == null) need.push('how many sessions make an Engaged Participant');
      if (!ctx.participants.length) need.push('the vendor\'s participation file'); else if (!ctx.hasSessions) need.push('a sessions column in the participation file');
      if (minS != null && ctx.hasSessions && win != null && ctx.sessionsWindow != null && ctx.sessionsWindow !== win) need.push('sessions counted over ' + win + ' days (the file counts ' + ctx.sessionsWindow + ')');
      if (!need.length && avgElig) { r.actual = engaged.length / avgElig; r.shown = fmtPct(r.actual); r.verdict = r.actual + 1e-9 >= g.target.value ? 'met' : 'missed';
        r.how = engaged.length + ' Engaged Participants (enrolled in the period, on the plan that day, ' + minS + '+ sessions' + (win ? ' in ' + win + ' days' : '') + ') out of ' + Math.round(avgElig).toLocaleString('en-US') + ' Eligible Members on average.';
        r.counts = { engaged: engaged.length, avg_eligible: r2(avgElig) }; }
    } else if (g.metric === 'surgery_reduction') {
      const groups = g.params.surgery_groups ? g.params.surgery_groups.groups : null;
      if (!B || !M) need.push('both periods'); if (!groups) need.push('which procedures count as MSK Surgery'); if (!engagedIds) need.push('the Engaged Participants (from the engagement terms)');
      if (!need.length) {
        const isS = c => groups.includes(c.group); const dedupe = cs => [...new Map(cs.map(c => [c.member + '|' + c.group + '|' + c.date, c])).values()];
        const baseMembers = new Set(vB.map(c => c.member)), baseS = dedupe(vB.filter(isS));
        const after = dedupe(vM.filter(c => isS(c) && engagedIds.has(c.member) && c.date >= engagedIds.get(c.member).enrolled));
        const before = dedupe(vM.filter(c => isS(c) && engagedIds.has(c.member) && c.date < engagedIds.get(c.member).enrolled));
        const bRate = baseMembers.size ? baseS.length / baseMembers.size * 1000 : null, mRate = engaged.length ? after.length / engaged.length * 1000 : null;
        if (bRate) { r.actual = 1 - mRate / bRate; r.shown = fmtPct(r.actual); r.verdict = r.actual + 1e-9 >= g.target.value ? 'met' : 'missed';
          r.how = after.length + ' MSK Surgeries among ' + engaged.length + ' Engaged Participants after enrollment (' + mRate.toFixed(1) + ' per 1,000), against ' + baseS.length + ' among ' + baseMembers.size + ' members with an MSK Claim in the baseline period (' + bRate.toFixed(1) + ' per 1,000).' + (before.length ? ' ' + before.length + ' more surgeries came before those participants enrolled and do not count.' : '');
          r.counts = { surgeries_after: after.length, surgeries_before: before.length, engaged: engaged.length, base_surgeries: baseS.length, base_members: baseMembers.size, rate_after: r2(mRate), rate_base: r2(bRate) }; }
        const others = ctx.groups.filter(x => !groups.includes(x) && vB.concat(vM).some(c => c.group === x && c.amount >= 3000));
        if (others.length) r.terms.push('Not counted as MSK Surgery under this contract: ' + others.join(', ') + '.');
      }
    } else if (g.metric === 'savings_multiple') {
      const trend = g.params.trend ? g.params.trend.value : null, hcc = g.params.hcc_threshold ? g.params.hcc_threshold.value : null;
      if (!B || !M) need.push('both periods'); if (trend == null) need.push('the trend factor'); if (!engagedIds) need.push('the Engaged Participants (from the engagement terms)'); if (fees == null) need.push('the program fees');
      if (!need.length) {
        const sum = (cs, id) => cs.reduce((s, c) => s + (c.member === id ? c.amount : 0), 0);
        const byB = new Map(), byM = new Map(); vB.forEach(c => byB.set(c.member, (byB.get(c.member) || 0) + c.amount)); vM.forEach(c => byM.set(c.member, (byM.get(c.member) || 0) + c.amount));
        const high = hcc == null ? [] : engaged.filter(p => (byB.get(p.member) || 0) > hcc || (byM.get(p.member) || 0) > hcc);
        const keep = engaged.filter(p => !high.includes(p));
        let bPaid = 0, bMonths = 0, mPaid = 0, mMonths = 0;
        for (const p of keep) {
          const m = ctx.members.get(p.member), firstFull = mstart(mi(p.enrolled) + 1);
          bPaid += byB.get(p.member) || 0; bMonths += monthsIn(m, B.start, B.end);
          const n = firstFull <= M.end ? monthsIn(m, firstFull, M.end) : 0; mMonths += n;
          if (n) mPaid += vM.filter(c => c.member === p.member && c.date >= firstFull).reduce((s, c) => s + c.amount, 0);
        }
        void sum;
        if (bMonths && mMonths) {
          const bP = bPaid / bMonths, bT = bP * (1 + trend), mP = mPaid / mMonths, savings = (bT - mP) * mMonths;
          r.actual = savings / fees; r.shown = fmtX(r.actual); r.verdict = r.actual + 1e-9 >= g.target.value ? 'met' : 'missed';
          r.how = 'Engaged Participants\' MSK Claims were ' + fmt$(bP) + ' per member per month in the baseline period (' + fmt$(bT) + ' with the ' + g.params.trend.stated + ' trend) and ' + fmt$(mP) + ' after enrollment, over ' + mMonths.toLocaleString('en-US') + ' participant months: ' + fmt$(savings) + ' of Net Savings against ' + fmt$(fees) + ' of program fees.' + (high.length ? ' ' + high.length + ' High-Cost Claimant' + (high.length > 1 ? 's' : '') + ' over ' + g.params.hcc_threshold.stated + ' left out.' : '');
          r.counts = { base_pmpm: r2(bP), base_trended: r2(bT), meas_pmpm: r2(mP), participant_months: mMonths, savings: r2(savings), fees, high_cost: high.length, members: keep.length };
          if (hcc == null) r.terms.push('No high-cost claimant threshold was read, so nobody was left out.');
        } else need.push('Engaged Participants with months in both periods');
      }
    } else {
      need.push(g.metric === 'satisfaction' ? 'the vendor\'s survey results, which claims and eligibility files do not hold' : 'data these files do not hold');
    }
    if (need.length) r.need = need;
    out.guarantees.push(r);
  }

  // Fees at risk and refund
  const atRisk = terms.atRisk && fees != null ? r2(terms.atRisk.value * fees) : null;
  let refund = 0, owedKnown = atRisk != null;
  for (const r of out.guarantees) {
    r.at_risk = atRisk != null && r.share_value != null ? r2(atRisk * r.share_value) : null;
    if (r.verdict === 'missed') { if (r.at_risk == null) owedKnown = false; else refund += r.at_risk; }
  }
  const shareSum = out.guarantees.reduce((s, r) => s + (r.share_value || 0), 0);
  if (out.guarantees.length && Math.abs(shareSum - 1) > 0.005 && out.guarantees.every(r => r.share_value != null)) out.warnings.push('The guarantees\' shares of the fees at risk add up to ' + fmtPct(shareSum, 0) + ', not 100%.');
  out.fees_at_risk = { fees, at_risk: atRisk, refund: owedKnown ? r2(refund) : null, at_risk_stated: terms.atRisk ? terms.atRisk.stated : null, pepm: terms.pepm ? terms.pepm.stated : null, unsettled: out.guarantees.filter(r => r.verdict === 'cannot check' && r.at_risk).reduce((s, r) => s + r.at_risk, 0) };
  // Dispute deadline
  if (terms.dispute && ctx.receivedOn) { const by = addDays(ctx.receivedOn, terms.dispute.value); out.dispute = { received: ctx.receivedOn, by, days_left: daysBetween(ctx.asOf, by), stated: terms.dispute.stated, quote: terms.dispute.quote, section: terms.dispute.section }; }
  return out;
}

// ---------- the result
function build(ctx, reading, source) {
  const a = apply(ctx, reading), ev = evaluate(ctx, a.terms, a.rejected), T = a.terms;
  const G = ev.guarantees, met = G.filter(g => g.verdict === 'met'), missed = G.filter(g => g.verdict === 'missed'), cant = G.filter(g => g.verdict === 'cannot check');
  // Vendor's figures against the checked ones
  for (const g of G) if (g.vendor) {
    const v = g.vendor; g.vendor_shown = v.stated; g.vendor_says_met = v.says_met;
    g.vendor_differs = g.verdict !== 'cannot check' && (v.says_met !== (g.verdict === 'met') || (g.actual != null && Math.abs(v.value - g.actual) > Math.max(0.005, Math.abs(g.actual) * 0.05)));
    if (g.metric === 'engagement_rate' && g.counts && ev.participants) { const p = ev.participants; g.explain = 'The scorecard counts every enrollment. Under the contract, ' + p.engaged + ' of the ' + p.enrolled + ' enrollments count: ' + p.not_eligible + ' were not on the plan on their enrollment date and ' + p.fewer_sessions + ' did not complete the sessions the definition requires.'; }
  }
  // Questions for the vendor, written by code from the checks, then the reader's own
  const qs = [];
  for (const g of missed) qs.push({ question: (g.vendor && g.vendor.says_met ? 'Your reconciliation reports the ' + g.name.toLowerCase() + ' guarantee as met (' + g.vendor.stated + '). ' : '') + 'On our claims and eligibility data the ' + g.name.toLowerCase() + ' result is ' + g.shown + ' against a target of ' + g.target + (g.section ? ' in Section ' + g.section : '') + '. Please send the member-level calculation behind your figure.', section: g.section, from: 'checks' });
  for (const g of G) if (g.verdict === 'met' && g.vendor_differs) qs.push({ question: 'The ' + g.name.toLowerCase() + ' guarantee is met either way, but your figure (' + g.vendor.stated + ') is not the contract\'s measure (' + g.shown + '). Please report it as the contract defines it.', section: g.section, from: 'checks' });
  for (const i of ev.issues) if (i.type === 'participant not eligible') qs.push({ question: 'Your participation file includes ' + i.count + ' people who were not on our medical plan when they enrolled. Please confirm they were not counted in any guarantee or billed.', from: 'checks' });
  if (ev.fees_at_risk.refund > 0) qs.push({ question: 'Please confirm the refund of ' + fmt$(ev.fees_at_risk.refund) + ' of the fees at risk for the ' + missed.map(g => g.name.toLowerCase()).join(' and ') + ' guarantee' + (missed.length > 1 ? 's' : '') + (T.atRisk && T.atRisk.section ? ' under Section ' + T.atRisk.section : '') + '.', section: T.atRisk ? T.atRisk.section : '', from: 'checks' });
  const questions = qs.concat(T.questions.map(q => Object.assign({ from: 'reader' }, q)));
  // The hook: the guarantee the vendor calls met that the claims say was missed, the savings one first
  const pri = { savings_multiple: 0, surgery_reduction: 1, engagement_rate: 2 };
  const hk = G.filter(g => g.vendor && g.vendor.says_met && g.verdict === 'missed').sort((x, y) => (pri[x.metric] ?? 9) - (pri[y.metric] ?? 9))[0] || G.filter(g => g.vendor_differs).sort((x, y) => (pri[x.metric] ?? 9) - (pri[y.metric] ?? 9))[0] || null;
  const hook = hk ? { id: hk.id, name: hk.name, metric: hk.metric, vendor: short(hk.vendor), checked: hk.shown, target: hk.target, verdict: hk.verdict, quote: hk.quote, section: hk.section, how: hk.how, vendor_quote: hk.vendor.quote } : null;
  const vendorMet = G.filter(g => g.vendor && g.vendor.says_met).length;
  const counts = { guarantees: G.length, checkable: G.length - cant.length, met: met.length, missed: missed.length, cannot: cant.length, vendor_says_met: vendorMet, vendor_figures: G.filter(g => g.vendor).length, rejected: a.rejected.length, issues: ev.issues.length };
  // A renewal brief, written by code from the checked figures
  const F = ev.fees_at_risk, brief = [];
  if (G.length) {
    brief.push((T.measurement ? 'For the measurement period ' + fmtDate(T.measurement.start) + ' to ' + fmtDate(T.measurement.end) + ', ' : '') + 'the vendor met ' + met.length + ' and missed ' + missed.length + ' of the ' + G.length + ' performance guarantees on our own claims and eligibility data' + (cant.length ? '; ' + cant.length + ' cannot be checked from these files' : '') + '.' + (vendorMet ? ' Its reconciliation reports ' + vendorMet + ' of ' + G.length + ' as met.' : ''));
    for (const g of G) brief.push('- ' + g.name + (g.section ? ' (' + g.section + ')' : '') + ': target ' + g.target + ', ' + (g.verdict === 'cannot check' ? 'not checkable from claims' : 'actual ' + g.shown + ', ' + g.verdict) + (g.vendor ? '; vendor reports ' + g.vendor.stated : '') + '.');
    if (F.refund != null && F.at_risk != null) brief.push(F.refund > 0 ? fmt$(F.refund) + ' of the ' + fmt$(F.at_risk) + ' in fees at risk is owed back' + (T.atRisk && T.atRisk.section ? ' under Section ' + T.atRisk.section : '') + '.' : 'No fees at risk are owed back on the checked guarantees.');
    if (ev.dispute) brief.push('A dispute of the reconciliation is due by ' + fmtDate(ev.dispute.by) + (ev.dispute.section ? ' (Section ' + ev.dispute.section + ')' : '') + ', ' + ev.dispute.stated + ' after it arrived on ' + fmtDate(ev.dispute.received) + '.');
  }
  return { source, guarantees: G, terms: termsView(T), population: ev.population, participants: ev.participants, fees_at_risk: F, dispute: ev.dispute || null, issues: ev.issues, info: ev.info || '', warnings: ev.warnings, missing: ev.missing,
    rejected: a.rejected, questions, hook, counts, brief: brief.join('\n'), agent_summary: T.summary, as_of: ctx.asOf, note: '' };
}
function termsView(T) {
  const rows = [];
  const add = (term, stated, quote, section) => rows.push({ term, stated, quote, section: section || '' });
  if (T.baseline) add('Baseline period', fmtDate(T.baseline.start) + ' to ' + fmtDate(T.baseline.end), T.baseline.quote);
  if (T.measurement) add('Measurement period', fmtDate(T.measurement.start) + ' to ' + fmtDate(T.measurement.end), T.measurement.quote);
  if (T.runout) add('Claims runout', T.runout.stated + ' after each period', T.runout.quote);
  if (T.pepm) add('Program fee', T.pepm.stated + ' per employee per month', T.pepm.quote, T.pepm.section);
  if (T.atRisk) add('Fees at risk', T.atRisk.stated + ' of program fees', T.atRisk.quote, T.atRisk.section);
  if (T.dispute) add('Dispute window', T.dispute.stated, T.dispute.quote, T.dispute.section);
  for (const g of T.guarantees) {
    add(g.name + ' target', g.target.stated, g.quote, g.section);
    for (const [k, v] of Object.entries(g.params)) if (v) add(g.name + ': ' + ({ min_sessions: 'sessions', window_days: 'days to complete them', surgery_groups: 'MSK Surgery', trend: 'trend factor', hcc_threshold: 'high-cost claimant threshold' }[k] || k), v.groups ? v.groups.join(', ') : v.stated, v.quote, v.section);
  }
  return rows;
}

// ---------- the pattern reader, used when no model is set and the input is not the sample
function keywordReading(ctx) {
  const C = ctx.contract, out = { guarantees: [], vendor_claims: [] };
  const sentencesOf = t => t.split(/\n/).flatMap(l => l.split(/(?<=[.;])\s+(?=[A-Z("])/)).map(s => s.trim()).filter(Boolean);
  const sents = sentencesOf(C);
  const find = re => sents.find(s => re.test(s));
  const DATE = /([A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})/g;
  out.periods = {};
  for (const [k, re] of [['baseline', /baseline period/i], ['measurement', /measurement period/i]]) { const s = sents.find(x => re.test(x) && (x.match(DATE) || []).length >= 2 && /means|is|shall be/i.test(x)); if (s) { const d = s.match(DATE); out.periods[k] = { start: d[0], end: d[1], quote: s }; } }
  const FIG = '((?:[a-z-]+ )*\\(\\d+(?:\\.\\d+)?%?\\)|\\d+(?:\\.\\d+)?%?)';
  let s, m;
  if ((s = find(/paid within/i)) && (m = s.match(new RegExp('paid within ' + FIG + ' months?', 'i')))) out.runout = { stated: m[1] + ' months', quote: m[0] };
  if ((s = find(/per (eligible )?employee per month|PEPM/i)) && (m = s.match(/\$\d[\d,]*(\.\d+)?/))) out.fees = { pepm: m[0], quote: s };
  if ((s = find(/at risk/i)) && (m = s.match(new RegExp(FIG + ' of the (program |annual )?fees', 'i')))) out.at_risk = { stated: m[1], quote: s };
  if ((s = find(/dispute/i)) && (m = s.match(new RegExp('within ' + FIG + ' days', 'i')))) out.dispute = { stated: m[1] + ' days', quote: m[0] };
  const kinds = [['engagement_rate', /engag/i, 'Engagement'], ['surgery_reduction', /surger/i, 'Surgery reduction'], ['savings_multiple', /savings|return on|roi\b/i, 'Savings'], ['satisfaction', /satisfaction|promoter|nps\b/i, 'Member satisfaction']];
  let n = 0;
  for (const p of ctx.paras) {
    if (!/guarantee/i.test(p.text) || !/at least/i.test(p.text)) continue;
    const k = kinds.find(x => x[1].test(p.text.slice(0, 80))) || kinds.find(x => x[1].test(p.text)); const metric = k ? k[0] : 'other';
    const tm = p.text.match(new RegExp('at least ' + (metric === 'savings_multiple' ? '((?:[a-z-]+ )*\\(\\d+(?:\\.\\d+)?x\\)|\\d+(?:\\.\\d+)?x)' : metric === 'satisfaction' || metric === 'other' ? '(\\d+(?:\\.\\d+)?%?)' : FIG), 'i'));
    if (!tm) continue;
    const sh = p.text.match(new RegExp(FIG + ' of the fees at risk', 'i'));
    const g = { id: 'G' + (++n), name: k ? k[2] : 'Guarantee ' + n, section: p.label, metric, target: tm[1], quote: p.text, at_risk_share: sh ? sh[1] : undefined, params: {} };
    if (metric === 'engagement_rate') { const d = find(/at least .*sessions/i); if (d) { const a = d.match(new RegExp('at least ' + FIG + ' (?:[a-z]+ )?sessions', 'i')), b = d.match(new RegExp('within ' + FIG + ' days', 'i')); if (a) g.params.min_sessions = { stated: a[1], quote: d }; if (b) g.params.window_days = { stated: b[1], quote: d }; } }
    if (metric === 'surgery_reduction') { const d = sents.find(x => /surger/i.test(x) && /\bmeans\b/i.test(x)); if (d) { const list = d.replace(/^.*?\bmeans\b\s*(an?\s+|the\s+)?/i, '').replace(/\.$/, '').split(/,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+/).map(x => x.trim().replace(/^(an?|the)\s+/i, '')).filter(Boolean); const groups = list.filter(x => ctx.groups.some(c => norm(c) === norm(x))); if (groups.length) g.params.surgery_groups = { groups, quote: d }; } }
    if (metric === 'savings_multiple') { const t = p.text.match(new RegExp('trend (?:factor )?of ' + FIG, 'i')); if (t) g.params.trend = { stated: t[1], quote: p.text }; const h = find(/high-cost/i); const hm = h && h.match(/exceeds? (\$[\d,]+)/i); if (hm) g.params.hcc_threshold = { stated: hm[1], quote: h }; }
    out.guarantees.push(g);
  }
  // The scorecard: the first figure on the line that names each guarantee
  for (const g of out.guarantees) {
    const k = kinds.find(x => x[0] === g.metric); if (!k) continue;
    const ss = ctx.sentences.map(x => x.text), li = ss.findIndex(t => k[1].test(t)); if (li < 0) continue;
    const line = ss[li], verdictLine = line + ' ' + (/^(guarantee|target|commitment)s? (was |is )?(not )?met\b/i.test(ss[li + 1] || '') ? ss[li + 1] : '');
    const fm = g.metric === 'savings_multiple' ? line.match(/\d+(\.\d+)?x/i) : g.metric === 'satisfaction' ? line.match(/(?:score of|nps of)\s*(\d+)/i) : line.match(/\d+(\.\d+)?%/);
    if (fm) out.vendor_claims.push({ guarantee: g.id, stated: fm[1] && g.metric === 'satisfaction' ? fm[1] : fm[0], says_met: /\bmet\b/i.test(verdictLine) && !/not met/i.test(verdictLine), quote: line });
  }
  return out;
}

function base(ctx) {
  if (ctx.isSample) { const r = build(ctx, S.READING, 'sample'); r.note = 'No model key is set, so the sample uses its stored reading of the contract. Every term in it is checked against the contract text like an agent\'s reading.'; return r; }
  const r = build(ctx, keywordReading(ctx), 'rules'); r.note = 'No model key is set, so the contract was read with simple patterns. Terms the patterns could not find are listed as missing.'; return r;
}

// ---------- exports to CSV
const cell = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const toCSV = rows => rows.map(r => r.map(cell).join(',')).join('\n') + '\n';
const guaranteesCSV = r => toCSV([['guarantee', 'section', 'target', 'vendor_reports', 'vendor_says_met', 'checked_result', 'verdict', 'share_of_fees_at_risk', 'fees_at_risk_amount', 'how_computed', 'contract_language']].concat(r.guarantees.map(g => [g.name, g.section, g.target, g.vendor ? g.vendor.stated : '', g.vendor ? (g.vendor.says_met ? 'yes' : 'no') : '', g.shown, g.verdict, g.share || '', g.at_risk == null ? '' : g.at_risk.toFixed(2), g.how || (g.need ? 'needs ' + g.need.join('; ') : ''), g.quote])));
const termsCSV = r => toCSV([['term', 'value', 'section', 'contract_language']].concat(r.terms.map(t => [t.term, t.stated, t.section, t.quote])));

module.exports = { prepare, apply, evaluate, build, base, keywordReading, parseStated, parseCSV, isoDate, fmtDate, fmt$, fmtPct, fmtX, norm, guaranteesCSV, termsCSV, METRICS, monthsIn };
