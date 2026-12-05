const mongoose = require('mongoose');

/**
 * One row per sub-account that has EVER had a free trial. Checked on every INSTALL so a trial can't be
 * claimed twice (install → trial → uninstall → reinstall). Never delete these rows on uninstall.
 */
const trialLedgerSchema = new mongoose.Schema(
  {
    locationId: { type: String, required: true, unique: true, index: true },
    companyId: { type: String, default: null },
    firstTrialGrantedAt: { type: Date, default: Date.now },
    trialDurationDays: { type: Number, default: 3 },
    planIdAtTrial: { type: String, default: null }
  },
  { timestamps: true }
);

module.exports = mongoose.model('TrialLedger', trialLedgerSchema);
