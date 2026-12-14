# Reusable workflow snippets

Phase 0 keeps everything inline in `.github/workflows/ci.yml`. As more pipelines arrive (e.g. preview deploy, e2e nightly, gitleaks tuning) factor them out here.

Don't pre-build reusable workflows for jobs we don't have yet.
