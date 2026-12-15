# Vendor guarantee check

Before a benefits vendor's renewal, this reads the performance guarantees in its contract into a table and checks each one against the employer's own eligibility and claims data, the way the contract says to measure it. Where the vendor's annual reconciliation reports a guarantee as met and the claims say otherwise, it shows both numbers, the contract language behind the target, and how much of the fees at risk is owed back.

A vendor scorecard can look clean and still be wrong. In the sample, the vendor reports all four guarantees as met, led by **3.4x savings on program fees**. Measured the way Section C.4 of the contract defines Net Savings (engaged participants only, trended baseline, the first full month after enrollment, high-cost claimants left out), the claims show **0.68x against a 2.0x guarantee**. The vendor's figure comes from surgeries participants said they avoided, valued at a national average cost, which the contract does not allow.

## What it checks

Code does all of the checking and every number. The model only reads the contract and the reconciliation.

1. **Read the terms.** The baseline and measurement periods, the claims runout, the fee per employee per month, the share of fees at risk, the dispute window, and for each guarantee its metric, target, share of the fees at risk and the definitions it depends on (session count and window, the surgery list, the trend factor, the high-cost threshold). Every term carries the contract sentence it came from.
2. **Apply the definitions to the data.**
   - **Engagement:** participants who were on the plan on their enrollment date and met the session definition, against average eligible members.
   - **Surgery reduction:** surgeries on the contract's list, per 1,000 members with an MSK claim, after enrollment only, against the baseline rate.
   - **Savings multiple:** baseline MSK PMPM with the trend, minus PMPM from the first full month after enrollment, times participant months, with high-cost claimants left out, against program fees.
   - **Satisfaction:** marked as one the claims cannot check, with its share of the fees at risk left unsettled.
3. **List what the definitions leave out:** claims paid after the runout, claims for IDs not on eligibility, participants who were not on the plan when they enrolled, and claims outside the MSK category.
4. **Work out the money and the deadline:** program fees from employee months on eligibility, fees at risk, the refund for missed guarantees, and the last day to dispute the reconciliation.
5. **Write the renewal brief and the vendor questions** from the checked figures: one question per missed guarantee or data issue, asking for the member-level calculation.

## How the agent works

The agent reads with tools: `get_overview`, `get_contract`, `get_scorecard`, `get_data_profile` (procedure groups, diagnosis categories, the participation file's sessions window), `check_reading` (a dry run that returns the results, verdicts and rejections) and `submit_reading`. It never computes anything. The server rebuilds the whole result from the submitted reading and drops any term that:

- quotes language that is not in the contract (or, for vendor figures, the reconciliation) word for word
- states a figure that is not written inside its quote, or in the wrong unit
- names a surgery the contract's list does not name, or that no claim carries

A model cannot change a result, a verdict or the refund. If it does not finish, the page falls back to a pattern reading and says so. With no model key, the built-in sample uses a stored reading (checked the same way) and anything else uses the pattern reading.

## Try it

Open `docs/index.html` (or `npm start` and go to http://localhost:3000). The sample is a made-up employer, Harbor Lane Foods (1,500 employees, about 3,500 members), and a made-up virtual MSK vendor, Tallgrass Motion. Files are in `demo/`:

| File | What it is |
|---|---|
| `contract.txt` | fees and Exhibit C, the performance guarantees |
| `vendor-reconciliation.txt` | the vendor's annual reconciliation, received November 20, 2026 |
| `eligibility.csv` | 3,512 members: member_id, employee_id, relationship, coverage_start, coverage_end |
| `claims.csv` | 5,747 claims: claim_id, member_id, service_date, paid_date, dx_category, procedure_group, paid_amount |
| `participation.csv` | 341 enrollments: member_id, enrolled_on, sessions_first_60_days, last_activity |

What each layer finds on the sample:

| Check | Result |
|---|---|
| The vendor's reconciliation | 4 of 4 guarantees met, no fees owed |
| Contract read with patterns | 4 guarantees, 3 checkable, 2 missed |
| Contract read by the agent | Engagement met (5.8%, vendor says 10.6%), surgery reduction missed (17.5% against 25%, vendor says 42%), savings missed (0.68x against 2.0x, vendor says 3.4x), satisfaction not checkable. $14,709 of $21,012 at risk owed back; dispute due February 18, 2027 |

Planted in the sample: 22 participants who were not on the plan when they enrolled, 134 who did not finish four sessions in 60 days, two surgeries before enrollment, two high-cost claimants over $75,000, eight MSK claims paid after the runout, five claims for IDs not on eligibility, and a carpal tunnel release that is not on the contract's surgery list.

Each table exports to CSV, and the brief and questions copy in one click.

## Run it

```
npm test        # builds docs/ and demo/, then runs 35 tests (no network)
npm start       # local server on :3000
```

Copy `.env.example` to `.env` and set `GROQ_API_KEY` to have the agent read your own contract. `GEMINI_API_KEY`, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` work too.

## Deploy on Cloudflare

```
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put ACCESS_CODE     # optional: ask visitors for a code before the agent runs
npm run deploy
```

`RUNS_PER_HOUR` limits agent runs per address, and `ALLOWED_ORIGIN` sets CORS if the page is hosted elsewhere (then set the backend URL in `docs/config.js`). Keys live only in Cloudflare secrets or `.env`, never in the repo.

## Limits

- Built for point-solution guarantees (engagement, utilization reduction, savings multiple). Network discount, turnaround and service-level guarantees are read but not checked.
- One baseline and one measurement period, claims at the line level with a paid date.
- The surgery and MSK definitions must be expressible as procedure groups and a diagnosis category in the claims file.
- Files up to about 3 MB together, so export only the two plan years and the listed columns.
- All data in `demo/` and the sample is invented.
