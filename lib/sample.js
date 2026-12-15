'use strict';
// The made-up demo. Harbor Lane Foods (an invented employer) pays Tallgrass Motion (an invented virtual MSK program)
// $6.40 per employee per month, with four performance guarantees and 20% of fees at risk. Five inputs, as a benefits
// team would have them when the vendor's annual reconciliation arrives:
//   CONTRACT      the fees and performance guarantee exhibits of the services agreement
//   SCORECARD     the vendor's annual reconciliation: every guarantee "met", a 3.4x return
//   ELIGIBILITY   medical plan eligibility, one row per member per coverage span
//   CLAIMS        medical claims for the baseline and measurement years, as the TPA exports them
//   PARTICIPATION the vendor's member file: enrollment date and sessions in the first 60 days
// Everything is generated from a fixed seed, so the files and the numbers never change. All names are invented.

const RECEIVED_ON = '2026-11-20';

function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const R = rng(20261215);
const int = (a, b) => a + Math.floor(R() * (b - a + 1));
const pad = n => String(n).padStart(2, '0');
const mi = s => +s.slice(0, 4) * 12 + (+s.slice(5, 7) - 1);                    // month index of an ISO date
const mstart = i => Math.floor(i / 12) + '-' + pad(i % 12 + 1) + '-01';
const mend = i => { const d = new Date(Date.UTC(Math.floor(i / 12), i % 12 + 1, 0)); return d.toISOString().slice(0, 10); };
const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dayBetween = (a, b) => addDays(a, int(0, Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5))));
const BASE = ['2024-07-01', '2025-06-30'], MEAS = ['2025-07-01', '2026-06-30'];

// ---------- eligibility
const members = [], ELIG = [['member_id', 'employee_id', 'relationship', 'coverage_start', 'coverage_end']];
let mid = 10001;
for (let e = 1; e <= 1500; e++) {
  const eid = 'E' + (20000 + e); let s = mi(BASE[0]), end = null;
  if (R() < 0.11) s += int(1, 21);
  if (R() < 0.11) { const t = int(Math.max(s + 2, mi(BASE[0]) + 2), mi('2026-05-01')); end = t; }
  const fam = [['EE', true]]; if (R() < 0.45) fam.push(['SP', true]); const kids = R() < 0.5 ? 0 : R() < 0.4 ? 1 : R() < 0.67 ? 2 : 3; for (let k = 0; k < kids; k++) fam.push(['CH', false]);
  for (const [rel, adult] of fam) {
    const m = { id: 'M' + mid++, eid, rel, adult, s: mstart(s), e: end == null ? null : mend(end) };
    members.push(m); ELIG.push([m.id, eid, rel, m.s, m.e || '']);
  }
}
const covered = (m, d) => m.s <= d && (!m.e || m.e >= d);
const spanIn = (m, a, b) => { const s = m.s > a ? m.s : a, e = m.e && m.e < b ? m.e : b; return s <= e ? [s, e] : null; };

// ---------- claims
const PROC = { 'office visit': [145, 260], 'physical therapy visit': [95, 160], 'chiropractic visit': [60, 95], 'MRI': [900, 1600], 'injection': [450, 900],
  'spinal fusion': [54000, 66000], 'knee replacement': [33000, 41000], 'hip replacement': [36000, 44000], 'knee arthroscopy': [9500, 13500], 'shoulder repair': [15500, 21000],
  'carpal tunnel release': [3600, 4800], 'inpatient complication': [18000, 26000], 'lab': [40, 180], 'emergency visit': [900, 2400] };
