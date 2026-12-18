# Security policy

Security fixes target the latest commit on `main`.

Use the repository's **Security → Report a vulnerability** feature when available. Do not post credentials, private garments or exploit details in a public issue. If private reporting is unavailable, open an issue requesting a private contact method without including sensitive details.

Imported garments and body measurements are processed in the browser. GitHub Pages still receives ordinary hosting requests. Browser storage and imported files are not an authentication or encryption mechanism.

The application validates local import paths, rejects external garment resources, and limits archive and mesh sizes. Treat file importers as a security boundary when modifying them. Keep dependency versions and import validation tests up to date.

The CI workflow uses read-only repository permissions. Only its deployment job can publish GitHub Pages. Pull requests do not deploy, and contributor jobs receive no custom repository secrets.
