# AGENTS.md

Shared project context for Cursor, Pstack, Codex, and other coding agents.

## What this repo is

Netflix-style movie recommendation demo using **MongoDB Atlas**, **Voyage AI**, **Express**, and **React**.

Setup, Atlas trigger/index steps, and endpoint contracts live in [`README.md`](README.md). Do not duplicate that here.

## Read first

| Doc | Purpose |
|-----|---------|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Current system shape and data flows |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Done vs planned work |
| [`docs/TECHNICAL_DECISIONS.md`](docs/TECHNICAL_DECISIONS.md) | Why the code looks the way it does |
| [`README.md`](README.md) | Runbooks, env vars, Atlas setup |
| [`frontend/README.md`](frontend/README.md) | UI usage and Vite proxy |

## Working rules

- Prefer changing the smallest surface that matches the request.
- Do not invent LangGraph, conversational agents, homepage rows, or memory layers — they are planned, not implemented (see roadmap).
- Keep **current behaviour** and **planned behaviour** separate in docs and discussions.
- Do not commit secrets. Env: `MONGODB_URI`, `VOYAGE_API_KEY`, `SECRET`; frontend: `VITE_SECRET`.
- Tunables live in `src/config.js` (collections, index name, thresholds, cache flags).
- Verification skills under `.cursor/skills/` exercise the live app; use them when proving search / viewing / recommendation behaviour.

## Entry points

| Area | Path |
|------|------|
| API server | `src/index.js` (`npm start`) |
| Config | `src/config.js` |
| Endpoints | `src/endpoints/*.js` |
| Shared rerank | `src/services/voyageReranker.js` |
| DB / Voyage clients | `src/helpers/db.js`, `src/helpers/voyageai.js` |
| UI | `frontend/src/main.jsx` → `App.jsx` |
| Atlas scripts | `Atlas/` (trigger, index, bootstrap — not Node runtime) |
| Offline eval | `evaluation/` (`npm run evaluate`, etc.) |
