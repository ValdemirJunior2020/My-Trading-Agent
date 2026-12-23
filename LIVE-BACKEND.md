# Live backend preparation (read-only)

The default startup remains paper-only. No live orders, deposits, transfers,
account selection, live profit vault or automatic live execution are implemented.
The existing paper journal and UI are unchanged.

## Optional local discovery (after stopping the previous server normally)

1. Pull the repository and run `npm test`.
2. Start: `npm run start:robinhood -- --live-discovery`.
3. Check http://127.0.0.1:8790/api/live/status (GET; no broker request).
4. Explicitly request the read-only discovery from PowerShell:

```powershell
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8790/api/live/discover' -Headers @{Origin='http://127.0.0.1:8790'} -ContentType 'application/json' -Body '{}'
```

This lists documented read-tool availability and attempts only get_accounts if
the published schema permits empty arguments. It does not accept account IDs
or return raw account data. ACCOUNT_RESPONSE_RECEIVED indicates a tool response
was received, NOT that the dedicated Agentic account is verified. No account
numbers, balances or raw responses are written to logs or shared with Ollama.

If SCHEMA_REVIEW_REQUIRED or DISCOVERY_FAILED appears, stop and investigate;
do not substitute guessed fields. A second server must not run on port 8790.

Before further integration: verify broker account type and ID locally, validate
portfolio and order-history schemas, isolate the dedicated account and reconcile
executions, then test the live ledger, vault and re-entry controls against
fixtures. No actual execution is enabled by this flag.

## Live re-entry rule (implemented, awaiting verified broker adapter)

GET http://127.0.0.1:8790/api/live/reentry returns the readiness report. It must remain INACTIVE until the server receives verified account-specific history from a trusted adapter; no browser endpoint can inject history or enable orders.

`live-reentry.mjs` uses the existing `protectReentry` rule unchanged: 30 minutes after every sale, then the same stronger breakout rule above the latest profitable exit. It additionally requires complete and fresh broker reconciliation (30 seconds), unique sale execution IDs (including partial fills), matching dedicated Agentic account, a verified regular session, verified market data and no same-symbol open position or unresolved order. The broker history includes all sales since account inception, including prior sessions, so restarting cannot reset the rule. Market snapshots supplied by the future adapter must include the symbol from the provider's validated symbol-keyed snapshot map. The only supported inputs are internally normalized broker data; paper state and browser-supplied history are not accepted. The account schema mapping and reconciliation are not implemented yet. The calendar currently verifies remaining 2026 sessions only.

Run `node --test live-reentry.test.mjs price-memory.test.mjs live-discovery.test.mjs` to check the isolated guard and discovery tests. A passing re-entry decision is not an order approval, and no order submission is enabled.

## Consolidated read-only integration

The verified unique active, self-directed individual account with agentic_allowed=true
is selected internally, never the Roth IRA. Portfolio normalization accepts the observed
USD decimal fields. The right sidebar's Refresh Robinhood account button requests
read-only discovery, including scoped equity positions, equity orders, realized P/L
and trade-history diagnostics when their published input schemas permit it. The order
review/place/cancel schemas are inspected only; none of those tools are invoked.
Unknown response contracts, incomplete history and unverified P/L remain unavailable
rather than becoming zero.

The separate Download Live Analysis ZIP button exports sanitized live read-only reports
(no raw account identifiers or credentials). It may contain your actual portfolio
balance; review before sharing. The main Emergency STOP latches locally in
data/live-safety.json and survives restart. No live order calls exist, and no UI controls
can arm execution. The durable order-intent journal and vault arithmetic are tested
in isolation; a real order adapter and verified broker fills/history are required
before they can control real trades. The vault remains unverified until that data
contract and initial capital baseline are established.

The paper journal, focus list, entry/exit rules, and Ollama behavior are unchanged.

## Automatic account refresh

With Robinhood authentication, the read-only Agentic discovery starts automatically when the local server starts, including normal `npm run start:robinhood`. No dashboard click is required. Refreshes run without overlap, 45 seconds after the preceding discovery completes; the manual refresh remains optional. LIVE_AUTO also requests fresh broker evidence during each eligible market scan and waits for an already-running refresh to finish. Live Analysis ZIP downloads and pre-open diagnostics automatically refresh stale account evidence before returning, joining any existing refresh and reusing evidence at most five seconds old. Failed or slow reads remain explicitly unavailable or blocked; no freshness requirement is relaxed. No manual dashboard refresh is required. Use `npm run start:robinhood -- --no-live-discovery` to opt out. Orders remain disabled. The paper scanner and strategy are unchanged.

