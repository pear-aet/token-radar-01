# Token Radar — pre-token protocols ranked by implied value

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/pear-aet/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/pear-aet/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun bounty [`token-radar-01`](https://make.fun/bounty/token-radar-01). It reads the sealed
DefiLlama snapshot, scores every pre-token protocol with a transparent model,
and writes a ranked board, a static dashboard, and a dossier the judge reads.

## Model (radar-3)

Implied value is a multiple on locked value (TVL), the way a token's market
cap relates to the value locked in its protocol. It follows only from the
snapshot's own figures:

```
implied = round( tvl_usd x 0.20
  x (1 + clamp(change_7d, -60, 200) / 100 x 0.5)
  x (0.7 + min(age_days, 1095) / 1095 x 0.5)
  x category
  x (1 + 0.03 x min(chains, 8))
  x steadiness )
```

- **category**: fee-earning protocols (DEX, perps, lending, CDP, yield) score
  1.35; the middle group (RWA, payments, gaming) scores 1.1; pipes and
  custodians (bridges, liquid staking, curators) score 0.75; the rest 1.0.
- **age**: time since the protocol was first listed, the best record of how long
  it has run with no token. Capped at three years.
- **steadiness**: a protocol whose TVL fell more than 30% in a week is
  discounted a further 15%, because a launch into a collapsing base is worth
  less than the headline TVL suggests.
- No protocol name is ever special-cased. The same function scores every row,
  and the dashboard recomputes each row live to show it matches board.json.

## Board

226 rows: all 40 watchlist protocols plus every rankable pre-token protocol
below the $50M floor (186 early rows). Each row carries an 8-step farm plan
with concrete costs and times, derived from the protocol's category, chains,
TVL and age. Live-token protocols are set aside with their market caps shown,
never ranked as pre-token.

## Dashboard

A static page (no network, no framework) with a sortable, filterable board,
a detail drawer per protocol showing the model's inputs and the farm plan,
a live-token view, and a sandbox slider that re-scores the board with a
different base multiple. Dark slate theme with an amber signal colour.

## Run it

```
node main.ts --input <snapshot.json|directory> --output <dir>
```

Reads the sealed snapshot, writes `board.json`, `data.js`, copies `dashboard/`
and `screenshots/` to the output, and writes `dossier.json` with the vendored
make.fun library. Node 22, standard library only.

## How to read the board

Each row is a protocol that records no token. The columns are:

- **Rank** — the board's order by implied value, strongest first.
- **Protocol** — the name, its category, and the chains it runs on. A
  "watchlist" tag marks the 40 protocols the snapshot's own rule kept.
- **TVL** — the value locked in the protocol, in whole dollars, from the
  snapshot. This is the anchor the implied value is a multiple of.
- **7d** — the protocol's TVL change over seven days, in per cent. Green is
  growth, red is decline, and a fall past 30% also triggers the steadiness
  discount in the model.
- **Age** — how long the protocol has run with no token, from its first
  listing. A year or more of waiting is what makes a launch valuable.
- **Implied value** — the model's answer: what the token would be worth if
  the protocol issued one tomorrow and kept running as it does today. The bar
  shows it against the strongest row.
- **Token** — "no token" for every row on this board. The live-token view is
  separate, and those protocols already trade.

Select a row to open its detail drawer: the model's inputs for that protocol,
the multiple it earned, the recomputed implied value (which must match the
board), and its eight-step farm plan with what each step costs and how long
it takes. Use the search box and the category filter to narrow the board,
and the base-multiple slider to see how the ranking moves when the model
changes. The slider only changes this page; board.json keeps the model
above.
