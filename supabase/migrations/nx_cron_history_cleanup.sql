-- Cron-Verlauf begrenzen: pg_cron schreibt pro Lauf eine Zeile (ca. 4.300 am Tag) und löscht nie.
-- Nach dem Datenbank-Ausfall am 14.12.2026 eingeführt, um die kleine Free-Datenbank schlank zu halten.
select cron.schedule('nx-cron-history-cleanup', '29 4 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '14 days'$$);
