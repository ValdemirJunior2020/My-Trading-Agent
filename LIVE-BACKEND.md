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
