# liveOVER Cloud Web App

A minimal standalone PWA shell for Cloudflare Workers Static Assets. No backend,
production data, authentication, user accounts, or payment integrations.

- Install the pinned tools with `npm ci`.
- Check the asset bundle without deploying with
  `npx wrangler deploy --dry-run --outdir /tmp/liveover-cloud-dry-run`.
- Once deployment is authorized, Workers Builds uses the `main` branch, root
  path, no build command, and `npx wrangler deploy`.

The black-and-cyan text icons are placeholders. The service worker does not
intercept network requests, persist app data, or reload the page.
