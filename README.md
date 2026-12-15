# Woolywonders

Helps crafters keep track of the yarn they own and the yarn they want to buy, so they know in store what they already have.

Live at **https://woolywonders.clemckr.dev**

## Structure

- `apps/web`: front end (Vite)
- `apps/api`: back end (Node, Effect)
- `packages/core`: shared code
- `docs/adr`: architecture decisions
- `GLOSSARY.md`: domain terms (the UI is in French, the code in English)

## Development

Requires Node and pnpm (versions pinned in `package.json`).

```bash
pnpm install
pnpm dev        # runs web and api in parallel
pnpm test
pnpm typecheck
pnpm lint
pnpm fmt
```

## Deployment

Docker Compose: `compose.yaml` for local, `compose.prod.yaml` for production. `scripts/backup.sh` backs up the data.
