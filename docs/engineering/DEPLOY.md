# Deploy

The app follows [The Twelve-Factor App](https://12factor.net).

| Stage | Command | Needs |
|---|---|---|
| Build | `npm ci && npm run build` | development dependencies |
| Release | `npm run release` | `DATABASE_URL`. Applies migrations and adds missing catalog entries |
| Run | `npm start` | the variables in `.env.example`. `PORT` sets the port |

- All settings come from environment variables. `.env.local` is for your computer only.
- Set `RELEASE` to a tag or commit. It is written on every log line.
- Logs go to standard output. The platform collects them.
- `Procfile` names the two processes for platforms that read it.
- Keep the same Postgres version in development, CI and production (now 17).

## Limits
- Uploaded files are on local disk in `STORAGE_DIR`: it needs a permanent disk, a backup, and only one web process.
  Move to an object store before you run more than one: write it behind `src/shared/server/storage.ts`.
- There is no virus scan yet.
