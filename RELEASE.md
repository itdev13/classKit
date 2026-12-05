# Release checklist: v1.0

Last full test: 5 Dec 2026, against the live API (`classkitapi.vaultsuite.store`) and app (`classkitapp.vaultsuite.store`) in the test sub-account.

## Tested and passing

| Area | How it was tested | Result |
|---|---|---|
| Automated suite | `cd classkit-api && npm test` | 25/25 pass |
| Install + SSO in HighLevel | Opened the custom page | Pass |
| Studio time zone and name auto-detected | Fresh workspace showed America/Tijuana | Pass |
| Sell pack → credits | Members › Sell package | Pass |
| Booking in HighLevel calendar takes a credit (webhook) | Booked in HighLevel's calendar | Pass |
| No credits → booking cancelled | Booked a 0-credit contact | Pass |
| Early cancel refunds the credit | Cancelled more than 2 h before class | Pass |
| Book a member from StudioPass | Classes › Book a member | Pass (after the 422 fix) |
| Waitlist auto-books the next person and charges them | Cancelled with a full class | Pass |
| Kiosk check-in | Live kiosk, 555 010 0001 | Pass; appointment marked completed in HighLevel |
| Contact sync | Contact shows ClassKit Credits = 8, expiry, `classkit-active` tag | Pass |
| Public schedule + Book link | Live `/s/…` page | Pass |
| Branding, currency, member search | Settings, Members | Pass |
| Staff can't change settings or packages | API test (403) | Pass |
| Staff opening a fresh install first doesn't become admin | API test with encrypted SSO | Pass |
| Dev login refused in production | `POST /api/auth/verify {locationId}` → "SSO required" | Pass |
| Admin API needs a valid session; forged token refused | 401 | Pass |
| CORS blocks other sites, allows the app | Preflight checks | Pass |
| Security headers (CSP, HSTS, nosniff) | `curl -I /health` | Pass |

## Must do before release (blockers)

1. **Webhook signature enforcement: deferred (decision 5 Dec 2026, kept OFF for v1).** Accepted risk: someone who knows a location ID and product ID could send a fake "paid" webhook to grant credits. Signatures are still checked and failures are logged. Turn it on later with the steps below.
   - Check the server log for real HighLevel webhooks: you should see no `Webhook signature check FAILED` lines, and `GHL_WEBHOOK_ED25519_PUBLIC_KEY` must be set.
   - Then set `WEBHOOK_VERIFY_ENFORCE=true` and restart.
   - Verify: `curl -X POST https://classkitapi.vaultsuite.store/api/webhooks/ghl -H 'Content-Type: application/json' -d '{"type":"AppointmentCreate","locationId":"x"}'` must return **401**.
2. ~~Redeploy the API~~ Done. `/health` shows `0.1.0+10e55e7`, `mock: false`.
3. **Server env:** `LOG_WEBHOOK_PAYLOADS=false`, `GHL_MOCK=false`, `ALLOW_DEV_LOGIN=false`, long random `JWT_SECRET`.
4. **Marketplace listing** (it showed "Mandatory steps 2/5"): fill in Profile, Support, Pricing and Review details, then submit the app for review. Use the copy in `LAUNCH-KIT.md`.
5. **Billing: built (one plan, $89/month, 3-day trial).** Before turning it on:
   - In the listing's **Pricing**: choose **Paid**, add one **Monthly** plan at **$89** named StudioPass. Either turn the marketplace's free trial off or set it to 3 days to match.
   - Subscribe the webhook to **PLAN_CHANGE** and **APP_PAYMENT_STATUS** (Marketplace → app → Webhooks).
   - Server env: `GHL_APP_ID`, `GHL_APP_VERSION_ID`, `PLAN_PRICE_USD=89`, `TRIAL_DAYS=3`.
   - **Your test sub-account has no plan record** (it was installed while the app was free), so with `SUBSCRIPTION_REQUIRED=true` it will show the Subscribe screen. Either reinstall it after the paid plan is live, or keep `SUBSCRIPTION_REQUIRED=false` until you're ready to charge.
   - Data after uninstall: kept 7 days (`UNINSTALL_PURGE_DAYS`), then permanently deleted by the cleanup job; Settings › Plan & billing tells admins this.
   - Then test: install on a fresh sub-account → "Free trial · 3 days left" pill → Settings › Plan & billing shows the trial → uninstall → the app shows "Your StudioPass plan has ended".

## Scope for v1

v1 is the StudioPass custom page in the sub-account (Classes, Members, Packages, Reports, Settings), plus its kiosk and schedule links. Workflow triggers and actions are **optional** for v1. If you keep them, reinstall the app so they show up in Automation › Workflows, and test one (*Member checked in* → *Add class credits*).

## Should do

- In each test studio, turn **SMS** back on (it was turned off during testing).
- Check the competitors visible in HighLevel's workflow search: **Appointment Packages & Credits**, **StudioTap**, **Punchkeep**. Make sure the listing's description says why StudioPass is different: group classes, waitlist auto-booking, kiosk, studio branding, website widget.
- Name: listing **StudioPass - Appointment & Class Packs+Credits**, menu and app **StudioPass** (done in code). Rename the app in the marketplace developer portal, and the workflow actions that say "ClassKit" (needs a new app version).
- Clean up the test sub-account: contacts ClassKit Test A/B/C, Yoga test appointments, the draft workflow "New Workflow : 1796479148522", and the stray "Member" record (`db.members.deleteOne({ contactId: "contacts" })`).

## Known limits (OK for v1)

- A no-credit booking is created and then cancelled within seconds, because HighLevel's booking widget can't ask StudioPass first.
- Class calendars should use real class times. A 30-minute slot interval shows many "classes" on the public schedule.
- Not built yet: app billing, family/shared packs, a member mobile app.
