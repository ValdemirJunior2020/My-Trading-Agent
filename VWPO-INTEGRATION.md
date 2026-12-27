# VWPO research integration — not production deployment
The button in index.html opens the dedicated loopback research dashboard at port 8796. The only launcher addition starts a detached **already built** research lab at below-normal priority. It neither changes the original watchdog invocation nor installs packages during Lion startup. The existing strategy, live accounts, credentials, vault, Smart Profit, broker logic and journals are untouched.

## Start without stopping Lion
From a separate checkout of the research branch or independent VWPO repository, use `vwpo-research\START-VWPO.bat` (in the standalone repo, START-VWPO.bat). The Lion integration example already defaults to VWPO_DATA_SOURCE=lion. In the standalone repository set that variable in its .env after first configuration. Leave port 8796 for the dashboard link. It reads only Lion's existing public loopback GET endpoints and has a separate data folder. First run builds UI and opens the page automatically. Later normal Lion startup launches the prepared sidecar.
Do not check out a different branch over an active production checkout. Do not restart or stop existing Lion for installation. The production main branch must remain unchanged until explicit approval and local verification. The new button becomes visible only when the approved frontend update is deployed; the sidecar itself can run independently right now.

## Rollback
Stop only the isolated research process; leave Lion's process running. Remove the approved frontend link and optional sidecar launcher through a reviewed revert if merged later. Never remove Lion data or change live configuration. The separate research data may be retained.
