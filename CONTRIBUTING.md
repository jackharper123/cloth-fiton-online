# Contributing to Cloth Fiton Online

Bug reports, reproducible CLO import examples, performance improvements and documentation fixes are welcome.

If you use an AI coding agent, start with [the setup and contribution guide](docs/AI_AGENTS.md) and ask it to read [AGENTS.md](AGENTS.md). Review its changes and verification results before opening a pull request.

Use Node.js 24 and run the following from the repository root.

```sh
npm ci
npm run check
npm test
npm run build:pages
```

Create a branch from `main`, make a focused change and open a pull request. Describe the problem, resulting behavior and checks you ran. The protected `main` branch requires a pull request and the `Checks` workflow job to pass. Force pushes and branch deletion are blocked. A sole maintainer can merge a passing pull request without needing a second maintainer's approval.

For visual changes, include a screenshot without personal information. For simulation changes, test both body forms and report the garment, measurements, motion, device and observed frame rate. Keep current solver limitations clear.

Share a garment example only when you have permission to publish it. Include its author, source, license and modifications. Preserve the CC BY-SA terms of the bundled CLO examples. Do not include raw Mixamo files, personal designs, credentials, downloaded source archives, caches or build output.

Application contributions are offered under the [MIT license](LICENSE). Third-party assets retain their licenses. Report sensitive security issues using [the security policy](SECURITY.md).
