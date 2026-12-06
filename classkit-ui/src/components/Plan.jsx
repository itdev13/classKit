import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { Icon, Spinner } from './ui.jsx';

const usd = (n) => `$${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
// Shown price, fixed in the UI for now (the marketplace plan is $299/month).
const PLAN_PRICE = 299;
const open = (url) => { if (url) window.open(url, '_blank', 'noopener'); };
// The sub-account's Installed Apps page (plan, payment method, uninstall), on the same (white-label) host
// as the upgrade link: .../v2/location/{id}/integration?selectedTab=installedApps
const manageUrl = (data) => {
  const src = data?.upgradeUrl || data?.enrolUrl || '';
  const m = src.match(/^(https:\/\/[^/]+\/v2\/location\/[^/]+\/integration)/);
  return m ? `${m[1]}?selectedTab=installedApps` : src;
};

const GATE_COPY = {
  none: ['Start your StudioPass plan', 'Subscribe to start selling packs, taking credits and running check-in for this studio.'],
  past_due: ['Your last payment didn’t go through', 'Update the payment method for StudioPass, then click “Check again”. Members’ credits and history are safe.'],
  canceled: ['Your StudioPass plan has ended', 'Subscribe again to pick up where you left off. After uninstalling, your studio’s data is kept for 7 days, then permanently deleted.'],
  inactive: ['Your StudioPass plan isn’t active', 'Subscribe to keep using StudioPass. Members’ credits and history are safe.']
};

/**
 * Full-screen subscribe screen, shown when the sub-account has no active plan (HelmDesk's enrol gate).
 * Subscribing happens on the marketplace page; "I’ve subscribed" re-checks and lets them in.
 */
export function SubscribeGate({ status, isAdmin, onRetry, notify }) {
  const [data, setData] = useState(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => { api.plans().then(setData).catch((e) => notify?.(e.message, true)); }, [notify]);

  const [title, text] = GATE_COPY[status] || GATE_COPY.inactive;
  const plan = data?.plans?.[0];
  // A failed payment is fixed from Installed Apps (it opens "Update payment method"); everything else is a (re)subscribe.
  const url = status === 'past_due' ? manageUrl(data) : data?.enrolUrl || data?.upgradeUrl;
  const retry = async () => { setChecking(true); try { await onRetry(); } finally { setChecking(false); } };

  return (
    <div className="center-screen gate">
      <div className="gate-inner">
        <img src="/icon.svg" alt="" width="56" height="56" />
        <h1>{title}</h1>
        <p className="muted">{text}</p>

        {!data ? <Spinner /> : plan && (
          <div className="card plan-card">
            <div className="plan-head">
              <div><span className="small muted">Monthly plan</span><h2>{plan.name}</h2></div>
              <div className="plan-price"><b>{usd(PLAN_PRICE)}</b><span>/month per sub-account</span></div>
            </div>
            <ul className="ticks">{plan.features.map((f) => <li key={f}>{f}</li>)}</ul>
            {isAdmin ? (
              <button className="btn primary block" onClick={() => (url ? open(url) : notify?.('Open App Marketplace → Installed Apps in your sub-account.', false))}>
                {status === 'past_due' ? 'Update payment' : status === 'none' && data.trialDays ? `Subscribe · ${data.trialDays}-day free trial` : 'Subscribe'}
              </button>
            ) : (
              <p className="gate-note"><Icon name="alert" size={15} /> {status === 'past_due' ? 'Ask a sub-account admin to update the payment method for StudioPass.' : 'Ask a sub-account admin to subscribe. You’ll get in as soon as they do.'}</p>
            )}
          </div>
        )}

        <div className="gate-foot">
          <span className="muted small">Already subscribed?</span>
          <button className="btn ghost sm" disabled={checking} onClick={retry}><Icon name="refresh" size={14} /> {checking ? 'Checking…' : 'Check again'}</button>
        </div>
      </div>
    </div>
  );
}

/** Small header pill during the free trial. */
export function TrialPill({ subscription }) {
  if (!subscription?.isTrial) return null;
  const d = subscription.trialDaysLeft;
  return (
    <span className="trial-pill" title="Billing starts automatically when the trial ends">
      <Icon name="clock" size={13} /> {d > 0 ? `Free trial · ${d} day${d === 1 ? '' : 's'} left` : 'Free trial ends today'}
    </span>
  );
}

const STATUS = {
  active: ['Active', 'good'], trialing: ['Free trial', 'accent'], past_due: ['Payment failed', 'crit'],
  canceled: ['Ended', 'muted'], inactive: ['Inactive', 'muted'], none: ['Not subscribed', 'muted']
};

/** Plan & billing panel for Settings (admins). */
export function PlanPanel({ notify }) {
  const [data, setData] = useState(null);
  useEffect(() => { api.plans().then(setData).catch((e) => notify?.(e.message, true)); }, [notify]);
  if (!data) return <Spinner />;
  const cur = data.current || {};
  const plan = data.plans?.find((p) => p.isCurrent) || data.plans?.[0];
  const [label, tone] = STATUS[cur.status] || STATUS.inactive;
  return (
    <div className="plan-panel">
      <div className="plan-row">
        <div>
          <div className="plan-name">{plan?.name} <span className={`badge ${tone}`}>{label}</span></div>
          <div className="muted small">
            {usd(PLAN_PRICE)} per month, billed through the marketplace.
            {cur.isTrial && typeof cur.trialDaysLeft === 'number' && <> Trial: <b>{cur.trialDaysLeft} day{cur.trialDaysLeft === 1 ? '' : 's'} left</b>. Billing starts automatically.</>}
          </div>
        </div>
        {/* Only when there's something to fix or set up: a failed payment, or a free trial (add a card before billing starts). */}
        {(cur.status === 'past_due' || cur.status === 'trialing') && (
          <button className="btn primary" onClick={() => { const u = manageUrl(data); return u ? open(u) : notify?.('Open App Marketplace → Installed Apps in your sub-account.', false); }}>
            <Icon name="link" size={14} /> Manage payment
          </button>
        )}
      </div>
      <div className="retention">
        <Icon name="alert" size={16} />
        <div>
          <b>If you uninstall StudioPass</b>
          <p>Your studio’s data (members, credits, packages, bookings, waitlists and history) is kept for <b>{data.dataRetentionDays || 7} days</b>. Reinstall within that time and everything is restored as it was. After {data.dataRetentionDays || 7} days it’s <b>permanently deleted</b> and can’t be recovered. Contacts, appointments and payments in your CRM are never touched.</p>
        </div>
      </div>
    </div>
  );
}
