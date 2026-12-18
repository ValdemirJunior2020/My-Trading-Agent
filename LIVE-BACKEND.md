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
