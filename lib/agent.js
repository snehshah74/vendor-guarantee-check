'use strict';
// The agent reads the contract and the vendor's reconciliation into terms the code can apply: the periods, the
// runout, the fee, the share of fees at risk, the dispute window, and for each performance guarantee its metric,
// target, share of the fees at risk and the definitions it depends on. Every term carries a quote copied from the
// contract (or, for the vendor's figures, the scorecard). Code computes every result from the claims, eligibility and
// participation files. The agent calls check_reading, fixes what was rejected or is missing, then submits. The server
// rebuilds the result from the submission through build(), so a term that is not in the contract word for word, a
// figure that is not inside its quote, or a surgery that no claim carries never reaches a number.
const { makeClient } = require('./llm'); const D = require('./domain');

const FIG = { type: 'object', properties: { stated: { type: 'string', description: 'The figure exactly as written, such as "five percent (5%)", "$75,000" or "four (4)"' }, quote: { type: 'string', description: 'The sentence or clause it is in, copied word for word' } }, required: ['stated', 'quote'] };
const PERIOD = { type: 'object', properties: { start: { type: 'string', description: 'The start date as written, such as "July 1, 2025"' }, end: { type: 'string' }, quote: { type: 'string', description: 'The definition, copied word for word, with both dates in it' } }, required: ['start', 'end', 'quote'] };
const GUAR = { type: 'object', properties: {
  id: { type: 'string', description: 'G1, G2 and so on' }, name: { type: 'string', description: 'A short name, such as Engagement' }, section: { type: 'string', description: 'The section number, such as C.2' },
  metric: { type: 'string', enum: Object.keys(D.METRICS), description: 'engagement_rate: engaged participants as a share of eligible members. surgery_reduction: how much lower the surgery rate is than the baseline rate. savings_multiple: net savings as a multiple of fees. satisfaction: a survey score. other: anything else.' },
  target: { type: 'string', description: 'The target exactly as written in the quote' },
  quote: { type: 'string', description: 'The guarantee sentence, copied word for word, with the target in it' },
  at_risk_share: { type: 'string', description: 'This guarantee\'s share of the fees at risk, exactly as written in its section' },
  params: { type: 'object', description: 'The definitions the metric depends on, each with its own quote: for engagement_rate min_sessions and window_days; for surgery_reduction surgery_groups (groups: the procedures the contract names, spelled as the claims\' procedure groups, and quote); for savings_multiple trend and hcc_threshold.',
    properties: { min_sessions: FIG, window_days: FIG, trend: FIG, hcc_threshold: FIG, surgery_groups: { type: 'object', properties: { groups: { type: 'array', items: { type: 'string' } }, quote: { type: 'string' } } } } } }, required: ['id', 'name', 'metric', 'target', 'quote'] };
const READING = {
  periods: { type: 'object', properties: { baseline: PERIOD, measurement: PERIOD } },
  runout: Object.assign({}, FIG, { description: 'How long after a period claims may be paid and still count, such as "three (3) months"' }),
  fees: { type: 'object', properties: { pepm: { type: 'string', description: 'The fee per employee per month, such as "$6.40"' }, section: { type: 'string' }, quote: { type: 'string' } } },
  at_risk: Object.assign({}, FIG, { description: 'The share of fees placed at risk' }),
  dispute: Object.assign({}, FIG, { description: 'How many days the employer has to dispute the reconciliation' }),
  guarantees: { type: 'array', items: GUAR },
  vendor_claims: { type: 'array', items: { type: 'object', properties: { guarantee: { type: 'string', description: 'The guarantee id' }, stated: { type: 'string', description: 'The vendor\'s figure for it, exactly as the scorecard writes it' }, says_met: { type: 'boolean' }, quote: { type: 'string', description: 'The scorecard sentence, copied word for word' } }, required: ['guarantee', 'stated', 'quote'] } },
};