const SURG = ['spinal fusion', 'knee replacement', 'hip replacement', 'knee arthroscopy', 'shoulder repair'], SW = [0.18, 0.2, 0.14, 0.3, 0.18];
const surgType = () => { let r = R(), i = 0; while (i < SW.length - 1 && r > SW[i]) r -= SW[i++]; return SURG[i]; };
const claims = [];
const amt = g => { const [a, b] = PROC[g]; return Math.round((a + R() * (b - a)) * 100) / 100; };
function claim(m, date, g, dx, late) { const paid = addDays(date, late ? int(150, 230) : int(12, 70)); claims.push({ m: m.id, date, paid, dx: dx || 'Musculoskeletal', g, amt: amt(g) }); }
// Ordinary MSK care in a window: visits, therapy, sometimes imaging, an injection or a chiropractor.
function care(m, a, b, scale) {
  if (b < a) return; scale *= Math.min(1, (Date.parse(b) - Date.parse(a) + 864e5) / (365 * 864e5));
  const n = (k) => Math.max(0, Math.round(k * scale + (R() - 0.5)));
  for (let i = n(int(1, 3)); i > 0; i--) claim(m, dayBetween(a, b), 'office visit');
  for (let i = n(int(0, 9)); i > 0; i--) claim(m, dayBetween(a, b), 'physical therapy visit');
  if (R() < 0.3 * scale) claim(m, dayBetween(a, b), 'MRI');
  if (R() < 0.16 * scale) claim(m, dayBetween(a, b), 'injection');
  if (R() < 0.1 * scale) for (let i = int(2, 6); i > 0; i--) claim(m, dayBetween(a, b), 'chiropractic visit');
}
const adults = members.filter(m => m.adult);
// Baseline year: about one adult in five and one child in 25 has MSK care. 40 surgeries among them.
const baseMSK = [];
for (const m of members) { const w = spanIn(m, BASE[0], BASE[1]); if (!w) continue; if (R() < (m.adult ? 0.21 : 0.04)) { baseMSK.push(m); care(m, w[0], w[1], 1); } }
const baseSurg = [];
for (let i = 0, done = new Set(); i < 40;) { const m = baseMSK[int(0, baseMSK.length - 1)]; if (!m.adult || done.has(m.id)) continue; done.add(m.id); baseSurg.push(m); const w = spanIn(m, BASE[0], BASE[1]); claim(m, dayBetween(w[0], w[1]), surgType()); i++; }
// A few baseline claims paid long after the period, and some non-MSK claims, as a real export would have.
for (let i = 0; i < 9; i++) { const m = baseMSK[int(0, baseMSK.length - 1)], w = spanIn(m, BASE[0], BASE[1]); claim(m, dayBetween(w[0], w[1]), i < 3 ? 'MRI' : 'physical therapy visit', null, true); }
for (let i = 0; i < 220; i++) { const m = members[int(0, members.length - 1)], w = spanIn(m, BASE[0], MEAS[1]); if (!w) continue; claim(m, dayBetween(w[0], w[1]), ['office visit', 'lab', 'emergency visit'][int(0, 2)], 'Other'); }
// Carpal tunnel release is MSK but not one of the contract's MSK Surgeries.
for (let i = 0; i < 6; i++) { const m = baseMSK[int(0, baseMSK.length - 1)], w = spanIn(m, BASE[0], MEAS[1]); claim(m, dayBetween(w[0], w[1]), 'carpal tunnel release'); }

