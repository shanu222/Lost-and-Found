-- Child-safety reports (Google Play child safety standards): a dedicated reason,
-- reviewed first and escalated to the admins by email.
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_reason_check;
ALTER TABLE reports ADD CONSTRAINT reports_reason_check
  CHECK (reason IN ('child_safety','scam','fake_claim','abusive','wrong_category','other'));
