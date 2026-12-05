const mongoose = require('mongoose');

/**
 * One subscription per sub-account (same model as HelmDesk). The marketplace collects the monthly fee;
 * this record mirrors whether the sub-account is entitled to use StudioPass.
 */
const subscriptionSchema = new mongoose.Schema(
  {
    locationId: { type: String, index: true },
    companyId: { type: String, index: true },
    appId: String,
    planId: { type: String, index: true }, // marketplace plan id from INSTALL / PLAN_CHANGE
    planName: { type: String, default: 'StudioPass' },
    priceUsd: { type: Number, default: 0 },
    // active / trialing => entitled. past_due / canceled / inactive => blocked.
    status: { type: String, enum: ['active', 'trialing', 'past_due', 'canceled', 'inactive'], default: 'inactive', index: true },
    currentPeriodStart: Date,
    currentPeriodEnd: Date,
    trialEndsAt: Date,
    canceledAt: Date,
    rawWebhookData: mongoose.Schema.Types.Mixed
  },
  { timestamps: true }
);

subscriptionSchema.methods.isEntitled = function isEntitled() {
  return this.status === 'active' || this.status === 'trialing';
};

module.exports = mongoose.model('Subscription', subscriptionSchema);
