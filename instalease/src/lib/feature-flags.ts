/**
 * Build-time feature flags (NEXT_PUBLIC_* values are inlined at build time).
 *
 * financingTermsApproved: set NEXT_PUBLIC_FINANCING_TERMS_APPROVED=true only
 * after FIN-01/FIN-02 (legal model, financing methods, caps, disclosures) are
 * signed off. Until then applications can be quoted and recorded as pending,
 * but not approved.
 */
export const financingTermsApproved = process.env.NEXT_PUBLIC_FINANCING_TERMS_APPROVED === 'true';
