# Research risk controls
- No live or broker-paper orders; no order URLs or broker POST. Credentials are optional paper-only GET access with fixed hosts and no redirects.
- Freshness checks, verified calendar and eligibility allowlist before execution; no margin/shorts or averaging down. A missing quote cannot invent a fill.
- Cash tracked separately from unsettled proceeds. Each portfolio may allocate only its own settled capital. Unsettled funds release conservatively on the next modeled trading day; exchange holidays are not an authoritative settlement schedule.
- Mark-to-bid estimate, simulated costs/slippage, drawdown, realized and unrealized results displayed. Stale marks flagged; never imply stale marks are live.
- Persisted pause, loopback-only API, validated host/origin, single-instance lock, atomic persistence. No access to Lion OAuth or live journal.
- Risk of indefinite loss is material: carrying losing positions reduces practical deployable capital and does not guarantee recovery. Research results cannot authorize live orders.
