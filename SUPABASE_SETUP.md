# Supabase cutover

Target project: `mxxxuwgqphzusyyvpxia`. Its production credentials and access are separate from the earlier Firebase project. The migration creates new `tcet_*` tables and does not copy Firebase users or balances.

Apply the migration only to that confirmed project. Enable verified email/password signups and configure the Google provider. Add the actual Vercel site URL to Supabase Auth redirect allowlists. In Google Cloud use the Supabase callback URL shown by the Google provider setup. Use a publishable key in the frontend and keep service secrets on the backend.

The preview builds with `VITE_PORTAL_BACKEND=supabase`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY`. The default build remains the existing production app until cutover. The Supabase mode includes verified student authentication, enrollment, the Google-only admin test, profiles, partner enrollment, catalog, standard Maths/EGD checkout, and wallet/order reads.

Before cutover, verify Cashfree settlement and finish refunds, partner assignment and job lifecycle, and quote-based checkout. Verify live Google and password login and all order paths, and check the existing Firebase project for data requiring migration. Import wallet and ledger data only with reconciliation and verified identity mapping. Link the requested WhatsApp invite once it is available.

Codex MCP is declared for the requested project in `.codex/config.toml`. This workspace's global Codex configuration is read-only. OAuth must be completed using an account with project access. The local Codex CLI can verify the authenticated connection with `codex mcp list` and the interactive client can use `/mcp`.

## Cashfree top-ups

Apply the Cashfree migration and deploy the `cashfree-wallet` Edge Function using the checked-in Supabase configuration. Store `CASHFREE_SANDBOX_CLIENT_ID` and `CASHFREE_SANDBOX_CLIENT_SECRET` in Supabase Edge Function secrets. Browser calls authenticate using Supabase, and webhook calls verify the raw request signature and reconcile the final gateway status. Sandbox verification never adds spendable coins.

For a live release, confirm the stored-credit use case with Cashfree, whitelist the Vercel domain, and then configure `CASHFREE_PRODUCTION_CLIENT_ID`, `CASHFREE_PRODUCTION_CLIENT_SECRET`, and `CASHFREE_LIVE_ENABLED=true`. Set `PORTAL_ORIGIN` to the exact allowed Vercel origin. The endpoint for the gateway is `/functions/v1/cashfree-wallet?webhook=sandbox` or `?webhook=production`. Keep all merchant credentials in Edge Function secrets.
