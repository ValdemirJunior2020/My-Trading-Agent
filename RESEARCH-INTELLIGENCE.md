# Lion Research Intelligence

Independent local research suite inspired by the specialist team in
[TauricResearch/TradingAgents](https://github.com/TauricResearch/TradingAgents)
(Apache-2.0). This is a native Node.js integration, not an installation or a fork
of the Python framework. It does not require new npm dependencies, cloud LLM
keys, or a second Ollama process.

- Equity Research: recent public SEC filings and available as-reported GAAP
  quarterly/annual facts, plus company headlines.
- Macro Strategy: the validated VOO scanner row and recent macro headlines.
- Quant Research: validated regular-session scanner measures and complete,
  prior-30-calendar-day high when available.
- Risk Analysis: challenge the observed trend, liquidity, and simulation
  results; flag gaps, not trade orders.
- Research Supervisor: summarize completed specialists and identify missing
  evidence and disagreement.

The agents share the existing single Ollama queue, at lower priority than
the original research tasks. They use the existing model fallback order
qwen3.5:9b, qwen3:8b, qwen3:4b. Automatic rounds rotate the nine focus symbols,
starting with NVDA and GOOGL, at least 30 minutes apart, during verified regular
market hours and only when recent scanner evidence exists. A manual research
round can run outside those hours with whichever dated evidence is available.
An unavailable model or missing evidence is shown explicitly. Source IDs are
validated; model interpretations themselves are unverified, may be wrong and
cannot authorize orders. The suite cannot submit an order, approve a trade,
alter existing risk rules, or access Robinhood credentials or real account
details. No Shadow code is changed.

Use the Research Intelligence panel in the existing dashboard. It can pause
automatic research (persisted separately) or cancel a research round without
affecting trading. Set LION_RESEARCH_AGENTS=0 before launch to prevent
automatic research altogether. Reports are stored in
data/lion-research-intelligence.json (48 latest rounds) and included in the
existing paper analysis export. It contains research observations, not
account identifiers, credentials or SEC contact information.

SEC public endpoints are optional. Set a contact in the PowerShell session
before starting Lion, for example:

```powershell
$env:LION_SEC_USER_AGENT = "Your Name your-email@example.com"
```

Only SEC data.sec.gov receives this contact as its HTTP User-Agent; the setting
is not written to the journal or sent to Ollama. Missing or invalid contact
disables SEC requests. SEC facts are as-reported, not a full financial analysis;
the ETF VOO does not use company filings.

## Avatar provenance

The original robot asset is from
[ValyrianTech/AgentRig](https://github.com/ValyrianTech/AgentRig/tree/33f9091022a9baebbbf54309104ee4106904bc20)
(commit 33f9091022a9baebbbf54309104ee4106904bc20; Git blob
6fec9cfb4b41cb319c70d38cf86965aba5630964). The exact original GLB is included as
agentrig-robot.glb under the upstream MIT license (AGENTRIG-LICENSE.txt).
The original Idle, Yes, ThumbsUp and No clips were rendered to local compressed
WebP assets. All five roles use that real 3D model; the dashboard displays
pre-rendered animations, not an interactive 3D engine or a new simulation.
No external media requests or added browser GPU rendering are needed.
Reduced-motion preferences show the static idle render.

Optional maintainer reproduction: from the repo root, use Blender 4.3 and
`blender -b -P render-agentrig-avatars.py` to render PNG frames, then encode
them with Pillow (160 ms per frame, loop, quality 75). No Blender or Pillow
installation is required on the Lion user's machine.
