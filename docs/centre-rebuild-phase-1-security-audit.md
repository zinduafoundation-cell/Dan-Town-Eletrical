# Centre rebuild Phase 1 security audit

Audit date: 2026-12-23

## Scope and limits

This is a source audit of the repository migration history and all `apps/web/app/api/admin/**/route.ts` handlers. It is not evidence of the policies currently deployed to Supabase: that requires a separate, authorised inspection of the target project. No migration was changed or applied for this audit.

## Credential remediation

The repository contained committed Supabase credentials in three root maintenance scripts:

- `add-test-products.mjs`
- `apply-db-migrations.mjs`
- `migrate.mjs`

All three now read `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from their execution environment through `scripts/supabase-script-config.mjs`. The shared loader fails closed when a value is missing or the URL is invalid. `.env.example` documents the variables only with safe placeholders.

Rotate the exposed Supabase service-role key immediately. A legacy anon/public JWT was also committed in the migration scripts, so rotate the exposed anon/public key as well and update every deployment and local environment that uses either value. Do not place their replacements in source control.

## Row-level security review

The migration history contains explicit `ENABLE ROW LEVEL SECURITY` statements for the core application tables, including profiles and role mappings; catalogue, inventory and procurement; customers and orders; payments, POS, quotes and deliveries; reviews; notifications/audit/analytics; security hardening; offline POS; knowledge; and later business-centre, payment, catalogue, event and quotation migrations.

The reviewed migrations also create policies for their protected tables. Because migrations are historical source files, this establishes intent rather than the live database state. Before release, an authorised administrator must compare the deployed policies and table RLS flags with the migration set in the Supabase dashboard or CLI, including any changes made outside migrations.

## Admin API authorization review

All 37 admin route handlers have a server-side authorization path. The routes below use a shared permission guard or a route-specific permission utility; permission checks are not based on whether a navigation item is visible.

| Guard implementation | Routes | Count |
| --- | --- | ---: |
| `getPermissionGuard` via shared route helpers | business-centre access; business documents and its document, attachment, follow-up and status children; catalogue and image children; imports; inventory transfer advice; payment settings; product images; promotions | 19 |
| Direct `getPermissionGuard` / `requireAuthorizedPermission` calls | catalogue bulk and variants; document settings; event experience; import preview; inventory adjust and transfer; warehouses; knowledge; order attention and bin; purchases and receipt | 13 |
| Explicit request context and `hasPermission` checks | automation approval; product approval; business-centre access; team invite | 4 |
| `getPermissionGuard("settings.manage")` | QuickBooks integration GET and POST | 1 |

The QuickBooks route was the single exception before this phase: it disclosed its integration configuration state without an identity or permission check. It now requires `settings.manage` before returning either its not-configured result or future configuration results.

## Verification still required with real infrastructure

- Confirm the rotated keys are set in all Vercel, Supabase Edge Function, n8n and local-development environments that need them.
- Inspect the live Supabase RLS state and policies with an authorised administrator account.
- Exercise each relevant admin route under unauthenticated, unauthorised and authorised role sessions.
- Verify payment-provider callbacks using their real signed callback credentials and endpoints.
