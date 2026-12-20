# Dantown platform experience audit

Static source audit performed on 20 December 2026. This inventory records every App Router page found in `apps/web/app`. It deliberately distinguishes routes verified from source from flows that still need a signed-in, browser-level check against the live Supabase data.

## Shared experience architecture

| Area | Shared shell or component | Source-audit finding |
| --- | --- | --- |
| Customer storefront | `StorefrontShell` | Shared marketplace header, category navigation, mobile navigation, cart, support, and AI surfaces are present. |
| Customer account | `ResponsiveSidebar` and account hub | Desktop sidebar becomes a mobile drawer. The account hub uses actual order, quotation, and wishlist queries. |
| POS | `POSShell` and `POSDashboard` | Staff-only layout preserves offline queue and catalogue handling; its sidebar is responsive and collapsible. |
| Centre and admin | `PortalShell` and `ResponsiveSidebar` | Permission-filtered navigation and shared operations shell are used across internal workspaces. |
| Opening experience | `DantownOpeningExperience` | Short branded splash, optional three-slide onboarding, persisted completion, settings replay, and reduced-motion support are implemented. |

## Route inventory

### Storefront and public information

`/`, `/about`, `/brands`, `/brands/[slug]`, `/cart`, `/categories`, `/categories/[slug]`, `/checkout`, `/compare`, `/contact`, `/deals`, `/delivery`, `/electrical`, `/order-confirmation`, `/payment`, `/payment-security`, `/payment/paystack-callback`, `/payment/pesapal-callback`, `/policies`, `/policies/[slug]`, `/products/[slug]`, `/projects`, `/projects/[slug]`, `/request-quote`, `/returns`, `/search`, `/services`, `/shop`, `/shop/deals`, `/solar`, `/solar-calculator`, `/solutions`, `/solutions/[slug]`, and `/warranty`.

### Authentication and access

`/callback-error` (route group), `/forgot-password`, `/login`, `/logout`, `/register`, `/reset-password`, `/verify-email` (route group), `/auth/callback`, `/auth/callback-error`, `/auth/complete`, `/auth/confirm`, `/auth/verify-email`, `/401`, and `/403`.

### Customer account

`/account`, `/account/addresses`, `/account/installations`, `/account/notifications`, `/account/orders`, `/account/orders/[id]`, `/account/payments`, `/account/profile`, `/account/projects`, `/account/quotations`, `/account/quotes`, `/account/saved-products`, `/account/settings`, `/account/support`, `/account/warranty`, and `/account/wishlist`.

### Customer-facing assistants and solutions

`/ai/smart-match`, `/business`, `/business-center`, and `/centre/login`.

### POS and Centre operations

`/pos`, `/pos/[section]`, `/pos/new-sale`, `/pos/paystack-callback`, `/centre`, `/centre/offline`, `/centre/system-health`, and `/staff/pos`.

### Admin and staff operations

`/admin`, `/admin/[slug]`, `/admin/ai/smart-match`, `/admin/automation`, `/admin/automation/errors`, `/admin/automation/history`, `/admin/automation/inbox`, `/admin/automation/pricing`, `/admin/business-center-access`, `/admin/catalog`, `/admin/ceo`, `/admin/ceo/[slug]`, `/admin/dashboard`, `/admin/documents`, `/admin/event-experience`, `/admin/inventory`, `/admin/inventory/movements`, `/admin/knowledge`, `/admin/orders`, `/admin/payments`, `/admin/promotions`, `/admin/purchases`, `/admin/settings`, `/admin/settings/[category]`, `/admin/settings/documents`, `/admin/settings/quickbooks`, `/admin/suppliers/[id]`, `/admin/team`, `/staff`, and `/staff/[slug]`.

### API, metadata, and background routes

The audit also identified the API handlers under `/api/account`, `/api/admin`, `/api/ai`, `/api/auth`, `/api/automation`, `/api/cart`, `/api/catalog`, `/api/centre`, `/api/checkout`, `/api/delivery`, `/api/documents`, `/api/internal`, `/api/orders`, `/api/payments`, `/api/pos`, `/api/product-ingest`, `/api/settings`, `/api/storefront`, and `/api/wishlist`, plus `/robots.txt` and `/sitemap.xml`. They are intentionally retained as implementation routes rather than given visual navigation; no handler or permission model was changed by this UI pass.

## Findings and corrective work

1. The previous customer opening overlay was only a short session splash. It did not supply first-time onboarding, replay controls, reduced-motion behaviour, or product-led slides. It has been replaced with the persisted Dantown Powering Experience.
2. The customer account hub already queried authenticated customer, order, quotation, and wishlist data. Its compact layout still needed additional small-screen clearance and grid constraints so the bottom navigation and account drawer do not cover or squeeze content. Those safeguards are scoped in the opening-experience stylesheet.
3. `/account/orders` used the internal `PortalShell`, exposing the wrong application chrome to a customer. It now uses the customer storefront shell and account-page patterns.
4. Several internal navigation entries explicitly expose a `disabledReason`. This is the right pattern for unavailable functions: do not replace those entries with fake destinations.
5. POS and Centre source code already separates visual shell work from POS queue/catalogue synchronization and authorisation checks. Their existing data and offline logic was left intact.

## Remaining browser and data checks

The following cannot be certified from source alone and require a running app plus the appropriate authenticated account:

- Verify every listed route at 320, 360, 375, 390, and 430 px, plus tablet and desktop widths.
- Exercise live order, quotation, payment, inventory, POS, and Centre datasets without falling back to empty/error states unexpectedly.
- Verify role-specific launch destinations and authorisation with customer, staff, and administrator sessions.
- Check all payment callbacks and external-provider return routes in their configured environments.
- Run the full Playwright route suite where valid Supabase credentials and test data are available.

## Validation recorded with this change

- Focused Vitest coverage verifies first splash, incomplete onboarding, and explicit onboarding replay state selection.
- Focused Playwright coverage at 375 px verifies the three-slide introduction, query cleanup, persisted completion, and no horizontal overflow.
- Web TypeScript check passed after the opening and customer-order changes.
- Full lint currently remains blocked by existing uncommitted `event-experience-studio.tsx` and `security-gate.tsx` React-effect lint errors outside this change set; the newly added opening, storefront, settings, and customer-order files pass focused lint.
