# Health page

The public page in `health/` shows invented sample data; no real person's readings are published. Invited people can also sign in to see their own (see `../supabase/`).

- `sample_data.py` makes the sample. GitHub Actions runs it hourly and replaces the single commit on the `health-data` branch.
- `advice.py` holds the fixed advice rules.
- `preview_health.py` shows your own Google Health data in the same page, on your computer only. It uploads and saves nothing.
- `fetch_health.py` reads the Google Health API for that preview.
- Tests: `python -m unittest` in this folder.
