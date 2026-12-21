# Dantown Centre 2.0: Existing-System Audit

Audit scope: the existing Next.js Centre routes and components, business-document
APIs and migrations, shared authorization types, Supabase database types, and
the related product, POS, payment, AI, and offline modules. This is a code/schema
inspection, not a live production data export or provider-delivery test.

## What already exists

| Area | Existing implementation | Assessment |
|---|---|---|
| Centre overview | `/centre` aggregates order, sales, inventory, customer, POS, staff, and event-queue metrics and offers operational links. | Working, but remains a dense overview rather than a modular business workspace. |
| Business documents | `business_documents`, `business_document_sequences`, events, attachments, settings, numbering trigger, draft edits, status transitions, and a document register already exist. | A separate business-document register exists; it is not the customer `quotations` table. Quotation numbers currently use the configurable `businessCode-QUO-year-sequence` convention, not `DBC-QT-00001`. |
| Customer quotations | `quotations` and `quotation_items` are separately defined and customer-account APIs expose customer quotes. | Must remain separate from Business Centre documents. |
| Product catalogue | Existing product, brand, inventory, and product-image records are used by storefront, POS, imports, and admin catalogue. | Business-document lines can currently be typed manually or copied from source orders; direct catalogue selection is absent. |
| Orders, payments, POS | Existing central order/payment tables, payment-provider verification and callbacks, POS transactions, and inventory workflows are present. | Preserve these services; business documents currently do not create an order or stock transaction. |
| Invoices and receipts | Business documents support invoice types; a database function creates idempotent receipt records from verified successful payments. | Do not create a second payment/receipt engine. |
| Authorization | Existing role/permission checks and a Business Centre access allowlist are present. The document workspace and its APIs currently require `settings.manage`. | Functional but coarse; the requested business-specific permission set is not present in the shared permission vocabulary. |
| AI | Existing DAN T / shared AI panels and server-side chat API are integrated. | Reuse the existing integration; no separate business AI provider was found or introduced. |
| Offline/PWA | Centre offline cache, POS catalogue storage, offline access snapshot, and PWA setup exist. | Viewing/cache support exists; queued quotation edits, conflict resolution, and offline communications were not found in the inspected Centre code. |
| System health | An administrator-protected health dashboard, persisted runs/issues/repairs, and read-only AI diagnosis already exist. | Existing feature; not duplicated. |
| Business Centre URL | `/business-center` redirects to `/centre`. | There is no separate Business Centre landing workspace yet. |

## Gaps confirmed in inspected code

- Business documents are a general register; the quotation UI has no product
  catalogue picker and currently accepts typed line names, SKUs, and prices.
- The dedicated quotation prefix, quote follow-up/calendar records, conversion
  into the central sales engine, business CRM, referrals/rewards, marketing
  consent workflow, and granular business permissions were not found in the
  inspected implementation.
- Existing printing is browser print/save-to-PDF; no local silent-print service
  or durable print-job queue was found in the inspected Centre components.
- Provider delivery, production RLS, and actual user role assignments require
  environment/database verification before changing rollout permissions.

## Safe implementation boundary

Continue using the existing business-document register for Business Centre
documents and the existing customer quotation tables for customer-service
quotes. Keep payments, stock movements, order creation, receipt issuance, and
provider integrations on their existing authoritative paths. Additive database
changes must be reviewed against the live migration history before deployment;
no production business records were modified during this audit.

## Implemented in this increment

- Added a catalogue search endpoint for active products by name, SKU, barcode,
  manufacturer model, or brand, guarded by the existing `settings.manage`
  permission.
- Smart Match now searches a bounded set of active catalogue candidates by
  name, SKU, barcode, manufacturer part number, internal code, and brand rather
  than loading the full product catalogue for every request. Candidate lookups
  are capped and concurrency-limited for scanned quotation batches.
- Business-document lines selected from the catalogue are revalidated on the
  server at create and draft-edit time. Product name, SKU, and retail price are
  taken from the current database record; client-supplied values cannot change
  those fields. Custom service lines remain available.
- Catalogue product IDs are retained in document line snapshots on create and
  draft edits. A database migration updates the existing draft-edit function
  without altering existing records.
- New business quotations receive a separate, concurrency-safe `DBC-QT-00001`
  sequence. Existing business and customer quotation numbers are not rewritten.
