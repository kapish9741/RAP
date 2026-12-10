# Mechanic disconnected mid-booking

**Symptoms:** An admin alert "Mechanic silent for 10+ min", the customer sees "We've lost contact with your mechanic's phone", the live map shows a stale position.

**What the system already did:** after 3 minutes without a fix, the customer was told (socket + one push); after 10, admin was alerted (`booking.watchdog`).

**Actions**
1. Open the booking in admin and call the mechanic (phone on their profile).
2. If they're still on the way and only offline, no action is needed; the watchdog stops once fixes resume.
3. If they can't continue: Admin → Bookings → Cancel with "Search for another mechanic" ticked (audited). The request goes back to SEARCHING without them.
4. Call the customer to explain.
