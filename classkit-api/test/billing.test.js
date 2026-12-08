/* Subscription lifecycle: trial on first install, lockout without a plan, payment failure and recovery. */
process.env.GHL_MOCK = 'true';
process.env.ALLOW_DEV_LOGIN = 'true';
process.env.JWT_SECRET = 'test-secret';
process.env.LOG_LEVEL = 'error';
process.env.SUBSCRIPTION_REQUIRED = 'true';
process.env.TRIAL_DAYS = '3';
process.env.GHL_APP_ID = 'app_test';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const database = require('../src/config/database');
const { createApp } = require('../src/app');
const Subscription = require('../src/models/Subscription');

let server; let base;
async function call(method, path, body, token) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}
const hook = (body) => call('POST', '/api/webhooks/ghl', { appId: 'app_test', ...body });
const login = async (locationId) => (await call('POST', '/api/auth/verify', { locationId })).body;

test.before(async () => {
  await database.connect(process.env.MONGODB_BILLING_TEST_URI || 'mongodb://localhost:27017/classkit_billing_test');
  await mongoose.connection.db.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server?.close();
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});

test('no plan: verify works but the app is locked with 402', async () => {
  const v = await login('loc_none');
  assert.equal(v.subscription.entitled, false);
  assert.equal(v.subscription.status, 'none');
  const r = await call('GET', '/api/packages', null, v.token);
  assert.equal(r.status, 402);
  assert.equal(r.body.code, 'SUBSCRIPTION_REQUIRED');
  const plans = await call('GET', '/api/subscription/plans', null, v.token);
  assert.equal(plans.status, 200);
  assert.equal(plans.body.plans[0].priceUsd, 89);
});

test('first install gets a trial; reinstall does not', async () => {
  await hook({ type: 'INSTALL', locationId: 'loc_a', companyId: 'co_1', planId: 'plan_89', versionId: 'v1', whitelabelDetails: { domain: 'app.myagency.com' } });
  let v = await login('loc_a');
  assert.equal(v.subscription.status, 'trialing');
  assert.equal(v.subscription.trialDaysLeft, 3);
  assert.equal((await call('GET', '/api/packages', null, v.token)).status, 200);

  const plans = (await call('GET', '/api/subscription/plans', null, v.token)).body;
  assert.equal(plans.enrolUrl, 'https://app.myagency.com/v2/location/loc_a/integration/app_test/versions/v1?view=subAccount');
  assert.match(plans.upgradeUrl, /app\.myagency\.com\/.*upgrade-plans/);

  await hook({ type: 'UNINSTALL', locationId: 'loc_a', companyId: 'co_1' });
  v = await login('loc_a');
  assert.equal(v.subscription.status, 'canceled');
  assert.equal((await call('GET', '/api/packages', null, v.token)).status, 402);

  await hook({ type: 'INSTALL', locationId: 'loc_a', companyId: 'co_1', planId: 'plan_89' });
  v = await login('loc_a');
  assert.equal(v.subscription.status, 'active', 'second install is paid straight away, no new trial');
});

test('payment failure locks the app; payment success restores it', async () => {
  await hook({ type: 'INSTALL', locationId: 'loc_b', companyId: 'co_1', planId: 'plan_89' });
  const { token } = await login('loc_b');
  await hook({ type: 'APP_PAYMENT_STATUS', locationId: 'loc_b', companyId: 'co_1', newStatus: 'FAILED' });
  assert.equal((await call('GET', '/api/members', null, token)).status, 402);
  await hook({ type: 'APP_PAYMENT_STATUS', locationId: 'loc_b', companyId: 'co_1', newStatus: 'COMPLETE' });
  assert.equal((await call('GET', '/api/members', null, token)).status, 200);
});

test('expired trial converts to active', async () => {
  await hook({ type: 'INSTALL', locationId: 'loc_c', planId: 'plan_89' });
  const old = new Date(Date.now() - 10 * 24 * 3600e3);
  await Subscription.updateOne({ locationId: 'loc_c' }, { trialEndsAt: old, currentPeriodEnd: old });
  const v = await login('loc_c');
  assert.equal(v.subscription.status, 'active');
  assert.equal(v.subscription.entitled, true);
});

