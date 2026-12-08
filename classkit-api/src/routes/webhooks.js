const express = require('express');
const subscriptionService = require('../services/subscriptionService');
const router = express.Router();
const Installation = require('../models/Installation');
const OAuthToken = require('../models/OAuthToken');
const Workspace = require('../models/Workspace');
const CompanyLocation = require('../models/CompanyLocation');
const bookingService = require('../services/bookingService');
const orderService = require('../services/orderService');
const database = require('../config/database');
const logger = require('../utils/logger');
const { webhookSignatureGuard } = require('../utils/webhookSignature');

/**
 * Single webhook URL for everything GHL sends ClassKit: POST /api/webhooks/ghl
 *   App lifecycle: INSTALL / UNINSTALL / UPDATE / PLAN_CHANGE / APP_PAYMENT_STATUS
 *   Appointments:  AppointmentCreate / AppointmentUpdate / AppointmentDelete
 *   Payments:      OrderCreate / OrderStatusUpdate / InvoicePaid
 * Always answers 200 for event errors so GHL doesn't retry-storm; idempotency makes retries safe anyway.
 */
router.use(webhookSignatureGuard);

const APPOINTMENT = ['AppointmentCreate', 'AppointmentUpdate', 'AppointmentDelete'];
const PAYMENT = ['OrderCreate', 'OrderStatusUpdate', 'InvoicePaid'];

router.post('/ghl', async (req, res) => {
  const data = req.body || {};
  const type = data.type;
  const companyId = (data.companyId || '').trim() || null;
  const locationId = (data.locationId || '').trim() || null;
  logger.info('📥 Webhook', { type, locationId });
  if (String(process.env.LOG_WEBHOOK_PAYLOADS || '').toLowerCase() === 'true') {
    logger.info('📦 Webhook payload', { type, payload: JSON.stringify(data).slice(0, 4000) });
  }
  if (!type) return res.status(400).json({ success: false, error: 'Missing type' });
  if (!database.isConnected()) return res.status(200).json({ success: true, persisted: false });

  try {
    if (APPOINTMENT.includes(type)) {
      if (!locationId) return res.json({ success: true, ignored: 'no_location' });
      const result = await bookingService.handleAppointmentEvent(locationId, type, data);
      return res.json({ success: true, type, ...summarize(result) });
    }
    if (PAYMENT.includes(type)) {
      if (!locationId) return res.json({ success: true, ignored: 'no_location' });
      const result = await orderService.handlePaid(locationId, type, data);
      return res.json({ success: true, type, ...result });
    }

    switch (type) {
      case 'INSTALL': {
        await Installation.findOneAndUpdate(
          locationId ? { appId: data.appId, locationId } : { appId: data.appId, companyId, locationId: null },
          {
            appId: data.appId, companyId, locationId, userId: data.userId, companyName: data.companyName, planId: data.planId,
            versionId: data.versionId || null, trial: data.trial || {},
            // The agency's own (white-label) domain, so subscribe / billing links open there.
            isWhitelabelCompany: !!data.isWhitelabelCompany,
            whitelabelDetails: { domain: data.whitelabelDetails?.domain || null, logoUrl: data.whitelabelDetails?.logoUrl || null },
            status: 'active', installedAt: new Date(), rawWebhookData: data
          },
          { upsert: true, new: true }
        );
        if (locationId) await subscriptionService.activate({ locationId, companyId, appId: data.appId, planId: data.planId, raw: data });
        if (locationId) {
          await Workspace.findOneAndUpdate(
            { locationId },
            { $setOnInsert: { locationId, installerUserId: data.userId || null }, $set: { companyId, active: true } },
            { upsert: true, setDefaultsOnInsert: true }
          );
          // Agency installs: GHL sends one INSTALL per sub-account the agency enables (now or later).
          // Record the link so this sub-account can mint its token from the agency's company token.
          if (companyId) {
            await CompanyLocation.updateOne({ companyId }, { $addToSet: { locationIds: locationId } }, { upsert: true });
          }
        }
        break;
      }
      case 'UNINSTALL': {
        await Installation.findOneAndUpdate(
          locationId ? { appId: data.appId, locationId } : { appId: data.appId, companyId, locationId: null },
          { status: 'uninstalled', uninstalledAt: new Date(), uninstallReason: data.reason || null }
        );
        await OAuthToken.deleteMany(locationId ? { locationId } : { companyId });
        await subscriptionService.setStatus({ locationId, companyId }, 'canceled', data);
        // Keep everything for UNINSTALL_PURGE_DAYS (7) so a reinstall restores the studio; jobs/uninstallCleanup deletes it after that.
        await Workspace.updateMany(locationId ? { locationId } : { companyId }, { $set: { active: false } });
        break;
      }
      case 'UPDATE':
      case 'APP_UPDATE': {
        await Installation.updateMany(
          locationId ? { locationId, status: 'active' } : { companyId, status: 'active' },
          { $set: { versionId: data.versionId || data.version || null, ...(data.planId ? { planId: data.planId } : {}) } }
        );
        // With a real plan and no live subscription: trial if never used, otherwise active (same rule as INSTALL).
        if (locationId && data.planId) {
          const cur = await subscriptionService.getStatus(locationId);
          if (!['active', 'trialing'].includes(cur.status)) {
            await subscriptionService.activate({ locationId, companyId, appId: data.appId, planId: data.planId, raw: data });
          }
        }
        break;
      }
      case 'PLAN_CHANGE': {
        const planId = data.newPlanId || data.planId || null;
        await subscriptionService.activate({ locationId, companyId, appId: data.appId, planId, status: 'active', raw: data });
        logger.info('🔁 Plan changed', { locationId, companyId, planId, previous: data.currentPlanId || data.oldPlanId || null });
        break;
      }
      // Recurring payment result from the marketplace's dunning: FAILED locks the app, COMPLETE restores it.
      case 'APP_PAYMENT_STATUS': {
        const s = String(data.newStatus || '').toUpperCase();
        const target = s === 'FAILED' ? 'past_due' : s === 'COMPLETE' ? 'active' : null;
        if (target && (locationId || companyId)) await subscriptionService.setStatus({ locationId, companyId }, target, data);
        else logger.warn('APP_PAYMENT_STATUS with unmapped status', { newStatus: s, locationId, companyId });
        break;
      }
      default:
        return res.json({ success: true, ignored: type });
    }
    return res.json({ success: true, type });
  } catch (err) {
    logger.error('Webhook processing error', { type, message: err.message, stack: err.stack });
    return res.status(200).json({ success: false, error: err.message });
  }
});

function summarize(r = {}) {
  const { booking, member, ...rest } = r;
  return { ...rest, bookingStatus: booking?.status };
}

module.exports = router;
