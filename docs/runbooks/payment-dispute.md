# Payment dispute

**Trigger:** the customer taps "That's not right", or the mechanic records an amount different from the bill. The payment and booking go to DISPUTED, a PAYMENT complaint is opened, and admin is alerted.

**Steps**
1. Admin → Complaints: read both sides. Admin → Bookings → open the timeline (amounts, quotes, who did what and when).
2. Call the customer and the mechanic. Ask for UPI references or screenshots if UPI was used.
3. Resolve via `POST /v1/admin/bookings/:id/payment/resolve`:
   - `SETTLE` (optionally with the corrected `amountPaise`) closes it, or
   - `RESET` sends it back for the mechanic to re-record.
4. Resolve the complaint with a note. Everything is audited.
