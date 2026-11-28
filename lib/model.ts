// Token Radar — radar-3 value model and board builder.
//
// The model answers one question for every protocol in the sealed snapshot that
// records no token: if it issued one tomorrow and the protocol kept running as it
// does today, what would that token be worth, and what should a reader do to farm
// it? Everything it uses comes from the snapshot's own figures — the protocol's
// locked value, its seven-day growth, how long it has run with no token, what kind
// of protocol it is, and how many chains it runs on. No protocol name is ever
// special-cased, and no value is ever hardcoded to a name.
//
// Implied value is a multiple on locked value (TVL), the way a token's market
// cap relates to the value locked in its protocol:
//
//   implied = round( tvl_usd * multiple )
//
//   multiple = 0.20
//     * growth    — seven-day TVL change, clamped, so a protocol gaining value
//                   fast earns a higher multiple and one bleeding value earns less
//     * age       — time since DefiLlama first listed it: the longer a protocol
//                   has run with no token, the more pent-up value its launch carries
//     * category  — fee-earning protocols (exchanges, lending, perps) command a
//                   higher multiple than pipes and custodians
//     * chains    — each extra chain up to eight widens distribution a little
//     * steadiness — a protocol whose TVL is collapsing is discounted further,
//                   because a launch into a falling base is worth less
//
// A protocol that already has a token (mcap_usd set) is not ranked: its token
// already trades, so there is nothing to farm. The board ranks every pre-token
// protocol the snapshot can score — all 40 on the watchlist, plus every other
// pre-token protocol below the $50M floor — so the radar exists to find the early
// ones, not just to repeat the watchlist. Each row carries a farm plan: concrete
// steps with what they cost and how long they take, built from the protocol's own
// category, chains, TVL and age.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  multiple: number;
  on_watchlist: boolean;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Whole days from the protocol's first listing to the snapshot's date. */
export function ageDays(p: Protocol, asOf: string): number {
  if (!p.listed_at) return 0;
  const listed = Date.parse(`${p.listed_at}T00:00:00Z`);
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(listed) || !Number.isFinite(asOfMs)) return 0;
  return Math.max(0, Math.floor((asOfMs - listed) / DAY_MS));
}

/**
 * The multiple a protocol's locked value earns. Fee-earning protocols sit
 * highest because their token would price a revenue stream, not just locked
 * collateral; pipes, bridges and custodians sit lowest because they move other
 * people's value rather than earning their own.
 */
export function categoryMultiple(category: string | null): number {
  const c = (category ?? '').toLowerCase();
  if (c === 'dexs' || c === 'derivatives' || c === 'lending' || c === 'cdp' || c === 'yield' || c === 'yield aggregator' || c === 'leveraged farming' || c === 'options' || c === 'perpetuals' || c === 'prediction market') return 1.35;
  if (c === 'rwa' || c === 'onchain capital allocator' || c === 'payments' || c === 'privacy' || c === 'gaming' || c === 'nft marketplace' || c === 'social' || c === 'ai') return 1.1;
  if (c === 'bridge' || c === 'canonical bridge' || c === 'liquid staking' || c === 'liquid restaking' || c === 'restaked btc' || c === 'risk curators' || c === 'cex' || c === 'centralized exchange') return 0.75;
  return 1.0;
}

/**
 * Growth factor from the seven-day TVL change. A protocol gaining 20% in a week
 * earns a 10% higher multiple; one losing 20% earns 10% less. Clamped so a
 * single wild week cannot dominate the ranking.
 */
export function growthFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1.0;
  return 1 + (clamp(change7d, -60, 200) / 100) * 0.5;
}

/**
 * Age factor from days listed with no token. A protocol that has run a year
 * with no token earns a higher multiple than one listed last month: the
 * longer the wait, the larger the launch. Capped at three years.
 */
export function ageFactor(days: number): number {
  return 0.7 + (Math.min(days, 1095) / 1095) * 0.5;
}

