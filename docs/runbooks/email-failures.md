# Email failures

**Symptoms:** Users don't receive verification or reset emails. `notifications` rows with `status = 'FAILED'` or rising `attempts`.

```sql
SELECT template, status, attempts, error_code, created_at FROM notifications WHERE channel = 'EMAIL' ORDER BY created_at DESC LIMIT 50;
```

**Causes and fixes**
- `Resend responded 403/422`: the sending domain isn't verified. Fix the SPF/DKIM DNS records in Cloudflare (Resend dashboard → Domains).
- `429`: rate limited. Retries back off automatically (5 attempts).
- Free-plan cap (100/day): upgrade, or wait for the daily reset.
- Locally: is Mailpit running (`pnpm infra:up`)?

Email is never the path for time-critical events (ADR notifications), so failures delay receipts, not service.