## Live realized P/L and broker preview

The user-confirmed opening capital is $1,000 as of December 18, 2026. The live reserve uses only the matching Agentic account's USD realized P/L when the observed daily data point window covers that starting date and reconciles to the broker's total. Null gains are zero only on points with zero trades; invalid or incomplete data remains unavailable. The read-only vault does not yet implement capital-base promotion or authorize purchases. The optional startup flag `--live-preview-test` performs one official read-only review_equity_order simulation with a $1 VOO test fixture, never place_equity_order or cancel_equity_order. The review response is a contract diagnostic, not authorization or a fill. Download the live ZIP to inspect its status. No live orders are enabled.

A private live limit-order gateway is implemented and tested with mock broker responses. It is deliberately not attached to the HTTP API or scanner until real order/fill reconciliation, independent account authorization and sizing are verified. It requires explicit enablement, a cleared matching broker review (including customer approval flag), fresh regular-session checks, a durable reservation and broker ref_id; uncertain submissions remain unresolved without retry. No automatic or browser route calls this gateway. The preview diagnostic includes the approval-required boolean and whether the review checks object is empty, not private broker data.

## Audit hardening

Live submission remains disabled. The live journal now flushes its temporary file before atomic rename, flushes the directory on POSIX, and latches if an interrupted temporary journal remains. Corrupt/unhealthy journals are preserved even when emergency stop is called. This improves durability, but does not prove protection against an older valid disk image on Windows or replace broker reconciliation.

`live-capital-plan.mjs` is a read-only, unit-tested future sizing contract: 30% of independently verified net funded capital plus explicitly verified compounded profit, bounded by settled cash, vault reservation, pending buy obligations, buying power and equity. It must receive authoritative cash-account, deposit/withdrawal ledger, settlement and order-reconciliation inputs before returning a plan. The server does not supply these inputs or arm the planner today; no automatic deposit detection, purchase sizing or live execution is claimed.

## Broker preflight and reconciliation prerequisites

The read-only `preflight` object in `/api/live/status` and the live analysis ZIP lists sanitized account type, cash/settlement field shapes and candidate read tool names/input fields. It does not treat buying power as settled cash or invoke unverified tools. Nonempty order/fill contracts and external cash movements remain unverified. The gateway now rejects accounts other than explicitly identified cash accounts, and stores exact proposed quantity and limit price with the durable intent. Any unresolved intent blocks additional reservations across that account until reconciled. These changes do not arm the gateway or submit orders. Existing journals without order economics remain readable, but cannot be assumed to contain sufficient evidence to reconcile a fill.

## Approved rule contract (not armed)

The operator confirmed the existing Agentic limited-margin account is acceptable with no borrowing, a $1,000 configured initial base, 30% per-purchase limit, $1 minimum estimated net profit for a complete holding sale, and reservation of 100% of positive realized net profits. Robinhood's Agentic limited margin does not provide margin loans, but unsettled proceeds and margin-related obligations still exist; the gateway requires fresh verified settlement and unleveraged funds for buys. `live-rule-policy.mjs` independently validates exact candidate economics, matched account, dated evidence, verified fee bound, reconciled orders, funding, signal/re-entry and position cost evidence. Missing evidence blocks submission; the old boolean authorize response no longer clears the gateway. All gateway tests use mocks. `capitalObservation` shows a configured $300 initial ceiling separately from broker buying power. It is not executable buying power, does not verify settlement automatically, and does not auto-adjust external funding. The live HTTP server remains read-only until a verified broker evidence adapter and reconciliation path are available. Fresh Start paper strategy and its history were not modified.

## Order lifecycle adapter and private journal reconciliation

