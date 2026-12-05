# Launch kit

> **White-label app:** never write HighLevel, GoHighLevel or GHL in anything users see (app, listing, video, emails, texts). Say "CRM" instead.

## 1. App name

**Listing name:** StudioPass - Appointment & Class Packs+Credits
**Menu / in-app name:** StudioPass

The listing name carries the words studios and coaches search for ("appointment", "class", "packs",
"credits"), the same way competitors such as *Appointment Packages & Credits* are named. The short
brand, StudioPass, is what shows in the sub-account's left menu and inside the app.

Internal code, tags (`classkit-*`) and repo names stay "classkit": renaming tags would break
smart lists and workflows on existing installs. Older installs keep their "ClassKit Credits" contact
fields; new installs get "StudioPass Credits".

## 2. Logo

- `brand/icon.svg` (source) and `brand/icon-512.png` (upload this): 512×512, about 185 KB, transparent corners, which fits
  HighLevel's limits (400–800 px, under 500 KB).
- **C (in use)**: a class calendar shaped like a ticket, violet tile with a coral header (`brand/icon-c-512.png`). **A (alternative)**: a stack of class passes with credit dots and a coral check (`brand/icon-a-512.png`). Neither depends on the name.

## 3. Category

Primary **Scheduling / Calendars**. Secondary **Payments** (or **Memberships** if listed).

## 4. Tagline (≤ 60 chars)

1. **Appointment & class packs with credits and waitlists.** (recommended)
2. Sell session packs. We count the credits.
3. Turn your CRM calendar into studio software.

## 5. Description

**Short description (listing card, ~160 chars):**
Sell appointment and class packs, take a credit with every booking, run waitlists and front-desk check-in, all on your CRM calendars.

**Long description:**

> Running a fitness, yoga, Pilates or wellness studio, or selling coaching, therapy or personal-training
> sessions from your CRM? StudioPass adds the part that's missing: packs and credits.
>
> **Group classes and 1-on-1 appointments.** Works on any calendar in your CRM: a class with 20 seats or
> a single-seat appointment (personal training, massage, coaching, tutoring).
>
> **Sell packs and memberships.** 10-class or 5-session packs, unlimited monthly, drop-ins. Link them to your
> CRM products and every paid checkout, payment link or invoice adds credits automatically.
>
> **Credits that count themselves.** Each booking on your class calendars takes a credit. No credits?
> The booking is cancelled and the member gets a text with your buy link. Cancel early and the credit
> comes back; cancel late and it's kept, following your rule.
>
> **Full classes fill themselves.** Members join the waitlist from your public schedule. When a seat
> opens, the next person with credits is booked and texted automatically.
>
> **Front-desk check-in.** Open the check-in screen on a tablet; members check in with their phone number.
> No-shows are marked automatically after class.
>
> **Built into your CRM.** Credit balance on every contact (custom field + tags), 8 workflow triggers
> (credits low, pack expiring, no-show, checked in…) and actions to add or remove credits from any workflow.
>
> **Know your numbers.** Revenue from packs, fill rate, no-show rate, unused-credit liability and
> members at risk of churning.

## 6. Business niche

Boutique fitness, yoga, Pilates, martial arts, dance, swim schools, med spas and wellness clinics that
sell sessions in packs, and the agencies that run their CRM. Today they pay $129–$400+/mo for
Mindbody, Glofox or Momence on top of their CRM, just to track credits.

## 7. Keywords

appointment packs, class packs, session credits, class credits, studio booking, waitlist, check-in,
punch card, personal training packages, gym membership credits, yoga studio software, Mindbody alternative

## 8. Pricing — recommendation

**A monthly subscription per sub-account, tiered by active members, with a 14-day free trial.
No usage-based ("dynamic") charges at launch.**

| Plan | Price / sub-account / mo | Active members* |
|---|---|---|
| Starter | $29 | up to 100 |
| Studio | $59 | up to 500 |
| Pro | $99 | unlimited, multi-location reporting |

\*Members holding credits or an unlimited membership. They're already counted in the Reports tab, so the limit is easy to enforce.

Why subscription over usage-based:

- **It's what studios compare against.** Mindbody/Glofox/Momence are flat monthly fees. "$59 instead
  of $199" is an easy sell; "$0.05 per check-in" makes them do maths and fear a surprise bill.
- **Agencies resell it.** HighLevel lets agencies mark up marketplace apps. A fixed price is easy to
  bundle into their package; usage charges hit the wallet unpredictably and cause support tickets.
- **StudioPass has no per-use cost.** SMS is already billed to the sub-account by HighLevel, and the app
  doesn't call paid AI or third-party APIs. Usage pricing is meant for passing on real per-use costs,
  and there are none here.
- **Tiers still scale with value.** A 400-member studio gets more value and pays more, without metering.
- **Code already exists.** HelmDesk's `subscriptionService` (plan ids → tiers, INSTALL/PLAN_CHANGE
  webhooks, enrol gate) can be copied over as-is.

When usage-based would make sense: if you later add something with a real per-use cost (AI
"win-back" texts, a branded member mobile app, payment processing), sell it as a metered add-on on top
of the subscription. Don't make it the base price.
