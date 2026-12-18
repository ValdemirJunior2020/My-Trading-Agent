# Lion order guard — simulation acceptance tests

This module is deliberately not imported by the running Lion server or paper
engine. It performs no network calls itself, accepts only a simulation-mode
adapter, and has no Robinhood credentials or tools. It does not enable real
trading. Run:

    node --test order-guard.test.mjs

## Contract
- A stable intent ID must identify the same strategy action across repeated
  signals and restarts; the deterministic key includes account, symbol and side.
- An explicitly scoped account, uppercase symbol, positive integer quantity
  (millionths of a share), and limit price (cents) are required. The simulated
  limit price bounds purchase commitment; actual order-type/precision support
  must be verified against Robinhood before integration.
- The adapter must return a fresh, authoritative, account-scoped snapshot
  (buying power and holdings) and exact client/order IDs and cumulative fills.
  Pending purchase commitments are additionally subtracted conservatively.
- Order intent is journaled before submit. A repeated key is never submitted
  again, even after a terminal status. A pending order locks its symbol.
- Timeout, malformed acknowledgment or missing reconciliation result => UNKNOWN.
  New orders are blocked until reconciliation finds authoritative evidence.
  No automatic resubmission is performed.
- Exclusive filesystem lock prevents concurrent writers; if a process dies
  while holding the lock, the guard intentionally fails closed. An operator
  must verify the process is stopped and reconcile broker history before
  attempting a recovery. Do not blindly remove an abandoned lock.
- Keep the journal on durable local storage. Never delete/reset it while
  orders may exist. A missing journal initializes a new simulation; a real
  adapter must additionally require an explicit initialized-account marker,
  reconcile existing orders and verify storage durability.
- No live API integration is implemented. Broker ID support, account type,
  settlement, buying power, order status semantics, fractional precision,
  existing broker-side orders, crash/power-loss recovery and the emergency
  stop remain live integration gates. The tests use simulated broker replies,
  not real executions, and do not prove that a broker honors idempotency.
