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

## Email

- Notifications are sent by a second process: `npm run worker`. Without it, the bell works and no email leaves.
- Set `MAILEROO_API_KEY` (a sending key of a domain that you verified in Maileroo) and `MAIL_FROM` (an address on that domain). Set `APP_URL` to the public address: the links in the email use it.
- Approval emails hold a link that approves without sign-in. Serve the app over HTTPS only, and do not log page addresses that start with `/a/`.
- The worker tries a failed email again after 1, 5, 30 and 30 minutes. Emails older than 24 hours are not sent.
