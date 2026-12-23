# Dantown launch checklist

## Completed in this repository

- Privacy, terms, returns, delivery, payment and cookie policy routes exist.
- Registration requires explicit acceptance of the account terms and links the privacy notice.
- Registration collects only name, email, phone, password and terms acceptance.
- The login route applies a per-process, 15-minute lockout after five failed email/password attempts.
- Auth, CSRF-sensitive routes and admin routes use server-side checks.
- A4, A5 and letter print page rules exist for shared business documents.
- Issued documents use reversed status rather than deletion.
- Shared workspace states cover loading, empty and error presentation.

## Production verification still required

- Configure distributed or identity-provider lockout in production; the application lockout is not guaranteed across multiple server instances.
- Run real backup, restore and data-recovery drills; verify recovery time and restoration integrity.
- Verify live Supabase RLS with an authorised administrator.
- Test login, admin authorization, print/PDF, mobile and keyboard flows against production-like data.
- Review browser storage and cookies against the deployed analytics and service configuration.

## Items needing a Kenyan lawyer

- Final privacy notice and lawful basis for each personal-data use.
- Terms of sale, governing law, consumer rights and dispute resolution.
- Cancellation, return, refund and warranty commitments.
- Data retention and data-subject request procedures.
- Electronic tax and eTIMS claims, after an actual KRA integration is verified.
- Business registration, legal name, address and required consumer disclosures.
- Promotional, installation, complaint and safety terms.
