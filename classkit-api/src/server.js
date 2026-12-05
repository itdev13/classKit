require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const logger = require('./utils/logger');
const database = require('./config/database');
const scheduler = require('./jobs/scheduler');
const uninstallCleanup = require('./jobs/uninstallCleanup');
const { createApp } = require('./app');

async function start() {
  const on = (k) => String(process.env[k] || '').toLowerCase() === 'true';
  const problems = [];
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) problems.push('JWT_SECRET must be set (32+ random chars)');
  if (process.env.NODE_ENV === 'production') {
    if (on('GHL_MOCK')) problems.push('GHL_MOCK must be false in production');
    if (on('ALLOW_DEV_LOGIN')) problems.push('ALLOW_DEV_LOGIN must be false in production');
  }
  if (!on('GHL_MOCK')) {
    for (const k of ['GHL_CLIENT_ID', 'GHL_CLIENT_SECRET', 'GHL_REDIRECT_URI', 'GHL_SSO_KEY']) if (!process.env[k]) problems.push(`${k} is not set`);
  }
  if (problems.length) {
    problems.forEach((p) => logger.error(`Config: ${p}`));
    process.exit(1);
  }
  // Kiosk, schedule and widget links are built from UI_BASE_URL: catch typos (a dead domain) at boot.
  if (!process.env.UI_BASE_URL) logger.warn('UI_BASE_URL not set — check-in screen/schedule/widget links will be broken');
  else {
    try {
      const host = new URL(process.env.UI_BASE_URL).hostname;
      require('dns').promises.lookup(host)
        .then(() => logger.info(`UI_BASE_URL ok (${host})`))
        .catch(() => logger.error(`UI_BASE_URL host "${host}" does not resolve — check for a typo; check-in screen/schedule links will not open`));
    } catch { logger.error(`UI_BASE_URL is not a valid URL: ${process.env.UI_BASE_URL}`); }
  }
  if (!process.env.GHL_WEBHOOK_ED25519_PUBLIC_KEY) logger.warn('GHL_WEBHOOK_ED25519_PUBLIC_KEY not set — webhook signatures are not verified');
  await database.connect();
  if (String(process.env.SCHEDULER_ENABLED ?? 'true').toLowerCase() !== 'false') { scheduler.start(); uninstallCleanup.start(); }
  const port = process.env.PORT || 3030;
  createApp().listen(port, () => {
    logger.info('='.repeat(44));
    logger.info(`🎟️  StudioPass API on :${port}${String(process.env.GHL_MOCK) === 'true' ? '  (GHL_MOCK on)' : ''}`);
    logger.info('='.repeat(44));
  });
}

start().catch((e) => { logger.error('Startup failed', { message: e.message }); process.exit(1); });
