'use strict';
// Domain checks: every number on the sample is computed by code from the made-up files and pinned here.
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const D = require('../lib/domain'); const S = require('../lib/sample');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok  ' + name); };
const CTX = D.prepare({ as_of: '2026-12-15' }).ctx, R = D.base(CTX), G = id => R.guarantees.find(g => g.id === id);

t('the sample uses its stored reading and every term in it is backed by the contract', () => {
  assert.equal(R.source, 'sample'); assert.deepEqual(R.rejected, []); assert.equal(R.terms.length, 15);
  for (const x of R.terms) assert.ok(S.CONTRACT.replace(/\s+/g, ' ').includes(x.quote.replace(/\s+/g, ' ')) || S.SCORECARD.replace(/\s+/g, ' ').includes(x.quote.replace(/\s+/g, ' ')), x.term); });
t('fees and population come from eligibility: employee months times the PEPM', () => {
  assert.deepEqual([R.population.employee_months, R.population.avg_eligible, R.population.period_months], [16416, 3212.83, 12]);
  assert.deepEqual([R.fees_at_risk.fees, R.fees_at_risk.at_risk, R.fees_at_risk.refund, R.fees_at_risk.unsettled], [105062.4, 21012.48, 14708.73, 2101.25]); });
t('engagement counts only eligible participants who met the session definition', () => {
  assert.deepEqual(R.participants, { enrolled: 341, not_eligible: 22, fewer_sessions: 134, engaged: 185 });
  assert.equal(G('G1').verdict, 'met'); assert.equal(G('G1').shown, '5.8%'); assert.equal(G('G1').vendor.stated, '10.6%'); assert.ok(G('G1').vendor_differs); });
t('surgery reduction uses the contract\'s surgery list, per 1,000 members, after enrollment only', () => {
  const g = G('G2'); assert.equal(g.verdict, 'missed'); assert.equal(g.shown, '17.5%');
  assert.deepEqual([g.counts.surgeries_after, g.counts.surgeries_before, g.counts.base_surgeries, g.counts.base_members, g.counts.rate_after, g.counts.rate_base], [14, 2, 41, 447, 75.68, 91.72]); assert.equal(g.at_risk, 6303.74); });
t('savings use trended baseline PMPM, months after the first full month, high-cost claimants excluded', () => {
  const g = G('G3'); assert.equal(g.verdict, 'missed'); assert.equal(g.shown, '0.68x');
  assert.deepEqual([g.counts.base_pmpm, g.counts.base_trended, g.counts.meas_pmpm, g.counts.participant_months, g.counts.savings, g.counts.high_cost], [348.57, 366, 304.54, 1164, 71540.68, 2]); assert.equal(g.at_risk, 8404.99); });
t('a survey guarantee cannot be checked from claims and its share stays unsettled', () => { const g = G('G4'); assert.equal(g.verdict, 'cannot check'); assert.equal(g.at_risk, 2101.25); });
t('the hook: the vendor reports 3.4x savings and calls it met; the claims show 0.68x against 2.0x', () => {
  assert.deepEqual([R.hook.name, R.hook.vendor, R.hook.checked, R.hook.target, R.hook.verdict, R.hook.section], ['Savings', '3.4x', '0.68x', '2.0x', 'missed', 'C.4']);
  assert.deepEqual(R.counts, { guarantees: 4, checkable: 3, met: 1, missed: 2, cannot: 1, vendor_says_met: 4, vendor_figures: 4, rejected: 0, issues: 4 }); });
t('data issues: claims paid after the runout, IDs not on eligibility, participants not on the plan', () => {
  assert.deepEqual(R.issues.map(i => [i.type, i.count]), [['paid after the runout', 5], ['paid after the runout', 3], ['not on eligibility', 5], ['participant not eligible', 22]]); });
t('the dispute deadline counts ninety days from the date the reconciliation arrived', () => { assert.deepEqual([R.dispute.received, R.dispute.by, R.dispute.days_left], ['2026-11-20', '2027-02-18', 65]); });
t('questions and the renewal brief are written by code from the checked figures', () => {
  assert.equal(R.questions.length, 7); assert.match(R.questions[0].question, /reports the surgery reduction guarantee as met \(42%\)/);
  assert.match(R.brief, /\$14,709 of the \$21,012 in fees at risk is owed back/); assert.match(R.brief, /February 18, 2027/); });
