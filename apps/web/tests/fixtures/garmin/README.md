# Garmin fixtures

The files in `2026-05-10/` are **synthetic**. They keep the shape of the payloads returned by
`python-garminconnect` so the normalizers and the ingest round-trip can be tested end to end, but
every identifier and every measurement was generated; none of it describes a real person.

`body.json` is the ingest request built from the nine per-type files, and `manifest.json` lists
their SHA-256 hashes. If you change a payload file, update both.
