-- New AdMob app "Foundback" (Dec 2026): drop ad unit IDs saved from the old AdMob app so the
-- new defaults (banner 9329546636, interstitial 2133582896) apply. Other values are kept.
DELETE FROM app_settings WHERE key = 'admob_banner_id' AND value::text LIKE '%3570486329%';
DELETE FROM app_settings WHERE key = 'admob_interstitial_id' AND value::text LIKE '%8971307616%';
