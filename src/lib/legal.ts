/**
 * Who sells Book Journey Plus, for the terms, refund and pricing pages that
 * Paddle checks before it approves the site. Paddle needs the seller's real
 * legal name here (a person's own name if there is no company), not the
 * project name.
 */
export const SELLER_LEGAL_NAME = "Furkan Mert Kübel";
export const CONTACT_EMAIL = "quetrea@hotmail.com";
export const LEGAL_LAST_UPDATED = "December 21, 2026";

/** Plus prices as set in Paddle. Keep these in step with the Paddle catalog. */
export const PLUS_MONTHLY_PRICE = "$3.99";
export const PLUS_YEARLY_PRICE = "$29.99";

/** Days after a payment in which a refund can be asked for. Paddle needs at least 14. */
export const REFUND_WINDOW_DAYS = 30;