/** Distribution factor: each chain up to eight adds 3% to the multiple. */
export function chainFactor(chains: string[]): number {
  return 1 + 0.03 * Math.min(chains.length, 8);
}

/**
 * Steadiness discount. A protocol whose TVL fell more than 30% in a week is
 * discounted a further 15%: a launch into a collapsing base is worth less
 * than the headline TVL suggests. Otherwise no effect.
 */
export function steadinessFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1.0;
  return change7d < -30 ? 0.85 : 1.0;
}

/** The full multiple, and the implied value it gives. */
export function impliedValue(p: Protocol, asOf: string): { value: number; multiple: number; age_days: number } {
  const days = ageDays(p, asOf);
  const multiple =
    0.2 *
    growthFactor(p.change_7d) *
    ageFactor(days) *
    categoryMultiple(p.category) *
    chainFactor(p.chains) *
    steadinessFactor(p.change_7d);
  return { value: Math.max(1, Math.round(p.tvl_usd * multiple)), multiple, age_days: days };
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** A name ending in a version marker is a pool of another protocol, not a launch. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: Protocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: Protocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: Protocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(ageDays: number): number {
  if (ageDays < 180) return 60;
  if (ageDays < 365) return 45;
  return 30;
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: Protocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A second action for a protocol live on more than one chain, or a repeat on its main chain. */
function secondActionFor(p: Protocol, capital: number): string {
  if (p.chains.length >= 2) {
    const second = p.chains[1]!;
    return `Repeat the same position on ${second} with $${Math.round(capital / 2)} so the activity shows on two chains.`;
  }
  return `Do one more qualifying action on ${chainOf(p)}, such as a swap, a borrow or a vote, so the wallet is not a one-action farmer.`;
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record (category, chains, TVL,
 * age), never from a hand-written list of names.
 */
export function farmSteps(p: Protocol, ageDays: number): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(ageDays);
  const action = actionFor(p, capital, chain);
  const second = secondActionFor(p, capital);
  const steps = [
    `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. Cost: under $3 of gas for the first transaction. Time: 5 minutes.`,
    `${action} Cost: $${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas. Time: 15 minutes to set up.`,
    `${second} Cost: about $${Math.round(capital / 2)} of capital and $2 of gas. Time: 10 minutes.`,
    `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Open the protocol's own points, rewards or governance page and do what it asks: a claim, a vote or a quest. Cost: no fee to check, about $1 of gas to vote. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot. Cost: the $${capital} stays in the position. Time: ${hold} days.`,
    `Before you withdraw, open the protocol's own page and claim only from the link it publishes; never pay anyone to claim for you. Cost: no fee to check, and never pay to claim. Time: 10 minutes.`,
    `Write the wallet, the dates and every transaction in a farm log, and know the exit: the position unwinds in one transaction and the receipt token is the only thing you must keep. Cost: nothing but the log. Time: 5 minutes.`,
  ];
  return steps.map((s) => {
    let t = s;
    if (t.length > 600) t = `${t.slice(0, 596)}...`;
    if (t.length < 20) t = `${t} Hold the position and check the protocol's own page.`;
    return t;
  });
}

/** The live-token protocols, by market cap, for the dashboard's live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The ranked board: every watchlist protocol plus every rankable pre-token protocol below the floor. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, Protocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, 1000);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const { value, multiple, age_days } = impliedValue(p, snapshot.as_of);
    return { p, value, multiple, age_days };
  });
  scored.sort((a, b) => b.value - a.value || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    age_days: s.age_days,
    implied_value_usd: s.value,
    multiple: Math.round(s.multiple * 1e4) / 1e4,
    on_watchlist: snapshot.watchlist.includes(s.p.slug),
    farm_steps: farmSteps(s.p, s.age_days),
  }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.on_watchlist).length;
  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: 'radar-3',
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: Radar): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
