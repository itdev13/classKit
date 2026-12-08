const logger = require('../utils/logger');
const database = require('../config/database');
const Subscription = require('../models/Subscription');
const TrialLedger = require('../models/TrialLedger');
const Installation = require('../models/Installation');

/**
 * Monthly subscription mirror (ported from HelmDesk, one plan).
 *
 * The marketplace collects the fee. This service records whether each sub-account is entitled, grants
 * a one-time free trial on first install, and builds the link where a customer subscribes or manages
 * billing. There is no usage metering: StudioPass has no per-use cost to pass on.
 *
 * Env:
 *   SUBSCRIPTION_REQUIRED  default true. false = never lock anyone out (local dev, or before the plan is live).
 *   PLAN_NAME / PLAN_PRICE_USD   the single plan shown on the subscribe screen (default StudioPass, 89).
 *   PLANS_JSON             optional {"<planId>":{"name","priceUsd","features"}} if more plans are added later.
 *   TRIAL_DAYS             free trial granted on a sub-account's first install (default 3).
 *   GHL_APP_ID / GHL_APP_VERSION_ID / GHL_DEFAULT_APP_DOMAIN / MARKETPLACE_UPGRADE_URL   subscribe-link parts.
 */

const FEATURES = [
  'Unlimited members, classes and appointments',
  'Class packs, memberships and drop-ins',
  'Automatic credits on payment and booking',
  'Waitlist that books the next person',
  'Front-desk check-in screen',
  'Public schedule and website widget',
  'Reports, workflow triggers and actions'
];

const isRequired = () => String(process.env.SUBSCRIPTION_REQUIRED ?? 'true').toLowerCase() !== 'false';
const TRIAL_DAYS = () => Number(process.env.TRIAL_DAYS || 3);
// When the trial ends it becomes paid straight away. If the charge fails the marketplace sends UNINSTALL, which cancels it.
const TRIAL_CONVERT_GRACE_DAYS = () => Number(process.env.TRIAL_CONVERT_GRACE_DAYS || 0);
const DAY = 24 * 60 * 60 * 1000;
const clean = (name) => String(name || '').replace(/\s*\(Trial\)\s*$/i, '');

function defaultPlan() {
  return { name: process.env.PLAN_NAME || 'StudioPass', priceUsd: Number(process.env.PLAN_PRICE_USD || 89), features: FEATURES };
}
function catalog() {
  try { return process.env.PLANS_JSON ? JSON.parse(process.env.PLANS_JSON) : {}; } catch {
    logger.warn('PLANS_JSON is not valid JSON; using the default plan');
    return {};
  }
}
function planForId(planId) {
  const c = catalog();
  const p = planId && c[planId] ? c[planId] : defaultPlan();
  return { ...p, features: Array.isArray(p.features) ? p.features : FEATURES };
}
function addOneMonth(d) { const x = new Date(d); x.setMonth(x.getMonth() + 1); return x; }

/**
 * Where to send the customer, on the agency's own (white-label) domain when we know it:
 *   enrol   → .../integration/{appId}/versions/{versionId}?view=subAccount   (first subscribe)
 *   upgrade → .../integration/{appId}/upgrade-plans?app_from=installedApps  (manage an existing plan)
 */
async function buildUrl(locationId, mode) {
  if (process.env.MARKETPLACE_UPGRADE_URL) return process.env.MARKETPLACE_UPGRADE_URL;
  try {
    const inst = await Installation.findOne({ locationId }).sort({ updatedAt: -1 }).lean();
    const appId = inst?.appId || process.env.GHL_APP_ID;
    if (!appId || !locationId) return '';
    const versionId = inst?.versionId || inst?.rawWebhookData?.versionId || process.env.GHL_APP_VERSION_ID || '';
    const host = String(inst?.whitelabelDetails?.domain || process.env.GHL_DEFAULT_APP_DOMAIN || 'app.gohighlevel.com')
      .replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const base = `https://${host}/v2/location/${locationId}/integration/${appId}`;
    if (mode === 'upgrade') return `${base}/upgrade-plans?app_from=installedApps`;
    return `${versionId ? `${base}/versions/${versionId}` : base}?view=subAccount`;
  } catch { return ''; }
}

/** The marketplace usually sends nothing when a trial converts to paid; flip it ourselves once the trial ends. */
async function maybeConvertExpiredTrial(sub) {
  if (!sub || sub.status !== 'trialing') return sub;
  const end = sub.trialEndsAt || sub.currentPeriodEnd;
  if (!end || Date.now() < new Date(end).getTime() + TRIAL_CONVERT_GRACE_DAYS() * DAY) return sub;
  sub.status = 'active';
  sub.planName = clean(sub.planName);
  sub.currentPeriodStart = new Date();
  sub.currentPeriodEnd = addOneMonth(new Date());
  await sub.save().catch((e) => logger.warn('trial auto-convert save failed', { locationId: sub.locationId, message: e.message }));
  logger.info('🔁 Trial auto-converted to active', { locationId: sub.locationId });
  return sub;
}

class SubscriptionService {
  isRequired() { return isRequired(); }
  planForId(planId) { return planForId(planId); }

