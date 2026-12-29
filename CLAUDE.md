# CLAUDE.md

See [AGENTS.md](./AGENTS.md) for how this service is structured and how to work
in this repo. The key rule: **Claude only extracts verbatim quotes from the
prose log; code verifies them against the source and decides all priority,
state and facts.** Never let model output set priority/state or introduce a fact
(amount, policy, approval) that is not in a quoted source.
