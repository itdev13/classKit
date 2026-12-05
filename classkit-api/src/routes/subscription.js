const express = require('express');
const { requireAuth, wrap } = require('../middleware/auth');
const subscriptionService = require('../services/subscriptionService');

const router = express.Router();
router.use(requireAuth);

/** GET /api/subscription/status: plan, status and trial days for this sub-account. */
router.get('/status', wrap(async (req, res) => {
  res.json({ success: true, ...(await subscriptionService.getStatus(req.auth.locationId)) });
}));

/** GET /api/subscription/plans: plans for the subscribe screen, plus the subscribe and manage-billing links. */
router.get('/plans', wrap(async (req, res) => {
  res.json({ success: true, ...(await subscriptionService.listPlans(req.auth.locationId)) });
}));

module.exports = router;