const TOOLS = [
  { name: 'get_overview', description: 'What was sent: row counts for eligibility, claims and the participation file, the date range of the claims, how many contract paragraphs and scorecard sentences there are, and when the reconciliation was received.', input_schema: { type: 'object', properties: {} } },
  { name: 'get_contract', description: 'The contract, one numbered paragraph each with its section label and the figures in it. Copy quotes from here word for word.', input_schema: { type: 'object', properties: {} } },
  { name: 'get_scorecard', description: 'The vendor\'s reconciliation, one numbered sentence each, with the figures in it.', input_schema: { type: 'object', properties: {} } },
  { name: 'get_data_profile', description: 'What the data files hold: procedure groups in the claims (with counts and paid), diagnosis categories, relationship values in eligibility, and the participation file\'s columns and sessions window.', input_schema: { type: 'object', properties: {} } },
  { name: 'check_reading', description: 'Applies your reading to the data. Returns each guarantee\'s result computed from the claims, the verdict, what each one still needs, what was rejected and why, the fees at risk and the refund.', input_schema: { type: 'object', properties: READING } },
  { name: 'submit_reading', description: 'Submit once, at the end. Same fields as check_reading plus "questions" for the vendor and a one-sentence "summary".', input_schema: { type: 'object', properties: Object.assign({}, READING, {
    questions: { type: 'array', items: { type: 'object', properties: { question: { type: 'string' }, section: { type: 'string' } }, required: ['question'] } },
    summary: { type: 'string', description: 'One plain sentence for the benefits lead, using only results check_reading returned' } }) } },
];

const SYSTEM = `You help an employer's benefits team check a vendor's performance guarantees before renewal. They sent the vendor contract, the vendor's annual reconciliation (its scorecard), and their own eligibility, claims and the vendor's participation file. Code computes every result from the data. Vendors often report guarantees from their own estimates; the contract usually says how each one must be measured.

Your job is to read the contract and the scorecard into terms:
- periods (baseline and measurement), the claims runout, the fee per employee per month, the share of fees at risk and the dispute window.
- guarantees: one per performance guarantee, with its metric, target, share of the fees at risk, and the definitions it depends on (params).
- vendor_claims: the vendor's figure for each guarantee from the scorecard, and whether the scorecard says it was met.
- questions: what the benefits team should ask the vendor, such as a scorecard method the contract does not allow, in one plain sentence each with its section.
- summary: one sentence.

Rules:
- Every term needs a quote copied word for word from the contract (vendor figures from the scorecard), and the figure must be written inside that quote. Copy figures exactly as written.
- For MSK Surgery, list the procedures the contract names, spelled as get_data_profile spells the claims' procedure groups. Do not add procedures the contract does not name.
- Never compute a result yourself; code does every number.
- Call check_reading before you submit, fix what it rejected, and add what it says a guarantee still needs. Finish by calling submit_reading once.
- Plain language, no exclamation marks.`;