test('trial becomes paid as soon as it ends; uninstall during the trial cancels it', async () => {
  await hook({ type: 'INSTALL', locationId: 'loc_t', planId: 'plan_299' });
  const justEnded = new Date(Date.now() - 60e3);
  await Subscription.updateOne({ locationId: 'loc_t' }, { trialEndsAt: justEnded, currentPeriodEnd: justEnded });
  assert.equal((await login('loc_t')).subscription.status, 'active', 'paid right after 3 days, no extra wait');

  await hook({ type: 'INSTALL', locationId: 'loc_u', planId: 'plan_299' });
  await hook({ type: 'UNINSTALL', locationId: 'loc_u' });
  assert.equal((await login('loc_u')).subscription.entitled, false);
});

test('UPDATE with a plan: trial if never used, active if it was', async () => {
  // Installed before pricing existed: no subscription, no trial used yet.
  await hook({ type: 'UPDATE', locationId: 'loc_new', planId: 'plan_299', versionId: 'v2' });
  assert.equal((await login('loc_new')).subscription.status, 'trialing');

  // Trial used, then uninstalled; coming back via UPDATE re-subscribes without a new trial.
  await hook({ type: 'INSTALL', locationId: 'loc_back', planId: 'plan_299' });
  await hook({ type: 'UNINSTALL', locationId: 'loc_back' });
  await hook({ type: 'UPDATE', locationId: 'loc_back', planId: 'plan_299', versionId: 'v2' });
  assert.equal((await login('loc_back')).subscription.status, 'active');

  // A plain version update never touches a live trial.
  await hook({ type: 'UPDATE', locationId: 'loc_new', planId: 'plan_299', versionId: 'v3' });
  assert.equal((await login('loc_new')).subscription.status, 'trialing');
});

test('public pages and webhooks keep working without a plan', async () => {
  const r = await call('GET', '/api/public/schedule/does-not-exist');
  assert.notEqual(r.status, 402);
  const w = await hook({ type: 'AppointmentCreate', locationId: 'loc_none', appointment: { id: 'x', calendarId: 'c', contactId: 'k', startTime: new Date().toISOString() } });
  assert.equal(w.status, 200);
});

test('uninstall keeps data for 7 days, then deletes it; reinstalling in time keeps it', async () => {
  const cleanup = require('../src/jobs/uninstallCleanup');
  const Installation = require('../src/models/Installation');
  const Workspace = require('../src/models/Workspace');
  const Package = require('../src/models/Package');
  const TrialLedger = require('../src/models/TrialLedger');
  const eightDaysAgo = new Date(Date.now() - 8 * 24 * 3600e3);

  for (const loc of ['loc_gone', 'loc_back']) {
    await hook({ type: 'INSTALL', locationId: loc, planId: 'plan_89' });
    const { token } = await login(loc);
    await call('POST', '/api/packages', { name: 'Pack', kind: 'pack', credits: 5, validityDays: 30 }, token);
    await hook({ type: 'UNINSTALL', locationId: loc });
  }

  // Day 1 after uninstall: nothing is deleted.
  await cleanup.tick();
  assert.equal(await Package.countDocuments({ locationId: 'loc_gone' }), 1);

  // loc_back reinstalls, then both uninstalls are backdated past the window.
  await hook({ type: 'INSTALL', locationId: 'loc_back', planId: 'plan_89' });
  await Installation.updateMany({ locationId: { $in: ['loc_gone', 'loc_back'] } }, { $set: { uninstalledAt: eightDaysAgo } });
  await cleanup.tick();

  assert.equal(await Package.countDocuments({ locationId: 'loc_gone' }), 0, 'deleted after 7 days');
  assert.equal(await Workspace.countDocuments({ locationId: 'loc_gone' }), 0);
  assert.equal(await Subscription.countDocuments({ locationId: 'loc_gone' }), 0);
  assert.equal(await TrialLedger.countDocuments({ locationId: 'loc_gone' }), 1, 'trial record is kept');
  assert.equal(await Package.countDocuments({ locationId: 'loc_back' }), 1, 'reinstalled studio keeps its data');

  const plans = (await call('GET', '/api/subscription/plans', null, (await login('loc_back')).token)).body;
  assert.equal(plans.dataRetentionDays, 7);
});
