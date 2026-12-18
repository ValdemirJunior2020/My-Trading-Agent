# Lion automatic recovery

Run `THE-LION-START.bat` after stopping any previous Lion server. Leave the watchdog window open and Windows awake. The launcher preserves the existing Windows login startup registration. At login, the watchdog waits until the next verified regular US equity session before launching the server. A manual double-click can open the dashboard once outside the session; subsequent automatic retries are limited to the session.

The watchdog checks every 15 seconds, restarts only its own Lion server after persistent broker/network or server failures, and waits at least two minutes between launch attempts. Robinhood may require interactive authorization if its encrypted saved session has expired. Ollama can be launched if its local port is unavailable. The existing application still handles market-feed retry backoff; incomplete data or throttling alone does not trigger a server restart.

STOP and Emergency STOP are respected via the saved monitor preference. A separately launched server is observed, never terminated, and a second watchdog is prevented by a loopback lock on port 8792. Ctrl+C stops supervision. A powered-off/sleeping PC or a terminated watchdog cannot be recovered by this process itself.

The shared scheduled NYSE/Nasdaq regular calendar covers 2026–2027 in America/New_York, including holidays and early closes. Unknown years fail closed. Unscheduled closures are not represented by this static calendar; the existing market-data checks still apply. Update the calendar before 2028.

This update does not enable live order execution or change paper strategy. Run `npm test` after pulling. To inspect the scheduled session, run `node lion-watchdog.mjs --market-status`.

## Startup circuit breaker

The watchdog preflights existing paper, lab, and monitoring preference JSON before launching. A corrupt or unreadable file blocks automatic starts without resetting or rewriting data. Three consecutive unsuccessful startup attempts pause automatic starts for the current watchdog process. Inspect the saved data and console, restore only from a verified backup if necessary, then relaunch manually. Ordinary broker recovery after a verified server startup retains the existing retry policy.
