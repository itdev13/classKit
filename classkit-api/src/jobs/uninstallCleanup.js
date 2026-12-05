const logger = require('../utils/logger');
const database = require('../config/database');
const Installation = require('../models/Installation');
const Workspace = require('../models/Workspace');
const Booking = require('../models/Booking');
const CreditLot = require('../models/CreditLot');
const LedgerEntry = require('../models/LedgerEntry');
const Member = require('../models/Member');
const Package = require('../models/Package');
const WaitlistEntry = require('../models/WaitlistEntry');
const WorkflowSubscription = require('../models/WorkflowSubscription');
const Subscription = require('../models/Subscription');
const OAuthToken = require('../models/OAuthToken');
const CompanyLocation = require('../models/CompanyLocation');

/**
 * Delete a studio's data 7 days after it uninstalls (same as HelmDesk).
 *
 * UNINSTALL keeps everything and records uninstalledAt, so reinstalling within the window restores the studio
 * exactly as it was (INSTALL flips the install back to active, which cancels the deletion). Once the window
 * passes, every StudioPass record for that sub-account is permanently deleted.
 *
 * Agency uninstalls (an Installation with no locationId) cover the agency's sub-accounts; a sub-account with
 * its own active install, or its own uninstall still inside the window, is skipped.
 *
 * TrialLedger is never deleted: it's the record that this sub-account already had its free trial.
 */
const PURGE_DAYS = () => Number(process.env.UNINSTALL_PURGE_DAYS || 7);
const INTERVAL_MS = Number(process.env.UNINSTALL_CLEANUP_INTERVAL_MS || 6 * 60 * 60 * 1000);
const cutoffDate = () => new Date(Date.now() - PURGE_DAYS() * 24 * 60 * 60 * 1000);

async function purgeLocation(locationId, companyId) {
  const q = { locationId };
  const results = await Promise.all([
    Booking.deleteMany(q), CreditLot.deleteMany(q), LedgerEntry.deleteMany(q), Member.deleteMany(q),
    Package.deleteMany(q), WaitlistEntry.deleteMany(q), WorkflowSubscription.deleteMany(q),
    Subscription.deleteMany(q), OAuthToken.deleteMany(q), Workspace.deleteMany(q)
  ]);
  await Installation.deleteMany({ locationId, status: 'uninstalled' });
  const names = ['bookings', 'creditLots', 'ledger', 'members', 'packages', 'waitlist', 'workflowSubs', 'subscriptions', 'tokens', 'workspaces'];
  const summary = Object.fromEntries(names.map((n, i) => [n, results[i].deletedCount]));
  logger.warn('🧹 Deleted uninstalled studio data', { locationId, companyId, ...summary });
  return summary;
}

async function purgeCompany(inst, cutoff) {
  const { companyId } = inst;
  const [wsIds, map] = await Promise.all([Workspace.distinct('locationId', { companyId }), CompanyLocation.findOne({ companyId }).lean()]);
  const locationIds = [...new Set([...(wsIds || []), ...(map?.locationIds || [])].filter(Boolean))];
  let skipped = 0;
  for (const locationId of locationIds) {
    const keep = await Installation.exists({ locationId, $or: [{ status: 'active' }, { status: 'uninstalled', uninstalledAt: { $gte: cutoff } }] });
    if (keep) { skipped++; continue; }
    await purgeLocation(locationId, companyId).catch((e) => { skipped++; logger.error('purge failed', { locationId, message: e.message }); });
  }
  await Subscription.deleteMany({ companyId, locationId: null });
  await OAuthToken.deleteMany({ companyId, locationId: null });
  if (!skipped) await CompanyLocation.deleteMany({ companyId });
  await Installation.deleteOne({ _id: inst._id });
}

async function tick() {
  if (!database.isConnected()) return { locations: 0, companies: 0 };
  const cutoff = cutoffDate();
  let locations = 0; let companies = 0;
  try {
    const due = await Installation.find({ status: 'uninstalled', uninstalledAt: { $lt: cutoff }, locationId: { $ne: null } }).select('locationId companyId').limit(100);
    for (const inst of due) {
      // A newer active install for the same sub-account means they came back: never delete.
      if (await Installation.exists({ locationId: inst.locationId, status: 'active' })) continue;
      await purgeLocation(inst.locationId, inst.companyId).then(() => { locations++; }).catch((e) => logger.error('purge failed', { locationId: inst.locationId, message: e.message }));
    }
  } catch (e) { logger.error('uninstall cleanup failed', { message: e.message }); }
  try {
    const due = await Installation.find({ status: 'uninstalled', uninstalledAt: { $lt: cutoff }, locationId: null, companyId: { $ne: null } }).select('companyId').limit(50);
    for (const inst of due) await purgeCompany(inst, cutoff).then(() => { companies++; }).catch((e) => logger.error('agency purge failed', { companyId: inst.companyId, message: e.message }));
  } catch (e) { logger.error('agency uninstall cleanup failed', { message: e.message }); }
  return { locations, companies };
}

let timer = null;
function start() {
  if (timer) return;
  logger.info(`🧹 Uninstall cleanup on (delete ${PURGE_DAYS()} days after uninstall, check every ${Math.round(INTERVAL_MS / 3600000)}h)`);
  timer = setInterval(tick, INTERVAL_MS);
  setTimeout(tick, 30000);
}
function stop() { if (timer) clearInterval(timer); timer = null; }

module.exports = { start, stop, tick, purgeLocation, PURGE_DAYS };
