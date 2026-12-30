---
'create-flexicms-app': patch
---

Show a dedicated progress spinner while `create-flexicms-app` installs dependencies. Previously the version-resolution spinner was reused without a message during installation; with `--no-deps` the CLI now reports with an info message instead of a dead spinner.
