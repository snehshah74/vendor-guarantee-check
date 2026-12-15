'use strict';
// Scripted stand-in for an OpenAI-compatible chat API, for tests. Not a real model.
// It reads the overview, the contract, the scorecard and the data profile, checks a reading that adds a guarantee the
// contract does not have, a surgery no claim carries and a vendor figure its quote does not contain, then submits that
// reading. The server must drop all three and keep the rest.
const S = require('../lib/sample');
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const plan = JSON.parse(JSON.stringify(S.READING));
plan.guarantees.push({ id: 'G5', name: 'Retention', metric: 'other', target: 'ninety percent (90%)', quote: 'Vendor guarantees that ninety percent (90%) of Engaged Participants remain active for twelve months.' });
plan.guarantees[1].params.surgery_groups.groups.push('hip resurfacing');
plan.vendor_claims.push({ guarantee: 'G1', stated: '12.4%', says_met: true, quote: S.READING.vendor_claims[0].quote });
const steps = [[call('a1', 'get_overview', {}), call('a2', 'get_contract', {}), call('a3', 'get_scorecard', {})], [call('a4', 'get_data_profile', {})], [call('a5', 'check_reading', plan)], [call('a6', 'submit_reading', plan)]];
function fetchImpl() {
  return async (url, o) => {
    const m = JSON.parse(o.body), nt = m.messages.filter(x => x.role === 'assistant').length;
    return { ok: true, json: async () => ({ choices: [{ message: { role: 'assistant', content: null, tool_calls: steps[Math.min(nt, steps.length - 1)] } }], usage: { prompt_tokens: 50, completion_tokens: 20 } }) };
  };
}
module.exports = { fetchImpl, plan };