t('the pattern reader reaches the same verdicts without a model', () => {
  const k = D.build(CTX, D.keywordReading(CTX), 'rules'); assert.deepEqual(k.guarantees.map(g => g.verdict), ['met', 'missed', 'missed', 'cannot check']);
  assert.equal(k.counts.vendor_says_met, 4); assert.equal(k.hook.name, 'Savings'); assert.equal(k.fees_at_risk.refund, 14708.73); });
t('invented terms are rejected: a quote not in the contract, a figure not in its quote, a surgery no claim carries', () => {
  const p = require('./fake-model').plan, r = D.build(CTX, p, 'agent');
  assert.deepEqual(r.rejected.map(x => x.why), ['no claims carry that procedure group', 'its quote is not in the contract word for word', 'the figure is not written in its quote']);
  assert.equal(r.guarantees.length, 4); assert.equal(r.guarantees.find(g => g.id === 'G1').vendor.stated, '10.6%'); assert.equal(r.fees_at_risk.refund, 14708.73); });
t('a surgery the contract does not name is rejected even when claims carry it', () => {
  const p = JSON.parse(JSON.stringify(S.READING)); p.guarantees[1].params.surgery_groups.groups.push('carpal tunnel release');
  const r = D.build(CTX, p, 'agent'); assert.equal(r.rejected.length, 1); assert.match(r.rejected[0].what, /carpal tunnel release/); });
t('a changed target figure is rejected, not used', () => {
  const p = JSON.parse(JSON.stringify(S.READING)); p.guarantees[2].target = 'one time (1.0x)';
  const r = D.build(CTX, p, 'agent'); assert.ok(r.rejected.length >= 1); assert.notEqual(r.guarantees.find(g => g.id === 'G3') && r.guarantees.find(g => g.id === 'G3').verdict, 'met'); });
t('parseStated reads words, parentheses and units', () => {
  assert.deepEqual(D.parseStated('two times (2.0x)'), { value: 2, unit: 'x' }); assert.deepEqual(D.parseStated('$75,000'), { value: 75000, unit: '$' });
  assert.deepEqual(D.parseStated('ninety (90) days'), { value: 90, unit: 'days' }); assert.deepEqual(D.parseStated('three (3) months'), { value: 3, unit: 'months' }); assert.deepEqual(D.parseStated('a 3.4x return'), { value: 3.4, unit: 'x' }); });
t('bad input gets a plain error', () => { assert.match(D.prepare({ contract: S.CONTRACT, scorecard: '', eligibility: 'a,b\n1,2', claims: '', participation: '' }).error, /member_id and coverage_start/); });
t('CSV exports carry every guarantee and term', () => { assert.equal(D.guaranteesCSV(R).trim().split('\n').length, 5); assert.ok(D.termsCSV(R).trim().split('\n').length >= 16); });
t('the demo files are the sample, so uploading them gives the same result', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', 'demo', f), 'utf8');
  assert.equal(rd('contract.txt'), S.CONTRACT + '\n'); assert.equal(rd('vendor-reconciliation.txt'), S.SCORECARD + '\n'); assert.equal(rd('eligibility.csv'), S.ELIGIBILITY); assert.equal(rd('claims.csv'), S.CLAIMS); assert.equal(rd('participation.csv'), S.PARTICIPATION);
  const up = D.prepare({ contract: rd('contract.txt'), scorecard: rd('vendor-reconciliation.txt'), eligibility: rd('eligibility.csv'), claims: rd('claims.csv'), participation: rd('participation.csv'), received_on: S.RECEIVED_ON, as_of: '2026-12-15' });
  const r = D.base(up.ctx); assert.equal(r.fees_at_risk.refund, 14708.73); assert.equal(r.hook.checked, '0.68x'); });
t('the page bundle has the domain code and no keys', () => { const h = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8'); assert.ok(h.includes('keywordReading')); assert.ok(!/gsk_|GROQ_API_KEY/.test(h)); });
console.log(n + ' domain tests passed');
