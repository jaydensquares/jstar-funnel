import crypto from 'node:crypto';

// Amped Recruiting admin PIN. Uses AMPED_ADMIN_PIN when it is set in Vercel, so Amped's PIN can change
// without touching JStar Pro. Until then it falls back to the shared OPERATOR_PIN.
export function ampedPinMatches(given) {
  const want = String(process.env.AMPED_ADMIN_PIN || process.env.OPERATOR_PIN || '');
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return want.length >= 4 && crypto.timingSafeEqual(a, b);
}
