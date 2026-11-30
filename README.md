# btc-race-24h-20261130-0200

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/nguyenhuong74/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/nguyenhuong74/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

Momentum Rider: a long-only cbBTC/USDC bot for the make.fun 24-hour BTC
trading race. It trades one-minute bars of Coinbase Wrapped BTC against
USDC, starting from 1,000 USDC of paper money, and races only if it made
money on the published dev window.

## Strategy

One-minute cbBTC bars are mostly noise (about 7 bps of one-minute
volatility), but the window also contains hour-scale directional runs of
1% or more. A full round trip costs roughly 27 bps in fees, slippage and
price impact, so the bot only trades when a move is already underway and
large enough to pay for itself, then lets a trailing stop ride it and
cuts the trade when the move gives back.

**Entry** (flat, at most one open position, full cash):

- the 60-bar return is above **+50 bps** (a real move is underway) but
  below **+150 bps** (do not chase a parabolic spike), and
- the 15-bar return is **positive** (the move is still going), and
- at least **15 bars** have passed since the last exit (cooldown), and
- at least **121 bars** of history exist (so the 60-bar lookback is real).

**Exit** (once in a position):

- trailing stop: the close falls to the highest close since entry minus
  **max(1.5x ATR(30), 80 bps)**, or
- hard stop: the close falls **150 bps** below the entry close, or
- take profit: the close rises **200 bps** above the entry close.

The entry close and the running peak are the closes of the bars on which
the position is first seen and on which it makes new closing highs.
Orders decided on a bar fill at the next bar's open, exactly as the
replay prices them. Everything is integer arithmetic on the raw bar
prices (BigInt): no clock, no environment, no randomness, so two runs
produce byte-identical action logs.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout; `vendor/`
holds the kit's SDK shim, copied byte for byte.

## Grade locally

From the kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-repo> --driver process
```

## Dev-window result

Graded on the kit's published 24-hour dev window (1,440 one-minute bars):

- **Net PnL: +$22.48** (22,476,874 micro-USDC)
- **Trades: 6** (3 round trips)
- **Max drawdown: 1.23%** (well under the 25% guardrail)

The three round trips: +185 bps, +198 bps, and −88 bps gross
(entry-to-exit on the closing prices), each paying about 27 bps in
round-trip costs. The dev gate needs net PnL above 0, so this entry
races.

---

<sub>Entered on [make.fun](https://make.fun/?ref=noctis&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
