# Demo day

**Before (≈15 min ahead)**
1. Cloud Run: set min instances to 1 to avoid cold starts. (Costs ≈ $0.06/hour, so remember step "After".)
2. Admin → Simulator → Start: 6–8 bots, 30–45 minutes, a demo request every 120 s (or 0 to drive it yourself).
3. Open the customer app on a phone and the admin live map on a laptop.

**During:** Create a request from the customer app near Sonipat. A bot accepts, drives, arrives; read the PIN aloud (bots look it up); approve or decline a quote; confirm payment; leave a review. Show the admin timeline and audit log.

**After**
1. Simulator → Stop (it also stops by itself when the duration ends).
2. Cloud Run: min instances back to 0.
3. Check the budget dashboard.