The adapter understands documented tool purposes and a publicly reported nonempty response layout (https://nexustrade.io/blog/robinhood-agentic-trading-mcp-review-20260708). This is independent evidence, not an official or account-specific output contract. `live-order-contract.mjs` checks returned order identity, ref_id, side, exact limit economics, execution IDs, quantities, fees, timestamps and cumulative fills. A valid placement acknowledgment persists the broker order ID; an unknown acknowledgment remains unresolved. Terminal states cannot be manufactured through the generic status setter. Missing matches, foreign records, contradictory fills and regressions never unlock an unresolved order. The server's existing read-only account discovery now invokes the private journal reconciliation callback on scoped get_equity_orders responses (including after reboot). A partially filled cancellation preserves recorded fills. A timeout can only recover by exact ref_id or an already verified broker ID; no automatic retransmission.

`live-position-contract.mjs` normalizes long positions, available shares and average buy price from account-scoped responses. It rejects incomplete or ambiguous holdings; average price alone does not prove fee-inclusive cost basis. The order lifecycle was exercised end-to-end with a mocked broker and the production on-disk journal, including timeout and restart. Nonempty responses have NOT been exercised on this operator's authenticated brokerage account. The gateway remains disconnected from live order generation; verified funding/settlement, fee-inclusive sell basis and live strategy/re-entry evidence remain required before arming. No real trades were placed.

## Shared Fresh Start live coordinator

`live-fresh-planner.mjs` evaluates the existing deterministic `automaticStep()` on a disposable, independent broker-derived ledger; it copies configuration only, never paper holdings, P/L or modeled fills into the real journal. It derives one proposed limit intent at a time, prioritizes exits, applies a 30% funded-base purchase cap and reserves 100% of positive realized profits. `live-execution-coordinator.mjs` connects that planner to the private gateway, blocks unresolved orders and emergency stop, and accepts only trusted verified-for-execution state and fresh broker authorization evidence. End-to-end tests run with mocked broker responses and the real durable journal, for both buys and fee-inclusive profit-only sells. The production server is explicitly configured as SHADOW; it can preview a candidate on the actual observed initial flat $1,000 account, but that observation is not authoritative settlement, funding, history or fee evidence. It does not expose or arm the placement gateway, and no real orders are executed. The coordinator status is included in the live status endpoint and analysis archive. A certified broker-derived state/evidence provider for nonempty holdings and external cash movements remains required to enable production submission. No paper strategy settings or persisted trading data were changed.

### Production readiness (December 19)

The cash adapter now consumes the actual returned cash, unleveraged buying power, unsettled funds and pending deposits. It reports a conservative **observation ceiling** only; this is not an executable amount. Explicit settled cash and a complete, account-scoped brokerage cash ledger are independently required. A pending deposit or inconsistent settlement blocks reconciliation. The live ZIP includes the precise ledger reason and account-scoped open-order audit, even when the market is closed. The dashboard no longer displays unreconciled cash as verified spendable cash.

The private order gateway already implements review, durable reservation, submission, acknowledgment and exact-reference broker reconciliation. Production discovery audits all returned equity orders, including untracked active orders, and invokes the journal reconciliation callback. The integrated coordinator has a production-readiness veto. The actual production authorization adapter and independent broker history are not established: the server deliberately does not arm live submission. No flag bypasses these gates.

Outstanding broker contract: an authoritative, account-scoped settled cash field (or documented equivalence), a complete brokerage deposit/withdrawal/fill/fee cash ledger with explicit settlement and account inception coverage, nonempty order/position/P&L response contracts including actual fill fees and cost basis, and a fee bound from broker order review. Robinhood's published tool listing distinguishes banking activity from brokerage activity; the banking tool must not be substituted for the dedicated trading account ledger. Obtain brokerage account activity/statements and request the MCP contracts from Robinhood support; a statement is useful for reconciliation but does not automatically establish a live machine-readable source. Once contracts exist, actual order lifecycle verification requires a supported broker test environment or an open market. Turning on execution based on an empty account or successful simulated tests is not supported.

### Supervised manual execution

The server connects to the official `https://agent.robinhood.com/mcp/trading` endpoint. Supervised mode produces an expiring proposal from the authenticated account, conservative observed cash, broker positions, open order state and broker P/L. It does not require an explicit settled_cash field for a proposal. It does not call place_equity_order, reserve an intent, or claim that a proposed trade was filled. The operator reviews and manually places any approved order in Robinhood, consistent with Robinhood's documented trade-approval workflow. The app may have different order eligibility/hours; Lion proposals remain regular-session only.

Every account-scoped get_equity_orders refresh rebuilds the observed fill ledger from actual executions, including orders initiated manually, without requiring a Lion reference ID. The sanitized live ZIP includes observed fills and incomplete-schema reasons. The server also saves the latest successful sanitized fill snapshot at data/live-observed-fills.json with an atomic rename; cached files never authorize proposals. The broker remains the source of truth on every restart; the observation is not a complete independent cash ledger and unknown fees remain null. Exact single-buy/single-sell round trips with fee data can supply price memory only when quantities and aggregate broker P/L reconcile; open positions, additional lots, unknown fees and partial/unmatched sales block new proposals pending reconciliation. Direct MCP order submission stays disabled; broker review/approval request placement is not implemented in supervised mode.

## Explicit LIVE_AUTO mode

The current implementation supersedes the earlier read-only-only descriptions above when explicitly launched with `--live-auto`. Without this flag, the same read-only/supervised mode is retained. No browser request can arm the order gateway. The watchdog forwards the flag only if it was explicitly started with it.

The authenticated MCP tool list from the actual account included `review_equity_order`, `place_equity_order`, `cancel_equity_order` and `get_equity_orders`. The auto adapter checks the live tool schema and requires the exact reviewed limit quantity/price, no order checks and `customer_approval_required === false` before submitting. It uses the unchanged Fresh Start signal engine, independent execution-derived positions and trade history, conservative cash ceiling (broker cash and unleveraged buying power less unsettled funds and pending deposits), fixed $1,000 inception funding, and a 100% positive-realized-profit reserve. No literal settled_cash field is required for this mode. An unexpected cash change, external order, unknown fill, or unmatched holding blocks subsequent orders rather than copying paper data.

Standard tier from the first buy: at most $300 per order including the estimated $1 execution-fee allowance. The existing Fresh Start risk sizing, focus list, cash and position constraints can reduce that amount. No mandatory $25 ramp or three-win promotion gate. Broker P/L and execution reconciliation remain required. The inferred fee allowance is conservative but not a broker quote; actual returned fees are stored, missing execution fees are recorded as zero and flagged, any returned aggregate fee is considered in basis. Sale limit proceeds must exceed acquisition basis and the allowance by at least $0.90 (see current trailing rule below). Actual net profit can differ if broker costs exceed the estimated allowance. No loss sale is forced by the daily halt.

The gateway durably reserves before placing, polls via existing authenticated discovery, reconciles partial/canceled/rejected orders and never blindly retries uncertain placement after a restart. After two minutes it attempts cancellation of a known pending order, or immediately on emergency STOP; the broker history, not the cancellation call, establishes terminal state. Daily risk state is persisted; more than 5% decline from the first observed daily equity latches STOP and prevents new submission. A STOP is persistent; no automatic resumption is provided. Do not delete safety files to reset it. In-flight orders cannot be guaranteed canceled.

Start with `npm run start:robinhood -- --live-auto` or `node lion-watchdog.mjs --manual --live-auto`. The account's broker approval policy still applies. Confirm the Robinhood MCP Agent settings / Safety Controls / Trade approvals setting. No credentials or raw private broker data are exported. The actual order preview and nonempty acknowledgment/fill contracts have not been exercised with this operator's funded account. The local suite verifies offline logic only; the software is not a certification of profitability or execution. In particular, if the real limit review or actual fill schema differs, the gateway pauses and reports the specific reason.

### LIVE_AUTO launch and pre-open audit (December 19)

Plain `npm run start:robinhood` stays supervised. There is one Windows batch launcher, `THE-LION-START.bat`. Double-clicking with no arguments immediately starts full live mode (real orders ENABLED, fractional market fallback, overnight sell-only, and 30-day price memory ON), without a mode prompt. Explicit `--paper` starts supervised mode with real orders OFF. Explicit `--live-auto` also enables 30-day memory by default, while `--overnight-sell-only` and `--fractional-market` retain their flag behavior. No nonregular buys. Existing `--price-memory-30d` is accepted for compatibility but redundant in live mode. The filter does not change paper trading. `--install-autostart --live-auto` is required to install an automatic live sign-in task; it prints a warning and does not start trading immediately. Existing tasks are not changed by upgrading code. Stop an existing watchdog/server before changing modes.

`GET /api/live/preopen` refreshes read-only broker data and reports each gate independently. A successful preview proves the approval flag for the review only; each actual order is reviewed again. A pre-open pass is not a claim of a first real order or fill. The first signal can legitimately be WAIT. A stale or missing preview is not permission. The preview flag is refreshed periodically, without place or cancel calls.

Live sales are profit-taking only. A position below its acquisition cost, or below $0.90 estimated net profit, is held without a time-based or stop-loss sale. The peak must first reach $1; then sell on a 30% giveback at or above the $0.90 floor. The peak is initialized on a reconciled terminal buy and saved in the private safety journal before an exit decision. Missing/corrupt peak history or a changed holding basis after a partial sale means HOLD, never reset to a new peak. The global emergency stop and 5% daily halt remain authoritative and block order submission rather than force liquidation. The unchanged paper engine supplies the signal; the live exit callback proposes only profit-taking and the gateway independently enforces at least $0.90 estimated net profit. A holding may remain open indefinitely if prices never recover. Legacy stop-loss journal entries remain readable for reconciliation, but new stop-loss reservations are rejected. Actual buy fees are counted once in cost basis; explicit broker numeric/string zero is known. The standard tier retains the existing $1 estimated exit allowance once. The $300 purchase cap includes the existing $1 buy reserve. Actual fees and losses are accounted from broker fills.

Fractional share limit/GFD requests use the live MCP input schema and exact per-candidate review. An explicit fractional rejection during read-only review permits a whole-share alternative only inside the original position/risk cap, or the next eligible signal. Broker rejection reasons are recorded with private identifiers redacted. A rejected actual submission must first reconcile by exact reference and terminal history; ambiguous responses are not retried or bypassed. Market-order fallback is disabled unless explicitly opted in; market fills do not guarantee a purchase price ceiling. If every focus symbol requires a whole share above the purchase cap, no purchase is possible until a supported fractional order or an eligible affordable signal is available.

### Fractional market alternatives (review only)

An explicit broker fractional-limit rejection can now produce a sanitized,
read-only regular-hours market-order review: dollar-based for a buy and
share-based for a full fractional exit. The review uses the broker-advertised
schema and existing fresh risk authorization; a buy's notional is rounded down
from the original risk-checked quantity and limit price. Its response is
reported in the coordinator's fractional rejection details. It does not
reserve, place, or authorize a market order. Existing whole-share limit
alternatives remain unchanged. Do not manually place a reviewed order into
the automated account without a separate reconciliation procedure: unjournaled
fills deliberately stop its automation. A market order has no hard price
ceiling or guaranteed profit floor. Automatic market placement requires a
separate explicit policy decision, market-order journal/reconciliation support,
and verification against the authenticated broker schema.

### Explicit fractional market execution option

Launch `THE-LION-START.bat --live-auto --fractional-market --overnight-sell-only` to opt in to the
regular-hours market fallback while retaining nonregular sell-only mode.
The existing launcher defaults and scheduled startup are unchanged.
For direct Node launch: `npm run start:robinhood -- --live-auto --live-preview-test --overnight-sell-only --fractional-market`.

Only after a read-only fractional limit rejection, an opted-in live gateway
may independently reauthorize and review a dollar-based market buy or
a full fractional share-based market profit-taking sell. Both review and
placement schemas must support the exact fields. Firm fresh bid/ask/trade
timestamps, configured spread, reference price and current risk evidence
must pass before submission. A buy's rounded-down dollar amount plus fee
allowance must fit the original checked budget. The market order reference
price is **not** a limit or guaranteed fill price. The existing profit floor
is checked before review, not guaranteed at market execution. Slippage can
produce a smaller profit or a loss. Never submit a new order to recover an
uncertain submission.

Market intents retain their order type, reference economics and, for buys,
dollar amount/debit allowance. Broker order history must match the submitted
dollar amount or share quantity and exact order identity. Actual fills are
retained even when price slips; a buy debit above its reserved allowance
latches the safety stop. Unknown acknowledgments may reconcile only against exactly one unclaimed agent-initiated broker order with identical order economics created within 15 seconds before reservation through 60 seconds after the current clock. Broker reference IDs may differ; unmatched or ambiguous orders remain unresolved. Existing limit journal entries remain readable.
All new execution tests use mock broker responses only; verify the actual
account's authenticated schemas and first returned order shape in operation.

### Startup clock, manual order and position diagnostics

The authenticated MCP transport samples the HTTP Date header on read-only
account/order/position calls, using the local request midpoint. This is an
approximate broker HTTP clock comparison, not an execution venue timestamp.
A difference above 3 seconds warns; above 15 seconds or an unavailable/stale
sample blocks new live buys. Existing eligible sells retain their usual checks.
The existing prior-sale re-entry protection is independent of the 30-day completed-session high filter (ON in live mode and not applied to paper).

With Lion and its watchdog stopped on Windows:
- `node resolve-unknown.mjs --positions` prints sanitized broker position
  type and full-share availability fields without placing orders. Unknown
  types are not assumed long. An empty account cannot verify a real position.
- `node resolve-unknown.mjs --dry-run` stages the specific AMZN repair only
  if the existing journal and verified broker orders meet its closed-trade
  evidence checks. Inspect the share quantity, execution price and closing
  fill first; `--apply` requires the matching preview and a verified backup.
- `node adopt-manual-orders.mjs` defaults to dry-run. It adopts only
  terminal broker orders marked user-placed, not unmatched agent orders;
  unresolved agent intents must be repaired separately. The complete
  broker holdings, fees, realized P/L and cash must reconcile. Explicit
  `--apply` requires matching dry-run proof, an offline process guard and
  a timestamped byte-for-byte backup. No broker orders are mutated.
