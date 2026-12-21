# Dantown Security Audit — Phase 1

Scope: static review of customer self-service access, the checkout profile
upsert, application response headers, and Smart Match catalogue retrieval in
the repository. This is not a live Supabase policy export, penetration test,
dependency audit, backup restore test, or full review of every table and
integration.

## Findings and remediation

| Area | Finding | Remediation in this phase | Verification |
|---|---|---|---|
| `public.customers` | The owner-only `UPDATE` RLS policy did not restrict columns, allowing a customer to attempt changes to staff-controlled credit, classification, tax, notes, and status fields. | Added a `BEFORE UPDATE` trigger migration that rejects those changes, plus immutable row ID and creation-time changes by the owning customer. Removed the checkout profile API's unnecessary `status = ACTIVE` upsert value; new rows still receive the database default. | TypeScript, 309 tests, production build, and the migration applied with `supabase db push`. Linked schema lint completed without errors. |
| Business document drafts | The existing draft update function used invalid JSON ordinality syntax, so the linked schema lint could not validate the function. | Added a forward-only migration that parses draft line items with `jsonb_array_elements(... WITH ORDINALITY)` and preserves their order. | The migration applied with `supabase db push`; linked schema lint now completes without errors. |
| HTTP response headers | Application responses did not set a Content Security Policy or baseline clickjacking, MIME-sniffing, referrer, permissions, and transport headers. | Added framework headers, a CSP allowing the configured Supabase origin, the current Google Fonts and image usage, blob PDF previews, and production-only HSTS. Disabled the `X-Powered-By` header. | Verified the production build's HTTP response on localhost; CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy, and Permissions-Policy were present. |
| Smart Match | Each match request loaded and scored every active product before returning a few results. | Changed matching to bounded, concurrency-limited candidate searches across product identifiers and brand names. Exact barcode and manufacturer part numbers participate in match scoring. | TypeScript, Smart Match unit tests, full web tests, production build. |

## Reviewed table

| Table | RLS | Relevant policy | Assessment |
|---|---|---|---|
| `public.customers` | Enabled | `customers update own record` restricts row ownership but does not itself restrict columns. | Customer updates to `customer_type`, `tax_number`, `notes`, `credit_limit`, `customer_group_id`, `status`, `id`, and `created_at` are blocked by the new trigger when the authenticated owner is the row's customer. Staff/service-role workflows remain unchanged. |

## Not yet verified

- RLS policies and grants for the rest of the Supabase schema and Storage.
- End-to-end customer self-update and staff-update behavior against production authentication.
- MFA enforcement, login throttling, session revocation, and suspicious-login alerting.
- Payment-provider webhook configuration and production signature settings.
- Secret rotation, repository protections, dependency advisories, device management,
  backup encryption, restore testing, and incident-response operations.
- CSP compatibility on the deployed Vercel domain and all configured third-party
  payment or notification integrations. The latest Vercel deployment is pending;
  the production domain was still serving its previous build at the last check.

The security dashboard only reports live HTTP header checks and the health
signals already provided by the existing health engine. It does not claim that
the unverified areas above are secure.

Health-check and safe-repair persistence failures now block a successful result.
Server diagnostics record error codes rather than raw exception messages, and
repair-attempt status updates are checked so an unrecorded repair cannot be
reported as verified. The only approved repair remains a PostgREST schema
reload; no customer, payment, stock, or other business records are modified.