// ---------- the vendor's participation file
const PART = [['member_id', 'enrolled_on', 'sessions_first_60_days', 'last_activity']];
const part = [], chosen = new Set();
const enrollDate = () => { const k = Math.min(11, Math.floor(Math.pow(R(), 1.4) * 12)); return addDays(mstart(mi(MEAS[0]) + k), int(0, 27)); };
while (part.length < 319) {
  // People who had surgery in the baseline year often enroll for rehab afterwards.
  const fromBase = R() < 0.6, pool = fromBase ? (R() < 0.3 ? baseSurg : baseMSK.filter(m => m.adult)) : adults, m = pool[int(0, pool.length - 1)];
  if (chosen.has(m.id)) continue; const d = enrollDate(); if (!covered(m, d)) continue;
  chosen.add(m.id); const engaged = R() < 0.62; part.push({ m, d, engaged, sessions: engaged ? int(4, 26) : int(0, 3) });
}
// Rows the vendor counts that the contract does not: members whose coverage ended before they enrolled, and IDs not on the plan.
const termed = adults.filter(m => m.e && m.e >= MEAS[0] && m.e < '2026-05-01' && !chosen.has(m.id));
for (let i = 0; i < 12; i++) { const m = termed[i * 3 % termed.length]; chosen.add(m.id); part.push({ m, d: addDays(m.e, int(10, 40)), engaged: false, sessions: int(1, 14), ghost: true }); }
for (let i = 0; i < 10; i++) part.push({ m: { id: 'M' + (19100 + i * 7) }, d: enrollDate(), engaged: false, sessions: int(2, 12), ghost: true });
// Engaged participants' care after enrollment: about two thirds of their usual claims. Fourteen MSK surgeries after enrollment,
// two more before it (which do not count), and two high-cost claimants the savings measure leaves out.
const eng = part.filter(p => p.engaged), measEnd = MEAS[1];
for (const p of part) {
  if (p.ghost) continue; const m = p.m, w = spanIn(m, MEAS[0], measEnd); if (!w) continue;
  const prior = baseMSK.includes(m); if (!prior && R() > 0.4) continue;
  if (w[0] < p.d) care(m, w[0], addDays(p.d, -1), prior ? 1 : 0.6);
  care(m, p.d, w[1], (p.engaged ? 0.78 : 1) * (prior ? 1 : 0.6));
}
const surgeryAfter = eng.filter(p => p.d < '2026-04-01').slice(0, 40);
for (let i = 0; i < 13; i++) { const p = surgeryAfter[i * 3 + 1]; claim(p.m, dayBetween(addDays(p.d, 20), spanIn(p.m, MEAS[0], measEnd)[1]), i % 3 ? (i % 2 ? 'knee arthroscopy' : 'shoulder repair') : surgType()); }
for (let i = 0; i < 2; i++) { const p = eng.filter(x => x.d > '2025-10-15')[i * 5]; claim(p.m, dayBetween(MEAS[0], addDays(p.d, -3)), 'knee arthroscopy'); }
{ const p = eng.filter(x => baseMSK.includes(x.m))[3], w = spanIn(p.m, BASE[0], BASE[1]); const d = dayBetween(w[0], w[1]); claim(p.m, d, 'spinal fusion'); claim(p.m, addDays(d, 9), 'inpatient complication'); claim(p.m, addDays(d, 30), 'inpatient complication'); }
{ const p = surgeryAfter[2]; const d = addDays(p.d, 45); claim(p.m, d, 'spinal fusion'); claim(p.m, addDays(d, 6), 'inpatient complication'); claim(p.m, addDays(d, 21), 'inpatient complication'); }
// Some measurement-year claims arrive after the three-month runout.
for (let i = 0; i < 14; i++) { const p = eng[i * 9 % eng.length], w = spanIn(p.m, MEAS[0], measEnd); if (w && p.d < w[1]) claim(p.m, dayBetween(p.d, w[1]), i < 4 ? 'MRI' : 'physical therapy visit', null, true); }
// Claims for people who are not on the eligibility file.
for (let i = 0; i < 5; i++) claims.push({ m: 'M' + (19500 + i * 3), date: dayBetween(MEAS[0], measEnd), paid: '2026-07-15', dx: 'Musculoskeletal', g: 'physical therapy visit', amt: 120 + i * 7 });
// Ordinary MSK care for the rest of the plan in the measurement year (it does not enter any guarantee).
for (const m of baseMSK) { if (chosen.has(m.id)) continue; const w = spanIn(m, MEAS[0], measEnd); if (w && R() < 0.55) care(m, w[0], w[1], 0.9); }

claims.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.m < b.m ? -1 : a.m > b.m ? 1 : 0);
const CLAIMS_ROWS = [['claim_id', 'member_id', 'service_date', 'paid_date', 'dx_category', 'procedure_group', 'paid_amount']].concat(claims.map((c, i) => ['C' + (700001 + i), c.m, c.date, c.paid, c.dx, c.g, c.amt.toFixed(2)]));
part.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.m.id < b.m.id ? -1 : 1);
for (const p of part) PART.push([p.m.id, p.d, p.sessions, addDays(p.d, p.sessions ? int(p.sessions * 2, p.sessions * 6) : int(0, 3))]);
const csv = rows => rows.map(r => r.join(',')).join('\n') + '\n';

// ---------- what the vendor reports
// The vendor counts every enrollment row and values surgeries participants say they avoided. Fees come from the plan's eligibility.
let eeMonths = 0; for (const m of members) { if (m.rel !== 'EE') continue; const w = spanIn(m, MEAS[0], MEAS[1]); if (w) eeMonths += mi(w[1]) - mi(w[0]) + (w[0].slice(8) === '01' ? 1 : 0); }
let memMonths = 0; for (const m of members) { const w = spanIn(m, MEAS[0], MEAS[1]); if (w) memMonths += mi(w[1]) - mi(w[0]) + (w[0].slice(8) === '01' ? 1 : 0); }
const FEES = Math.round(eeMonths * 6.40 * 100) / 100, fmt$ = v => '$' + Math.round(v).toLocaleString('en-US');
const enrolledPct = (part.length / (memMonths / 12) * 100).toFixed(1);

