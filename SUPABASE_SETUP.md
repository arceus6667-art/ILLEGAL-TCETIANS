# Supabase cutover

Target project: `mxxxuwgqphzusyyvpxia`. Its production credentials and access are separate from the earlier Firebase project. The migration creates new `tcet_*` tables and does not copy Firebase users or balances.

Apply the migration only to that confirmed project. Enable verified email/password signups and configure the Google provider. Add the actual Vercel site URL to Supabase Auth redirect allowlists. In Google Cloud use the Supabase callback URL shown by the Google provider setup. Use a publishable key in the frontend and keep service secrets on the backend.

The preview builds with `VITE_PORTAL_BACKEND=supabase`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY`. The default build remains the existing production app until cutover. The Supabase mode includes verified student authentication, enrollment, the Google-only admin test, profiles, partner enrollment, catalog, standard Maths/EGD checkout, and wallet/order reads.

Before cutover, finish Cashfree settlement and refunds, partner assignment and job lifecycle, and quote-based checkout. Verify live Google and password login and all order paths, and check the existing Firebase project for data requiring migration. Import wallet and ledger data only with reconciliation and verified identity mapping. Link the requested WhatsApp invite once it is available.

Codex MCP is declared for the requested project in `.codex/config.toml`. This workspace's global Codex configuration is read-only. OAuth must be completed using an account with project access. The local Codex CLI can verify the authenticated connection with `codex mcp list` and the interactive client can use `/mcp`.