  /**
   * INSTALL / UPDATE (no status) or PLAN_CHANGE (status 'active').
   * Trial never used (no TrialLedger row) → grant the free trial and record it.
   * Trial already used → active straight away: they're re-subscribing, and a failed charge arrives as UNINSTALL.
   */
  async activate({ locationId, companyId, appId, planId, status, raw } = {}) {
    if (!database.isConnected()) return null;
    const p = planForId(planId);
    const now = new Date();
    let resolved = status;
    let periodEnd;
    let trialEndsAt = null;

    if (!resolved && locationId && TRIAL_DAYS() > 0) {
      const prior = await TrialLedger.findOne({ locationId });
      if (!prior) {
        resolved = 'trialing';
        trialEndsAt = new Date(now.getTime() + TRIAL_DAYS() * DAY);
        periodEnd = trialEndsAt;
        await TrialLedger.updateOne(
          { locationId },
          { $setOnInsert: { locationId, companyId: companyId || null, firstTrialGrantedAt: now, trialDurationDays: TRIAL_DAYS(), planIdAtTrial: planId || null } },
          { upsert: true }
        ).catch((e) => logger.warn('trial ledger write failed', { locationId, message: e.message }));
        logger.info('🎁 Trial granted', { locationId, trialEndsAt });
      }
    }
    if (!resolved) resolved = 'active';

    const filter = locationId ? { locationId } : { companyId };
    const existing = await Subscription.findOne(filter);
    if (!periodEnd) periodEnd = existing?.currentPeriodEnd > now ? existing.currentPeriodEnd : addOneMonth(now);
    return Subscription.findOneAndUpdate(
      filter,
      {
        locationId, companyId, appId, planId,
        planName: resolved === 'trialing' ? `${p.name} (Trial)` : p.name,
        priceUsd: p.priceUsd,
        status: resolved,
        currentPeriodStart: existing?.currentPeriodStart || now,
        currentPeriodEnd: periodEnd,
        trialEndsAt,
        canceledAt: null,
        ...(raw ? { rawWebhookData: raw } : {})
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  async setStatus({ locationId, companyId }, status, raw) {
    if (!database.isConnected()) return null;
    const update = { status, ...(raw ? { rawWebhookData: raw } : {}) };
    if (status === 'canceled') update.canceledAt = new Date();
    if (locationId) return Subscription.findOneAndUpdate({ locationId }, update, { new: true });
    return Subscription.updateMany({ companyId }, update); // agency-level event covers all its sub-accounts
  }

  async getStatus(locationId) {
    const p = defaultPlan();
    if (!database.isConnected()) return { entitled: !isRequired(), required: isRequired(), status: 'unknown', plan: p };
    let sub = await Subscription.findOne({ locationId });
    if (!sub) return { entitled: !isRequired(), required: isRequired(), status: 'none', plan: p };
    sub = await maybeConvertExpiredTrial(sub);
    let trialDaysLeft = null;
    if (sub.status === 'trialing' && sub.currentPeriodEnd) trialDaysLeft = Math.max(0, Math.ceil((new Date(sub.currentPeriodEnd).getTime() - Date.now()) / DAY));
    return {
      entitled: isRequired() ? sub.isEntitled() : true,
      required: isRequired(),
      status: sub.status,
      isTrial: sub.status === 'trialing',
      trialDaysLeft,
      plan: { name: clean(sub.planName) || p.name, priceUsd: sub.priceUsd || p.priceUsd },
      currentPeriodEnd: sub.currentPeriodEnd
    };
  }

  /** Plans for the subscribe screen and the Plan card in Settings, plus the two marketplace links. */
  async listPlans(locationId) {
    const current = await this.getStatus(locationId);
    let tiers = Object.entries(catalog()).map(([planId, p]) => ({ planId, ...p }));
    if (!tiers.length) tiers = [{ planId: null, ...defaultPlan() }];
    tiers.sort((a, b) => (a.priceUsd || 0) - (b.priceUsd || 0));
    const plans = tiers.map((p) => ({
      planId: p.planId, name: p.name, priceUsd: p.priceUsd,
      features: Array.isArray(p.features) ? p.features : FEATURES,
      isCurrent: current.status !== 'none' && clean(current.plan?.name) === p.name
    }));
    const [enrolUrl, upgradeUrl] = await Promise.all([buildUrl(locationId, 'enrol'), buildUrl(locationId, 'upgrade')]);
    const dataRetentionDays = Number(process.env.UNINSTALL_PURGE_DAYS || 7);
    return { plans, current: { name: current.plan?.name, status: current.status, isTrial: current.isTrial, trialDaysLeft: current.trialDaysLeft, entitled: current.entitled }, enrolUrl, upgradeUrl, trialDays: TRIAL_DAYS(), dataRetentionDays };
  }

  async ensureEntitled(locationId) {
    if (!isRequired()) return;
    const s = await this.getStatus(locationId);
    if (!s.entitled) {
      const err = new Error('StudioPass needs an active plan for this sub-account.');
      err.status = 402;
      err.code = 'SUBSCRIPTION_REQUIRED';
      throw err;
    }
  }
}

module.exports = new SubscriptionService();