const CONTRACT = `SERVICES AGREEMENT: EXHIBITS B AND C (EXCERPT)
Between Harbor Lane Foods, Inc. ("Employer") and Tallgrass Motion, Inc. ("Vendor"). Effective July 1, 2025.

EXHIBIT B. FEES

B.1 Program Fees. Employer shall pay Vendor $6.40 per Eligible Employee per month (PEPM), billed monthly on the eligibility file in effect on the first day of each month.

B.2 No Other Fees. Vendor shall not bill Employer or members for enrollment, devices, coaching sessions or reporting.

EXHIBIT C. PERFORMANCE GUARANTEES

C.1 Definitions.
(a) "Eligible Member" means an employee, spouse or dependent enrolled in Employer's medical plan on the first day of a month. "Eligible Employee" means an Eligible Member who is the employee.
(b) "Baseline Period" means July 1, 2024 through June 30, 2025. "Measurement Period" means July 1, 2025 through June 30, 2026.
(c) "MSK Claims" means medical claims with a primary diagnosis in the musculoskeletal category, incurred during a period and paid within three (3) months after the end of that period.
(d) "Engaged Participant" means an Eligible Member who enrolls in the Program during the Measurement Period and completes at least four (4) exercise sessions within sixty (60) days of enrollment.
(e) "MSK Surgery" means a spinal fusion, knee replacement, hip replacement, knee arthroscopy or shoulder repair.
(f) "High-Cost Claimant" means a member whose MSK Claims exceed $75,000 in either the Baseline Period or the Measurement Period. High-Cost Claimants are excluded from the measurement in Section C.4.

C.2 Engagement Guarantee. Vendor guarantees that the number of Engaged Participants will equal at least five percent (5%) of the average number of Eligible Members during the Measurement Period. Twenty percent (20%) of the Fees at Risk apply to this guarantee.

C.3 Surgery Reduction Guarantee. Vendor guarantees that the rate of MSK Surgery per 1,000 Engaged Participants, counting surgeries on or after each participant's enrollment date during the Measurement Period, will be at least twenty-five percent (25%) lower than the rate of MSK Surgery per 1,000 members with an MSK Claim in the Baseline Period. Thirty percent (30%) of the Fees at Risk apply to this guarantee.

C.4 Savings Guarantee. Vendor guarantees Net Savings of at least two times (2.0x) the Program Fees paid for the Measurement Period. Net Savings means the Engaged Participants' MSK Claims per member per month in the Baseline Period, increased by a trend factor of five percent (5%), minus their MSK Claims per member per month in the Measurement Period beginning with the first full calendar month after enrollment, multiplied by those participant months. Forty percent (40%) of the Fees at Risk apply to this guarantee.

C.5 Member Satisfaction Guarantee. Vendor guarantees a Net Promoter Score of at least 50 among Engaged Participants, measured by Vendor's survey with at least 100 responses. Ten percent (10%) of the Fees at Risk apply to this guarantee.

C.6 Fees at Risk. Vendor places twenty percent (20%) of the Program Fees paid for the Measurement Period at risk. For each guarantee not met, Vendor shall refund the share of the Fees at Risk stated for that guarantee within sixty (60) days after the Annual Reconciliation.

C.7 Reconciliation. Vendor shall deliver an Annual Reconciliation within one hundred twenty (120) days after the end of the claims runout. All measurements shall use Employer's claims and eligibility data, not member self-reported outcomes. Employer may dispute the Annual Reconciliation by written notice within ninety (90) days after receiving it.`;

const SCORECARD = `Tallgrass Motion: Annual Reconciliation for Harbor Lane Foods
Measurement Period July 1, 2025 to June 30, 2026. Delivered November 20, 2026.

Engagement: ${part.length} members enrolled, ${enrolledPct}% of eligible members. Guarantee met.
Surgery reduction: participants avoided 31 surgeries, a 42% reduction in the surgery rate. Guarantee met.
Savings: ${fmt$(FEES * 3.4)} in avoided MSK costs, a 3.4x return on program fees of ${fmt$(FEES)}. Guarantee met.
Member satisfaction: Net Promoter Score of 71. Guarantee met.

Avoided surgeries are counted from what participants reported at program exit and valued at the national average cost of each procedure. All four performance guarantees were met, and no fees at risk are owed.`;

