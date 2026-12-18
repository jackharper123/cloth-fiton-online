# Use Cloth Fiton Online with your AI coding agent

You can ask an AI coding agent to download the project, run the editor, explain the code or help implement a change. Use an agent that can work with a local terminal and files, or provide the repository to an agent's development environment. For local tools, open a folder where the agent may create the checkout.

For cloning and development, use Git and Node.js 24 with npm. Running the editor requires no payment, GitHub account, CLO installation, API key or backend. GitHub authentication is needed only when you publish changes to a repository that requires your account.

## Get the editor running

Copy this prompt into your agent.

```text
Get this open-source project running locally for me.
https://github.com/jackharper123/cloth-fiton-online

Clone it into a suitable project folder, or reuse an existing checkout without
overwriting my changes. Read README.md and AGENTS.md before doing the work.
Check Git, Node.js 24 and npm, run npm ci, then start npm run dev.
Open the actual local URL printed by Vite and verify the garment editor loads.
Explain how I can select clothes, change measurements and import a garment.
Keep my garment files and measurements local. Do not publish anything or create
cloud resources as part of this local setup.
```

The commands the agent will use are available directly as well.

```sh
git clone https://github.com/jackharper123/cloth-fiton-online.git
cd cloth-fiton-online
npm ci
npm run dev
```

Use the URL printed by Vite. The port can change when another program already uses the default. Keep the development server running while using the editor. Stop its terminal process with Ctrl+C when finished.

## Try a garment with the agent's help

Once the editor is running, choose a body type, enter measurements, and select a complete top/bottom or one-piece outfit. Use **Import garment** to select compatible CLO ZPRJ/ZPAC files or OBJ, GLB, glTF and ZIP exports. The bundled **Free CLO projects** are useful first examples. The [import guide](CLO_IMPORT.md) explains supported files and limitations.

Give your agent a specific file path when you want help with one of your own garments. The following prompt keeps the reproduction local.

```text
Help me diagnose the garment file I provide in this local project.
Read AGENTS.md and docs/CLO_IMPORT.md first. Use only the file path I identify.
Check the detected format, units, outfit slot, placement and import warnings.
Try the existing controls before changing the implementation.
If a code fix is needed, explain the cause, make a focused fix and run the
relevant import/contact tests and a hosted build.
Do not upload my garment, add it to Git or publish screenshots of it.
Report remaining compatibility or performance limitations accurately.
```

Imported files live in browser memory and must be selected again after reloading. **Save model** preserves body and built-in wardrobe choices in that browser. It does not save an imported CLO file into the repository.

## Ask the agent to implement a change

Start by describing the behavior you want and how to tell that it works. For example, ask it to improve an import error message, make a control easier to use on mobile, or investigate a reproducible slow garment.

```text
Work on Cloth Fiton Online in this checkout. Read README.md, AGENTS.md and the
relevant docs first. I will describe the change I want and its acceptance criteria.
Inspect the existing implementation and preserve unrelated work.
Use a feature branch and make the smallest coherent change that achieves the goal.
Keep asset URLs compatible with GitHub Pages and preserve garment privacy,
license notices, complete outfits, CPU fallback and import validation.
Verify the affected behavior with appropriate checks and report the results.
Do not publish, merge or deploy until I have asked you to do so.
```

For documentation-only changes, check links and run `git diff --check` and `npm run check`. For application changes, use the following checks.

```sh
npm run check
npm test
npm run build:pages
```

`npm run build` creates the local production build. `npm run build:pages` builds for the upstream GitHub Pages project path. The scripts include the necessary asset license notices. A successful build does not replace checking the affected browser behavior. Report whether any physical Android AR testing was possible.

## Find the relevant code

Read the [root agent instructions](../AGENTS.md#code-map) for a map of editor, import, simulation, animation and AR entry points. Follow the existing [simulation notes](CLO_IMPORT.md#solver-implementation) and [GPU notes](LIVE_GPU.md) when investigating physics or performance. Use the source and observed results to establish what a particular garment can do.

The current browser solver approximates body shapes, materials and collision handling. Arbitrary flat patterns and every CLO project are not supported. Original procedural animations are included in the public source. Raw Mixamo clips are excluded.

## Contribute your work

Running the project needs only a public clone. To send changes upstream without write access, fork the repository into your own GitHub account. Ask your agent to use a feature branch in that fork and open a draft pull request to `jackharper123/cloth-fiton-online` on `main` when you are ready to share it.

Maintainers with repository write access can push a feature branch directly to the upstream repository. Protected `main` accepts changes through pull requests with passing **Checks**. Force pushes to `main` and deletion of `main` are blocked. Review changes made by the agent before merging, including dependency changes and any new assets.

Read [CONTRIBUTING.md](../CONTRIBUTING.md) for the contribution workflow, [SECURITY.md](../SECURITY.md) for private vulnerability reports, and [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) for the asset terms. Never publish private garments or credentials in an issue or pull request.

## Publish your own fork

If you want your fork to have its own live editor, ask the agent to update `package.json`, the Pages base path in `vite.config.ts`, the canonical and social URLs in `index.html`, and the URLs in `public/sitemap.xml` and `public/robots.txt`. Update repository links and ownership references in the documentation and `.github/CODEOWNERS` for your account.

In your fork's GitHub **Settings → Pages**, choose **GitHub Actions** as the source. The existing workflow tests and deploys successful `main` builds. Repository rules are settings on GitHub and are not installed just by cloning `.github/main-rules.json`. Import or recreate the rules in your own repository if you want the same protections. Keep the code license and third-party notices when sharing your version.
