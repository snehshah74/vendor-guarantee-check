'use strict';
const assert = require('assert'); const D = require('../lib/domain'); const A = require('../lib/agent'); const { handle } = require('../lib/handler'); const { corsHeaders } = require('../lib/cors'); const { resolveLLM, makeClient } = require('../lib/llm'); const F = require('./fake-model'); const S = require('../lib/sample');
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const CTX = D.prepare({ as_of: '2026-12-15' }).ctx;
const fake = script => { let i = 0; return { label: 'fake', start() {}, nudge() {}, addResults() {}, async step() { return { calls: script[Math.min(i++, script.length - 1)], usage: { input: 10, output: 5 } }; } }; };
const call = (name, input) => ({ id: name + Math.random(), name, input });
const env = { GROQ_API_KEY: 'k' }, deps = () => ({ fetchImpl: F.fetchImpl(), sleep: async () => {} });
const files = { contract: S.CONTRACT, scorecard: S.SCORECARD, eligibility: S.ELIGIBILITY, claims: S.CLAIMS, participation: S.PARTICIPATION, received_on: S.RECEIVED_ON };
(async () => {
  await t('tools: overview, numbered contract and scorecard with figures, and the data profile', () => {
    const o = A.runTool('get_overview', {}, CTX); assert.deepEqual([o.eligibility_members, o.claims, o.participation_rows, o.contract_paragraphs, o.reconciliation_received], [3512, 5747, 341, 19, '2026-11-20']);
    const c = A.runTool('get_contract', {}, CTX).paragraphs.find(p => p.section === 'C.4'); assert.deepEqual(c.figures, ['(2.0x)', '(5%)', '(40%)']);
    const s = A.runTool('get_scorecard', {}, CTX); assert.deepEqual(s.sentences[3].figures, ['341', '10.6%']);
    const d = A.runTool('get_data_profile', {}, CTX); assert.ok(d.procedure_groups.find(g => g.group === 'carpal tunnel release')); assert.equal(d.participation_sessions_window_days, 60);
    assert.ok(A.runTool('nope', {}, CTX).error); });
  await t('check_reading returns code-run results, verdicts and rejections', () => { const o = A.runTool('check_reading', F.plan, CTX);
    assert.deepEqual(o.guarantees.map(g => g.verdict), ['met', 'missed', 'missed', 'cannot check']); assert.equal(o.rejected.length, 3); assert.equal(o.refund, 14708.73); assert.equal(o.dispute_by, '2027-02-18'); });
  await t('the agent reads, checks, submits, and the server drops what it invented', async () => {
    const o = await A.runAgent({ ctx: CTX, client: fake([[call('get_overview', {}), call('get_contract', {})], [call('get_data_profile', {})], [call('check_reading', F.plan)], [call('submit_reading', F.plan)]]) });
    assert.equal(o.result.source, 'agent'); assert.deepEqual(o.trace.map(x => x.tool), ['get_overview', 'get_contract', 'get_data_profile', 'check_reading', 'submit_reading']);
    assert.equal(o.result.rejected.length, 3); assert.equal(o.result.counts.guarantees, 4); assert.equal(o.result.hook.checked, '0.68x'); });
  await t('the model cannot change a result: it only supplies quoted terms', async () => {
    const sub = JSON.parse(JSON.stringify(S.READING)); sub.summary = 'Every guarantee was met.';
    const o = await A.runAgent({ ctx: CTX, client: fake([[call('submit_reading', sub)]]) });
    assert.equal(o.result.guarantees.find(g => g.id === 'G3').shown, '0.68x'); assert.equal(o.result.counts.missed, 2); assert.equal(o.result.agent_summary, 'Every guarantee was met.'); });
  await t('a reading with no terms leaves every guarantee unread rather than guessed', async () => {
    const o = await A.runAgent({ ctx: CTX, client: fake([[call('submit_reading', { summary: 'Fine.' })]]) }); assert.equal(o.result.counts.guarantees, 0); assert.equal(o.result.fees_at_risk.refund == null || o.result.fees_at_risk.refund === 0, true); });
  await t('a model that never submits gets the pattern reading, with a note', async () => { const o = await A.runAgent({ ctx: CTX, client: fake([[]]), maxTurns: 3 }); assert.equal(o.result.source, 'rules'); assert.match(o.result.note, /did not finish/); assert.equal(o.result.counts.missed, 2); });
  await t('keys: Groq first, then Gemini, and no key means off', () => { assert.equal(resolveLLM({}).enabled, false); assert.equal(resolveLLM({ GROQ_API_KEY: 'g' }).provider, 'groq'); assert.equal(resolveLLM({ GEMINI_API_KEY: 'x', GROQ_API_KEY: 'g' }).provider, 'groq'); assert.equal(resolveLLM({ GEMINI_API_KEY: 'x' }).provider, 'gemini'); assert.match(resolveLLM({ GROQ_API_KEY: 'g' }).base, /api\.groq\.com\/openai\/v1$/); });
  await t('the Groq client sends tool schemas and fills missing tool call ids', async () => { let sent; const f = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ choices: [{ message: { tool_calls: [{ type: 'function', function: { name: 'get_contract', arguments: '{}' } }] } }], usage: {} }) }; };
    const c = makeClient(resolveLLM({ GROQ_API_KEY: 'x' }), { fetchImpl: f }); c.start('s', A.TOOLS, 'go'); const x = await c.step();
    assert.equal(sent.model, 'openai/gpt-oss-120b'); assert.ok(sent.tools.find(tt => tt.function.name === 'check_reading').function.parameters.properties.guarantees); assert.ok(x.calls[0].id); });
  await t('ping reports the model and code without leaking keys', async () => { const off = await handle({ method: 'GET' }, {}); assert.equal(off.body.enabled, false); const on = await handle({ method: 'GET' }, { GROQ_API_KEY: 'gsk_secret', ACCESS_CODE: 's' }); assert.equal(on.body.needsCode, true); assert.ok(!JSON.stringify(on.body).includes('gsk_secret')); });
  await t('no model key: the sample gets its stored reading, other input gets the pattern reading', async () => {
    const a = await handle({ method: 'POST', body: {} }, {}); assert.equal(a.body.mode, 'sample'); assert.equal(a.body.result.fees_at_risk.refund, 14708.73);
    const b = await handle({ method: 'POST', body: Object.assign({}, files, { contract: S.CONTRACT + '\n\nD.1 Notices. Notices go to the addresses on file.' }) }, {}); assert.equal(b.body.mode, 'rules'); assert.equal(b.body.result.counts.missed, 2); });
  await t('the full request path runs the agent through an OpenAI-compatible API', async () => { const r = await handle({ method: 'POST', body: {}, headers: { 'x-forwarded-for': '1.1.1.1' } }, env, deps());
    assert.equal(r.body.mode, 'agent'); assert.equal(r.body.trace.length, 6); assert.equal(r.body.result.rejected.length, 3); assert.equal(r.body.result.fees_at_risk.refund, 14708.73); });
  await t('bad input gets 400, oversize 413', async () => { assert.equal((await handle({ method: 'POST', body: Object.assign({}, files, { eligibility: 'a,b\n1,2' }) }, env)).status, 400); assert.equal((await handle({ method: 'POST', body: { claims: 'x'.repeat(3100000) } }, env)).status, 413); });
  await t('wrong or missing access code is refused before any model call', async () => { let calls = 0; const e = { GROQ_API_KEY: 'k', ACCESS_CODE: 'sesame' }, f = async () => { calls++; throw new Error('no'); }; assert.equal((await handle({ method: 'POST', body: { code: 'x' } }, e, { fetchImpl: f })).status, 401); assert.equal(calls, 0); });
  await t('per-address limit stops the third run when set to two', async () => { const e = { GROQ_API_KEY: 'k', RUNS_PER_HOUR: '2' }; const s = []; for (let i = 0; i < 3; i++) s.push((await handle({ method: 'POST', body: {}, headers: { 'cf-connecting-ip': '9.9.9.9' } }, e, deps())).status); assert.deepEqual(s, [200, 200, 429]); });
  await t('a model outage falls back and says so', async () => { const f = async () => ({ ok: false, status: 500, text: async () => 'boom', json: async () => ({}), headers: { get: () => null } }); const r = await handle({ method: 'POST', body: {}, headers: { 'x-forwarded-for': '8.8.8.8' } }, env, { fetchImpl: f, sleep: async () => {} }); assert.equal(r.status, 200); assert.equal(r.body.mode, 'sample'); assert.ok(r.body.error); });
  await t('CORS honours ALLOWED_ORIGIN', () => assert.equal(corsHeaders({ ALLOWED_ORIGIN: 'https://me.example' })['access-control-allow-origin'], 'https://me.example'));
  console.log(n + ' agent tests passed');
})().catch(e => { console.error(e); process.exit(1); });
