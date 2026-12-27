# Health page sync

Runs hourly in GitHub Actions (`.github/workflows/health.yml`), reads the Google Health API and replaces the single commit on the `health-data` branch. The page in `health/` reads that file.

- `fetch_health.py` reads the metrics. It skips a data type Google refuses and stops on any other error, so the last good data stays up.
- `advice.py` holds the fixed advice rules.
- `setup_health.py` is the one-time Google sign-in, with a local preview before anything is published.
- Tests: `python -m unittest` in this folder.

Clock times, such as bedtimes, are never published.