// The stored reading of the sample contract and scorecard, used when no model key is set. Every figure and quote in it
// is checked against the text the same way an agent's reading is.
const q = s => s;
const READING = {
  periods: {
    baseline: { start: 'July 1, 2024', end: 'June 30, 2025', quote: q('"Baseline Period" means July 1, 2024 through June 30, 2025.') },
    measurement: { start: 'July 1, 2025', end: 'June 30, 2026', quote: q('"Measurement Period" means July 1, 2025 through June 30, 2026.') },
  },
  runout: { stated: 'three (3) months', quote: 'paid within three (3) months after the end of that period' },
  fees: { pepm: '$6.40', section: 'B.1', quote: 'Employer shall pay Vendor $6.40 per Eligible Employee per month (PEPM)' },
  at_risk: { stated: 'twenty percent (20%)', section: 'C.6', quote: 'Vendor places twenty percent (20%) of the Program Fees paid for the Measurement Period at risk.' },
  dispute: { stated: 'ninety (90) days', section: 'C.7', quote: 'Employer may dispute the Annual Reconciliation by written notice within ninety (90) days after receiving it.' },
  guarantees: [
    { id: 'G1', name: 'Engagement', section: 'C.2', metric: 'engagement_rate', target: 'five percent (5%)', at_risk_share: 'Twenty percent (20%)',
      quote: 'Vendor guarantees that the number of Engaged Participants will equal at least five percent (5%) of the average number of Eligible Members during the Measurement Period. Twenty percent (20%) of the Fees at Risk apply to this guarantee.',
      params: { min_sessions: { stated: 'four (4)', quote: 'completes at least four (4) exercise sessions within sixty (60) days of enrollment' }, window_days: { stated: 'sixty (60)', quote: 'completes at least four (4) exercise sessions within sixty (60) days of enrollment' } } },
    { id: 'G2', name: 'Surgery reduction', section: 'C.3', metric: 'surgery_reduction', target: 'twenty-five percent (25%)', at_risk_share: 'Thirty percent (30%)',
      quote: 'will be at least twenty-five percent (25%) lower than the rate of MSK Surgery per 1,000 members with an MSK Claim in the Baseline Period. Thirty percent (30%) of the Fees at Risk apply to this guarantee.',
      params: { surgery_groups: { groups: ['spinal fusion', 'knee replacement', 'hip replacement', 'knee arthroscopy', 'shoulder repair'], quote: '"MSK Surgery" means a spinal fusion, knee replacement, hip replacement, knee arthroscopy or shoulder repair.' } } },
    { id: 'G3', name: 'Savings', section: 'C.4', metric: 'savings_multiple', target: 'two times (2.0x)', at_risk_share: 'Forty percent (40%)',
      quote: 'Vendor guarantees Net Savings of at least two times (2.0x) the Program Fees paid for the Measurement Period.',
      params: { trend: { stated: 'five percent (5%)', quote: 'increased by a trend factor of five percent (5%)' }, hcc_threshold: { stated: '$75,000', quote: 'a member whose MSK Claims exceed $75,000 in either the Baseline Period or the Measurement Period' } } },
    { id: 'G4', name: 'Member satisfaction', section: 'C.5', metric: 'satisfaction', target: '50', at_risk_share: 'Ten percent (10%)',
      quote: 'Vendor guarantees a Net Promoter Score of at least 50 among Engaged Participants, measured by Vendor\'s survey with at least 100 responses. Ten percent (10%) of the Fees at Risk apply to this guarantee.', params: {} },
  ],
  vendor_claims: [
    { guarantee: 'G1', stated: enrolledPct + '%', says_met: true, quote: 'Engagement: ' + part.length + ' members enrolled, ' + enrolledPct + '% of eligible members. Guarantee met.' },
    { guarantee: 'G2', stated: '42%', says_met: true, quote: 'Surgery reduction: participants avoided 31 surgeries, a 42% reduction in the surgery rate. Guarantee met.' },
    { guarantee: 'G3', stated: '3.4x', says_met: true, quote: 'a 3.4x return on program fees of ' + fmt$(FEES) + '. Guarantee met.' },
    { guarantee: 'G4', stated: '71', says_met: true, quote: 'Member satisfaction: Net Promoter Score of 71. Guarantee met.' },
  ],
  questions: [
    { question: 'The reconciliation values surgeries that participants said they avoided, but Section C.7 says every measurement uses our claims and eligibility data, not member self-reported outcomes. Please redo the surgery and savings measures on claims.', section: 'C.7' },
    { question: 'Please send the satisfaction survey behind the score of 71: the question asked, who was surveyed and how many responses came back. Section C.5 needs at least 100.', section: 'C.5' },
  ],
  summary: 'On our claims and eligibility data, Tallgrass met the engagement guarantee and missed the surgery and savings guarantees, so part of the fees at risk is owed back; the satisfaction score cannot be checked from claims.',
};

module.exports = { CONTRACT, SCORECARD, ELIGIBILITY: csv(ELIG), CLAIMS: csv(CLAIMS_ROWS), PARTICIPATION: csv(PART), RECEIVED_ON, READING, FEES };
