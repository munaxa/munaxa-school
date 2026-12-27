// e2e runs are always NODE_ENV=test, regardless of the developer's .env: this disables the
// per-IP throttler (rate limiting has its own assertions) and keeps prod-only guards inert.
process.env.NODE_ENV = 'test';
// Planned announcements: the tests run the once-a-minute check themselves (worker.tick()).
process.env.ANNOUNCEMENT_SCHEDULER = '0';
process.env.BUS_SKIP_REMINDERS = '0';
// Absence alerts: the tests run the due check themselves (worker.tick()).
process.env.ABSENCE_ALERT_SCHEDULER = '0';
