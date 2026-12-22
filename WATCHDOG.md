# One Lion launcher — regular live, nonregular sell-only, continuous research

**THE-LION-START.bat** is the only Windows batch launcher. In this configured
project, a normal double-click requests LIVE_AUTO for regular
market hours, with nonregular SELL ONLY. It starts the existing Lion server, Ollama when needed,
the research agents, the overnight collector and the Shadow supervisor.
A double-click and the explicit sell-only argument use the same launch path. Only verified profitable exits are eligible outside regular hours; overnight buying stays disabled. The server's existing per-order
checks, price-memory gate, paper rules, risk limits, emergency stop,
and trading hours remain unchanged.

Before the first unified launch, close any previously running Lion
watchdog/server and any separate Shadow Companion windows. The watchdog
never kills an external process or migrates/deletes its files. Old
standalone Shadow reports remain in their original folder; new reports
are written to the repository's data folder. Do not run old launchers in
parallel.

- `THE-LION-START.bat` — regular LIVE_AUTO + nonregular SELL ONLY + continuous research.
- `THE-LION-START.bat --regular-only` — manual regular-hours live mode with no nonregular orders; research continues.
- `THE-LION-START.bat --install-autostart` — register/refresh the same
  regular-hours live launcher for Windows sign-in, then launch once.
  Existing scheduled tasks pointing at THE-LION-START.bat still work.
  A previously registered supervised task remains supervised. A legacy
  24-hour argument is explicitly ignored on the startup path.
- `THE-LION-START.bat --overnight-sell-only` — regular-hours buys/sells; pre-market, after-hours and overnight SELL ONLY (verified broker/calendar sessions, whole shares, current quotes, existing profit/risk checks). No off-hours buys.
- `THE-LION-START.bat --install-autostart --overnight-sell-only` — persist that explicit mode for Windows sign-in and launch once. Existing scheduled registrations are unchanged by the new manual default.
- `THE-LION-START.bat --paper` — supervised/paper mode, no real orders.
- `THE-LION-START.bat --uninstall` — remove the current-user startup task
  and old Run entry; does not terminate a running process.
- `npm start` — offline diagnostics; `node shadow-watchdog.mjs` —
  research-only standalone diagnostics (do not run alongside unified
  Shadow).

The optional SEC contact uses LION_SEC_USER_AGENT or SEC_USER_AGENT from
the environment. No startup prompt blocks unattended research;
without a contact the SEC portion is unavailable, while other research
continues. An existing separate Shadow process may have a different
contact setting; it is not copied implicitly.

## Continuous recovery, not continuous trading

The watchdog evaluates connection health every 15 seconds. Recovery is
allowed outside trading hours on the verified calendar, including for
overnight backfill/research. It restarts only its own Lion server after
persistent failure, with at least two minutes between launch attempts.
A valid account session, monitoring preference and safety checks remain
required for live orders. Confirmed repeated overnight network,
authorization, provider or timeout errors, or a clearly stuck research
request, can trigger recovery; missing candles, stale research and
rate limits are not restart triggers. No new order or trade authorization
is added by the research health endpoint.

Shadow runs with a different lock (8793) and a research-only heartbeat.
Lion's own lock remains 8792. The unified watchdog supervises its own
Shadow process, and its report contains the previously delivered entry
investigation and atomic ZIP retry. Both supervisors avoid duplicate
repo processes. Ctrl+C stops supervision and owned children. Only the
owned processes are stopped; externally started processes are not killed.
Older separate standalone versions did not use this lock: close them once
before using the unified launcher.

Leave the computer powered on, **awake**, connected and signed in.
No Windows power/sleep settings are modified automatically. A terminated
watchdog, power/network outage or expired Robinhood session can still
interrupt collection. The login task starts only at sign-in. Broker
authorization may require your approval. The overnight archive will try
to backfill historical candles; missed live bid/ask quotes cannot be
reconstructed.

STOP and Emergency STOP preferences still block automatic Lion restart;
Shadow research itself stays read-only. Corrupt/unreadable ledgers or
three consecutive unsuccessful server starts block further automatic
launches without resetting data. A separately launched server is observed
and never terminated. The published calendar covers 2026–2027; unknown
years fail closed.

No automatic Git pulls are performed. Run npm test when updating.
