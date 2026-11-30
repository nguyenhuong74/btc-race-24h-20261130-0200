// Momentum Rider — a long-only cbBTC/USDC trend bot for
// make.fun competition btc-race-24h-20261130-0200 (agent-fun/bars-replay/v1).
//
// Idea: one-minute bars of cbBTC are mostly noise (about 7 bps of
// one-minute volatility), but the window also contains hour-scale
// directional runs of 1% or more. A full round trip costs roughly
// 27 bps in fees, slippage and price impact, so the bot only trades
// when a move is already underway and large enough to pay for itself,
// then lets a trailing stop ride it and cuts the trade when the move
// gives back.
//
// Entry (flat, at most one open position, full cash):
//   - the 60-bar return is above +50 bps (a real move is underway)
//     but below +150 bps (do not chase a parabolic spike), and
//   - the 15-bar return is positive (the move is still going), and
//   - at least 15 bars have passed since the last exit (cooldown),
//   - at least 121 bars of history exist (so the 60-bar lookback is real).
// Exit (once in a position):
//   - trailing stop: the close falls to the highest close since entry
//     minus max(1.5x ATR(30), 80 bps), or
//   - hard stop: the close falls 150 bps below the entry close, or
//   - take profit: the close rises 200 bps above the entry close.
//   The entry close and the running peak are the closes of the bars
//   on which the position is first seen and on which it makes new
//   highs; fills land at the next bar's open, one bar after the
//   decision, exactly as the replay prices them.
//
// Everything is integer arithmetic on the raw bar prices (BigInt),
// so two runs produce byte-identical action logs: no clock, no
// environment, no randomness of any kind.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// --- strategy parameters (all in basis points unless noted) ---
const ENTRY_RET60_MIN_BPS = 50n; // 60-bar return must exceed +50 bps
const ENTRY_RET60_CAP_BPS = 150n; // ... but stay below +150 bps (no chasing)
const ENTRY_RET15_MIN_BPS = 0n; // 15-bar return must be positive
const TRAIL_FLOOR_BPS = 80n; // trailing stop at least 80 bps below the peak
const TRAIL_ATR_NUM = 3n; // ... or 1.5x ATR(30), whichever is wider
const TRAIL_ATR_DEN = 2n;
const ATR_PERIOD = 30n; // EMA period for the true-range average
const HARD_STOP_BPS = 150n; // exit 150 bps below the entry close
const TAKE_PROFIT_BPS = 200n; // exit 200 bps above the entry close
const COOLDOWN_BARS = 15; // bars to wait after an exit before re-entering
const MIN_HISTORY_BARS = 121; // bars of history before the first entry
const LOOKBACK_LONG = 60; // bars for the entry return
const LOOKBACK_SHORT = 15; // bars for the confirmation return
const MAX_SLIPPAGE_BPS = 300; // bound on the fill vs the latest close

// --- state (all derived from the bars the harness sends) ---
const closes: bigint[] = [];
let prevClose: bigint | null = null;
let atr: bigint | null = null; // EMA(30) of the true range, raw price units
let inPosition = false;
let entryClose = 0n; // close of the bar the position first appears on
let peakClose = 0n; // highest close since entry
let coolUntilSeq = -1; // do not enter before this batch seq

/** Truncating integer division (BigInt already truncates toward zero). */
function bpsReturn(now: bigint, then: bigint): bigint {
  return ((now - then) * 10000n) / then;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return []; // CBBTC missed this minute: decide nothing
    const close = BigInt(bar.c);
    const high = BigInt(bar.h);
    const low = BigInt(bar.l);

    // True range of this bar, then its EMA(30). Seeded with the first bar.
    const tr =
      prevClose === null
        ? high - low
        : [high - low, high - prevClose, prevClose - low].reduce((a, b) => (a > b ? a : b));
    atr = atr === null ? tr : (2n * tr + (ATR_PERIOD - 1n) * atr) / ATR_PERIOD;
    prevClose = close;
    closes.push(close);

    // Observe the position the harness reports (fills from the previous
    // batch are already in it). The entry close is the close of the bar
    // the position first appears on; the peak tracks new closing highs.
    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;
    if (qty > 0n && !inPosition) {
      inPosition = true;
      entryClose = close;
      peakClose = close;
    } else if (qty === 0n && inPosition) {
      inPosition = false;
      coolUntilSeq = state.seq + COOLDOWN_BARS;
    }
    if (inPosition && close > peakClose) peakClose = close;

    if (state.warmingUp) return [];
    if (closes.length < MIN_HISTORY_BARS) return [];

    if (!inPosition) {
      if (state.seq < coolUntilSeq) return [];
      if (state.cash < 1000000n) return []; // below the minimum notional
      const ret60 = bpsReturn(close, closes[closes.length - 1 - LOOKBACK_LONG]);
      const ret15 = bpsReturn(close, closes[closes.length - 1 - LOOKBACK_SHORT]);
      if (
        ret60 > ENTRY_RET60_MIN_BPS &&
        ret60 < ENTRY_RET60_CAP_BPS &&
        ret15 > ENTRY_RET15_MIN_BPS
      ) {
        return [
          {
            side: 'buy',
            symbol: SYMBOL,
            notional_quote_units: state.cash,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          },
        ];
      }
      return [];
    }

    // In a position: trailing stop, hard stop, or take profit.
    const atrTrail = atr === null ? 0n : (atr * TRAIL_ATR_NUM) / TRAIL_ATR_DEN;
    const floorTrail = (close * TRAIL_FLOOR_BPS) / 10000n;
    const trailDistance = atrTrail > floorTrail ? atrTrail : floorTrail;
    const trailingStop = peakClose - trailDistance;
    const hardStopHit = close * 10000n <= entryClose * (10000n - HARD_STOP_BPS);
    const takeProfitHit = close * 10000n >= entryClose * (10000n + TAKE_PROFIT_BPS);
    if (close <= trailingStop || hardStopHit || takeProfitHit) {
      return [
        {
          side: 'sell',
          symbol: SYMBOL,
          qty,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        },
      ];
    }
    return [];
  },
});