function runTool(name, input, ctx) {
  input = input || {};
  if (name === 'get_overview') { const ds = ctx.claims.map(c => c.date).sort();
    return { eligibility_members: ctx.members.size, claims: ctx.claims.length, claims_from: ds[0] || null, claims_to: ds[ds.length - 1] || null, participation_rows: ctx.participants.length, contract_paragraphs: ctx.paras.length, scorecard_sentences: ctx.sentences.length, reconciliation_received: ctx.receivedOn || 'not given' }; }
  if (name === 'get_contract') return { paragraphs: ctx.paras.map(p => ({ n: p.n, section: p.label, text: p.text, figures: (p.text.match(/\$[\d,]+(\.\d+)?|\(\d+(\.\d+)?[%x]?\)|\b\d+(\.\d+)?%|\b\d+(\.\d+)?x\b/g) || []) })) };
  if (name === 'get_scorecard') return { sentences: ctx.sentences.map(s => ({ n: s.n, text: s.text, figures: (s.text.match(/\$[\d,.]+[KM]?|\b\d+(\.\d+)?[%x]|\b\d+\b/g) || []) })) };
  if (name === 'get_data_profile') {
    const g = new Map(), dx = new Map(), rel = new Map();
    ctx.claims.forEach(c => { const x = g.get(c.group) || { claims: 0, paid: 0 }; x.claims++; x.paid += c.amount; g.set(c.group, x); dx.set(c.dx, (dx.get(c.dx) || 0) + 1); });
    ctx.members.forEach(m => rel.set(m.rel || '(blank)', (rel.get(m.rel || '(blank)') || 0) + 1));
    return { procedure_groups: [...g].map(([k, v]) => ({ group: k || '(blank)', claims: v.claims, paid: Math.round(v.paid) })), diagnosis_categories: Object.fromEntries(dx), relationships: Object.fromEntries(rel), participation_sessions_window_days: ctx.sessionsWindow, participation_has_sessions: ctx.hasSessions };
  }
  if (name === 'check_reading') {
    const r = D.build(ctx, input, 'check');
    return { guarantees: r.guarantees.map(g => ({ id: g.id, name: g.name, target: g.target, result: g.shown, verdict: g.verdict, how: g.how, still_needs: g.need || [], vendor: g.vendor ? g.vendor.stated : null })), rejected: r.rejected, missing: r.missing, fees: r.fees_at_risk.fees, fees_at_risk: r.fees_at_risk.at_risk, refund: r.fees_at_risk.refund, dispute_by: r.dispute ? r.dispute.by : null, warnings: r.warnings };
  }
  return { error: 'Unknown tool.' };
}
const describe = (n, i, o) => o && o.error ? n + ': ' + o.error
  : n === 'get_overview' ? 'Read the overview: ' + o.eligibility_members.toLocaleString('en-US') + ' members, ' + o.claims.toLocaleString('en-US') + ' claims, ' + o.participation_rows + ' participation rows'
  : n === 'get_contract' ? 'Read the contract: ' + o.paragraphs.length + ' paragraphs'
  : n === 'get_scorecard' ? 'Read the vendor\'s reconciliation: ' + o.sentences.length + ' sentences'
  : n === 'get_data_profile' ? 'Read the data profile: ' + o.procedure_groups.length + ' procedure groups'
  : n === 'check_reading' ? 'Checked a reading: ' + o.guarantees.length + ' guarantees, ' + o.guarantees.filter(g => g.verdict === 'missed').length + ' missed, ' + o.guarantees.filter(g => g.verdict === 'cannot check').length + ' not checkable, ' + o.rejected.length + ' terms rejected' : n;

async function runAgent(o) {
  const ctx = o.ctx, client = o.client || makeClient(o.llm, { fetchImpl: o.fetchImpl, sleep: o.sleep }), maxTurns = o.maxTurns || 12;
  client.start(SYSTEM, TOOLS, 'Contract: ' + ctx.paras.length + ' paragraphs. Scorecard: ' + ctx.sentences.length + ' sentences. Data: ' + ctx.members.size + ' members, ' + ctx.claims.length + ' claims, ' + ctx.participants.length + ' participation rows.\n\nRead the contract, the scorecard and the data profile, check your reading, then submit it.');
  const trace = [], usage = { input: 0, output: 0 }; let sub = null;
  for (let t = 0; t < maxTurns && !sub; t++) {
    if (t === maxTurns - 2) client.nudge('You are almost out of turns. Call submit_reading now with your best reading.');
    const x = await client.step(); usage.input += x.usage.input; usage.output += x.usage.output;
    if (!x.calls.length) { client.nudge('Call a tool. When you are done, call submit_reading.'); continue; }
    const results = [];
    for (const c of x.calls) {
      if (c.name === 'submit_reading') { sub = c.input || {}; trace.push({ tool: 'submit_reading', note: 'Reading submitted' }); results.push({ id: c.id, content: 'Received.' }); continue; }
      const out = runTool(c.name, c.input || {}, ctx); trace.push({ tool: c.name, note: describe(c.name, c.input || {}, out) }); results.push({ id: c.id, content: JSON.stringify(out).slice(0, 14000) });
    }
    client.addResults(results);
  }
  if (!sub) { const b = D.build(ctx, D.keywordReading(ctx), 'rules'); b.note = 'The agent did not finish, so the contract was read with simple patterns instead.'; return { result: b, trace, usage }; }
  return { result: D.build(ctx, sub, 'agent'), trace, usage, model: client.label };
}

module.exports = { TOOLS, SYSTEM, runTool, runAgent };
