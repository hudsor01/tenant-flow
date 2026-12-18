-- Rollback of 20261218200000_schedule_rent_late_alerts.sql: production as it
-- was before it, with neither late-rent job scheduled (D-32). The alerts the
-- queue wrote, their rent_late notifications and any email the drain sent
-- stay. Rolling back phase 66.5 further: run this first, as
-- 20261215015320_rent_late_alerts.sql's rollback drops the two functions
-- these jobs call; then 20261218170056_rent_late_overflow_guard.rollback.sql,
-- which names the rest.

select cron.unschedule('queue-rent-late-alerts');
select cron.unschedule('send-rent-late-alerts-drain');