- Added a focused Business Quotation Book shortcut in Dantown Centre.
- Added team-only quotation follow-ups with scheduled times, completion or
  cancellation, and append-only database audit events. This increment does not
  send customer messages or alter marketing consent.
- Added a centralized Centre dashboard for upcoming, overdue, and recently
  resolved follow-ups with direct links back to the quotation book.
- Redesigned the document register entry point with live record totals,
  collapsible category/type navigation, an anchored create action, date-range
  filtering, and newest/oldest sorting. Invoice counts are document counts,
  not paid/unpaid balances.
- Added distinct print-preview styling for quotations, invoices, verified
  payment receipts, delivery notes, purchase orders, and credit/debit notes.
  The paid/verified receipt banner is shown only when the document is a receipt
  tied to the payment UUID format used by the verified-payment receipt function.

The quotation catalogue, numbering, and follow-up migrations were applied to
the linked Supabase database after the application build and tests passed.
This design increment uses the existing schema and did not add a migration.

## Remaining work in the redesign brief

- The Quotation Desk now has a protected, quotation-focused pipeline dashboard
  under `/centre/quotations`, with live counts for the existing stored statuses,
  expiring approved/sent quotes, due follow-ups, recent quotation records, and
  direct links to the existing quotation register and create flow. The global
  Centre navigation now exposes it as a distinct workspace. The dashboard does
  not claim acceptance/rejection tracking, conversion, or aggregate quotation
  value because those workflow fields and currency-safe aggregation are not
  present in the current data model.
- Draft edits now carry an integer document version and are saved through a
  database function that locks the row, rejects stale versions, updates the
  audited draft, and increments the version atomically. This prevents
  simultaneous editors from silently overwriting one another. The migration
  `20261221130000_business_document_draft_versioning.sql` is required before
  deploying this increment.
- The Quotation Desk now reads grouped quotation counts and totals from one
  server-side aggregate function. It displays the stored `SENT` state as
  awaiting a customer response and calculates active quotation value from KES
  totals, excluding cancelled, reversed, and archived quotations. The displayed
  figure is explicitly not revenue or a customer balance. Migration
  `20261221140000_business_quotation_pipeline_totals.sql` adds the aggregate
  function.
- The quotation register can prepare a new quotation draft from an existing
  quotation. It leaves the original and its audit history untouched, uses a
  new issue date, clears old source references and approval names, and requires
  the user to save through the existing numbering and audit workflow.
- Customers can review line items, totals, terms, and validity for their own
  sent quotations in the account portal, then explicitly accept or reject.
  Responses are row-locked, expiry-checked in the Nairobi business timezone,
  and snapshot the prior quotation and its line items in `quotation_versions`.
  Acceptance records quotation approval only: it does not create an order,
  charge a payment, or change inventory. Migration
  `20261222030000_customer_quotation_responses.sql` is applied to the linked
  Supabase database.
- The Quotation Desk lists the actual approved/sent quotations expiring within
  the next seven days, alongside the count. The check uses the Nairobi business
  date and does not infer a customer response or expire records automatically.
- The existing business-document schema does not record invoice payment
  allocations, outstanding balances, serial-number selections, customer
  addresses, dispatched-versus-ordered quantities, customer acceptance, or
  supplier receiving state. Those values must not be presented as if known.
- The redesign adds distinct visual treatments for the major sales and
  procurement document families; the remaining specialized document types
  still use the shared printable layout.
- The current print action uses browser print / Save as PDF. A separate
  generated PDF download, page numbering, and secure customer share workflow
  are not implemented here. No placeholder download, email, or WhatsApp action
  was added.
- The guided multi-step creation wizard, server-side product-name search within
  historical line snapshots, staff-specific granular permissions, and mobile
  visual regression tests remain future increments.

## Recommended implementation order

1. Extend internal follow-ups into consent-aware communications only after
   confirming recipient consent and existing provider delivery behavior.
2. Add conversion only through the central order/sales engine with database
   transaction and idempotency guarantees.
3. Add granular business permissions and RLS after reviewing current role
   assignments and the live Supabase migration state.
4. Deliver CRM, calendar, rewards, and print-queue modules as separate,
   auditable increments; retain the existing AI, payment, and offline systems.
