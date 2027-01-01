# Relay Desk, browser prototype
Open `index.html` through any static web server. No key, no install, no server code.
- `src/` the agent: hand-over rules and score, promise check, tools, sample shop
- `data/` the model and the synthetic sentences it was trained and tested on
- `test/` 94 scripted calls and the audit of spoken promises (`node test/run-calls.mjs`, `SET=./fresh.mjs`, `SET=./blind30.mjs`, `node test/audit-promises.mjs`)
- `results/` first runs are kept as they were, including the failures
AI coding tools were used to write this code.
