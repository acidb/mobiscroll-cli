# Mobiscroll CLI — CLAUDE.md

## Project Overview

`@mobiscroll/cli` is a Node.js CLI tool that automates integrating the [Mobiscroll](https://mobiscroll.com/) UI component library into JavaScript projects. It handles npm authentication, package installation, and framework-specific configuration files.

**Main commands:**

- `mobiscroll config <type>` — installs Mobiscroll UI packages and configures the project (agents: `--yes --no-wait`)
- `mobiscroll login` / `logout` — browser sign-in (or `--password`), credentials in `.npmrc` / `.yarnrc.yml`; logout also cancels the token on the registry
- `mobiscroll ai-setup [type]` — the Mobiscroll MCP server in the project's editor configs and a note in AGENTS.md (also the last step of `config`; `--skip-ai-setup`)
- `mobiscroll start <type> [name]` — clones a Mobiscroll starter/demo project

**Supported framework types:** `angular`, `ionic`, `react`, `vue`, `jquery`, `javascript`

---

## Tech Stack

- **Runtime:** Node.js (plain JavaScript, no TypeScript, ES6 target)
- **CLI parsing:** `commander` ^2.19.0
- **Interactive prompts:** `inquirer` ^8.1.0
- **HTTP:** `axios` ^1.16.0 (registry and Mobiscroll API calls)
- **Terminal output:** `chalk` ^2.4.1, `figlet` ^1.2.1, `terminal-link` ^1.2.0
- **File utilities:** `ncp` ^2.0.0 (recursive copy), `js-yaml` ^4.1.0
- **Versioning:** `semver` ^6.3.0
- **Lint:** ESLint with `eslint:recommended`, no-console allowed

---

## Repository Layout

```
mobiscroll-cli/
├── mobiscroll.js              # Entry point — all command definitions, option handlers, checkUpdate
├── package.json
├── src/
│   ├── utils.js               # Core helpers: run(), installMobiscroll(), API calls, file I/O, package manager detection
│   ├── configAngular.js       # Angular-specific: app.module.ts, angular.json, SCSS, standalone components
│   ├── configIonic.js         # Ionic variants: Angular/React/Vue, lazy loading, CSS copy scripts
│   ├── configStylesheet.js    # React/Vue: adds the stylesheet import to the entry (or prints the line)
│   ├── configAiSetup.js       # AI setup: Mobiscroll MCP server in .mcp.json/.cursor/.vscode, AGENTS.md note
│   ├── frameworkSupport.js    # Minimum framework versions of Mobiscroll 5 and 6 (from the docs); config warns below them
│   ├── helperMessages.js      # Per-framework usage instructions printed after config
│   ├── help.js                # The --help screens (option rows come from the registered options)
│   ├── webLogin.js            # Browser sign-in (npm web login protocol on the registry), --no-wait, machine id
│   ├── token.js               # Reads the npm token from .npmrc / .yarnrc.yml (never prints it)
│   └── npm-login/             # Custom npm login (index.js, login.js, adduser.js); saveToken() for the browser sign-in
├── resources/                 # Template files copied into user projects
│   ├── angular/, ionic/, react/, vue/, javascript/, jquery/
│   └── ionic/scripts/copy-mobiscroll-css.js
├── scripts/
│   └── normalize-line-endings.js   # Converts CRLF → LF before publish
└── tests/
    └── integration/
        ├── test-install-commands.js  # 60+ scenario matrix for installMobiscroll()
        ├── test-version-resolution.js
        ├── test-web-login.js         # Browser sign-in, --no-wait, token reading, logout cancel
        ├── test-help.js              # Every --help screen lists every option and the agent example
        ├── test-stylesheet.js        # React/Vue/Next/Nuxt/JS temp projects: where the stylesheet goes
        ├── test-download.js          # A download in the project: config installs nothing from npm
        ├── test-framework-support.js # The minimum framework versions (v5, v6) and the warning
        ├── test-npx.js               # Run by npx: the npx form in the output, no global install; the real npx (network)
        ├── test-next-steps.js        # The next-steps block that ends config (done, left, use, docs, examples)
        └── test-ai-setup.js          # AI setup: editor MCP configs, the AGENTS.md note, mobiscroll ai-setup
```

---

## Development Workflow

```bash
# Install dependencies
npm install

# Run the CLI directly (development)
node mobiscroll.js config angular

# Install globally for end-to-end testing
npm install -g .
mobiscroll config angular

# Run integration tests
node tests/integration/test-install-commands.js
node tests/integration/test-version-resolution.js
node tests/integration/test-web-login.js
node tests/integration/test-help.js
node tests/integration/test-stylesheet.js
node tests/integration/test-next-steps.js
node tests/integration/test-ai-setup.js
node tests/integration/test-download.js
node tests/integration/test-framework-support.js
node tests/integration/test-npx.js

# The registry is the `mbscNpmUrl` const at the top of src/utils.js.
# To test against another registry (dev, or http://localhost:8081), change it there;
# it must be https://npm.mobiscroll.com in a release.

# Publish (normalizes line endings first via prepublish hook)
npm publish
```

Before publishing: bump the version in `package.json` and update `CHANGELOG.md`.

---

## Architecture & Key Patterns

### Command flow

1. `mobiscroll.js` parses flags with `commander`, sets module-level variables (`isTrial`, `isLite`, `useScss`, `proxyUrl`, etc.)
2. For `config`, it calls `utils.checkMbscNpmLogin()` to verify credentials, then calls the top-level `config()` function
3. `config()` dispatches to `configAngular()`, `configIonic()`, or (React/Vue) `configStylesheet.addStylesheet()` plus `helperMessages`; jQuery/JS only print `helperMessages`
4. Framework config functions call `utils.installMobiscroll()` to build and run the npm/yarn/pnpm install command, then modify project files
5. Every config flow ends in `finishConfig()` (`mobiscroll.js`): the trial status, the AI setup (`configStep()` in `src/configAiSetup.js`: asks in a terminal, runs with `--yes` / no terminal, skipped with `--skip-ai-setup` or `CI`), then the minimum-version warning (`frameworkSupport.checkProject()`, also a "Left" row), then `helperMessages.nextSteps()`. Config functions must call their callback on every path, also the manual ones, or the run ends without it. It's the same for a person and an agent: `isNonInteractive()` only tells whether the CLI may ask questions, not who reads the output.

### Key functions in `src/utils.js`

| Function                                                     | Purpose                                                         |
| ------------------------------------------------------------ | --------------------------------------------------------------- | ------------------------------- |
| `run(cmd, silent, returnOutput, ignoreError)`                | Wraps `child_process.exec` as a Promise                         |
| `installMobiscroll(settings, callback)`                      | Builds the full install command string, runs it                 |
| `checkMbscNpmLogin(...)`                                     | Signs in (browser, or `--password`) if needed, then checks the licence on the registry (Mobiscroll API as fallback) |
| `findDownloadedMobiscroll(dir, packageJson)`                | A `mobiscroll.*.min.js` file or a `file:` @mobiscroll dependency; `config` then installs nothing from npm |
| `findProjectFile(dir, options)`                              | The project scan (skips node_modules and build folders); also used by the stylesheet check |
| `findMonorepoRoot(dir)`                                      | Traverses up to 5 levels looking for workspace root             |
| `testPnpm(dir)` / `testYarn(dir)`                            | Detects package manager from lock files                         |
| `getMainAngularVersion(packageJson)`                         | Returns major Angular version from dependencies                 |
| `getSassLoader(packageJson)`                                 | Returns `{ syntax: '@import'                                    | '@use' }` based on sass version |
| `updateAuthTokenInYarnrc(dir, remove)`                       | Syncs `.npmrc` auth token into `.yarnrc.yml`                    |
| `printFeedback` / `printWarning` / `printError` / `printLog` | Colored console output helpers                                  |

### Settings object

The `settings` object passed through `config()` → `configAngular()` / `configIonic()` contains:

```js
{
  projectType,       // 'angular' | 'ionic' | 'react' | ...
  currDir,           // absolute path to user's project root
  packageJson,       // parsed package.json of user's project
  packageJsonLocation,
  userName,          // Mobiscroll account username
  useTrial,          // boolean
  isLite,            // boolean
  isNpmSource,       // false = skip npm install, just print instructions
  useScss,           // true | false | undefined (undefined = prompt user)
  mobiscrollVersion, // semver string or null (null = latest)
  proxyUrl,
  apiKey,
  isIonicApp,        // set by configAngular for Ionic+Angular
  isLazy,            // Ionic lazy loading
  package,           // package type hint for start command
}
```

---

## Package Naming (v5 vs v6)

This is the trickiest part of the codebase. Package names differ by version:

**v5:** Angular uses `@mobiscroll/angular-ivy` (Angular 13+, from v5.23.0) or `@mobiscroll/angular` (Angular 9–12). React uses `@mobiscroll/react-next` (React 18+, from v5.30.0) or `@mobiscroll/react`.

**v6+:** The `-ivy` and `-next` variants became the "main" packages, and the old names got a `-legacy` suffix. So `angular-ivy` → `angular`, `angular` → `angular-legacy`, `react-next` → `react`, `react` → `react-legacy`. When the legacy variant is needed, an npm alias is used so the import name in the project stays stable (e.g. `@mobiscroll/angular@npm:@mobiscroll/angular-legacy@<version>`).

The `installMobiscroll()` function in `src/utils.js` contains the full branching logic for building install commands. The integration tests in `tests/integration/test-install-commands.js` cover all combinations — always run them after touching install logic.

---

## Package Manager Detection

The CLI auto-detects the package manager from lock files (checked at monorepo root if applicable):

- `pnpm-lock.yaml` → pnpm
- `yarn.lock` → yarn (v1 or v2+)
- Otherwise → npm

Yarn v2+ uses `.yarnrc.yml` instead of `.npmrc`. The CLI syncs the auth token into `.yarnrc.yml` automatically whenever it writes to `.npmrc`.

---

## Adding Support for a New Framework

1. Add the new type string to the `config()` switch in `mobiscroll.js`
2. Add install command logic in `src/utils.js` → `installMobiscroll()` (follow existing v5/v6 branching)
3. Add helper message output in `src/helperMessages.js`
4. Add resource templates to `resources/<framework>/` if needed
5. Add test cases to `tests/integration/test-install-commands.js`

---

## External APIs

- **Mobiscroll API:** `https://api.mobiscroll.com/api/` — fallback licence check when no token can be read; latest Mobiscroll version
- **Mobiscroll npm registry:** `https://npm.mobiscroll.com` — scoped to `@mobiscroll` packages, requires auth token in `.npmrc`

---

## Testing

The integration tests stub `child_process` and `axios` before requiring `utils.js`, then call `installMobiscroll()` directly and assert on the generated npm install command string.

```bash
node tests/integration/test-install-commands.js
node tests/integration/test-version-resolution.js
node tests/integration/test-web-login.js
node tests/integration/test-help.js
node tests/integration/test-stylesheet.js
node tests/integration/test-next-steps.js
node tests/integration/test-ai-setup.js
node tests/integration/test-download.js
node tests/integration/test-framework-support.js
node tests/integration/test-npx.js
```

`test-web-login.js` covers the browser sign-in, the token reading, the licence check and the trial status; `test-help.js` the `--help` screens; `test-stylesheet.js` the React/Vue stylesheet (temp projects, real files); `test-next-steps.js` the block that ends `config`; `test-ai-setup.js` the AI setup; `test-download.js` a project with Mobiscroll from a download; `test-framework-support.js` the minimum framework versions; `test-npx.js` the CLI run by npx (its last test packs the CLI and runs the real npx; skipped without network). When changing install command logic, expand the test matrix to cover the new cases.

---

## Common Gotchas

- **Framework versions come from `resolvePackageVersion()`** (`src/utils.js`), never from parsing `packageJson.dependencies[...]` directly. It handles `catalog:`, `npm:` aliases, ranges, dev/peer deps and `node_modules`; unresolvable versions warn and assume a modern version. Tests: `node tests/integration/test-version-resolution.js`.
- **Minimum framework versions** live in `src/frameworkSupport.js`, copied from the "Supported versions" box of each framework's overview page in mobiscroll-docs (v6: `versioned_docs/version-6.3.0`, v5: `version-5.35.0`). Update them together. Only minimums: the docs' "up to" versions are tested versions, not limits.
- **Commands in the output use `utils.cliCommand()`**, never a literal `mobiscroll ...`: run by npx (`npx @mobiscroll/cli@latest`, the CLI in npx's `_npx` cache) there is no `mobiscroll` command, and an agent copies what it reads. `helperMessages` gets it as `info.cliCommand`. The help screens' examples stay `mobiscroll`. Under npx the update check never runs `npm install -g`.
- **The trial and the browser sign-in span three repos** (mobiscroll-web `agent_operations/0090_cli-trial-approve.md`): `config --trial` sends `trial: true` with the sign-in, so the approve page offers only the person (a team npm user can't have a trial); when the approval opened the person's trial starter, the registry's done answer carries `trial: 'starting'`, which reaches `printTrialStatus` and the next steps as `data.SignInTrial`. The trial starts in the browser tab, so the licence check can still say `none`: the CLI goes by the flag.
- **`process.env.HOME`** is explicitly set to `''` on Windows to fix the npm-login plugin — don't remove this line in `mobiscroll.js`.
- **Monorepo detection** traverses up 5 directory levels; lock file checks use the monorepo root, not `currDir`.
- **Standalone Angular components** (Angular 14+) skip `app.module.ts` modification; detection is via presence of `bootstrapApplication` in `main.ts`.
- **React 18+** uses a different entry point pattern; detected via React version in `package.json`.
- **`legacyPeerFlag`** adds `--legacy-peer-deps` to npm installs — exposed as `--legacy` CLI flag for projects with peer dep conflicts.
- **Line endings:** The prepublish script normalizes `mobiscroll.js` to LF. On Windows, ensure you don't accidentally commit CRLF to the entry point.

---

## Invariants

These must always hold. If a change would break one, stop and reconsider.

- **Auth token is never logged or printed.** The token from `.npmrc` is read and passed internally but must never appear in `console.log`, error messages, or feedback strings.
- **`process.exit()` is only called from `printError()` or after a deliberate user action** (update accepted, login completed), or after `--no-wait` printed the sign-in link (exit 0, by design). Never call it mid-flow to handle a recoverable error.
- **`.npmrc` and `.yarnrc.yml` are always kept in sync.** Any function that writes a token to `.npmrc` must also call `updateAuthTokenInYarnrc()` if `.yarnrc.yml` exists. Any function that removes it must pass `remove=true`.
- **The `settings` object is the single source of truth for a command invocation.** Module-level variables (`isTrial`, `isLite`, etc.) in `mobiscroll.js` are set once during option parsing and then written into `settings` before being passed down — never read them directly inside `src/` files.
- **`installMobiscroll()` must never mutate the user's project files.** It only constructs and executes the install command. File modifications happen in `configAngular.js` / `configIonic.js` after the install resolves.

---

## Modification Constraints

Rules for specific areas of the codebase — break them only with a clear reason.

- **`src/utils.js` has no framework-specific logic.** Framework branching belongs in `configAngular.js`, `configIonic.js`, or `mobiscroll.js`. Utility functions must stay framework-agnostic.
- **`helperMessages.js` contains only output strings, no side effects.** Functions there must return or `console.log` only — no file writes, no `run()` calls.
- **Do not change the `commander` version** without verifying option parsing behavior. The API changed significantly between v2 and v3+; the project pins v2 intentionally.
- **Do not upgrade `inquirer` past v8.** v9+ is ESM-only and incompatible with this project's CommonJS `require()` module system. Upgrading would require migrating the entire project to ESM or introducing a bundler.
- **Do not add new module-level mutable state to `mobiscroll.js`.** Every option already has a corresponding `handle*()` function and a `var` at the top. Adding state outside this pattern creates hidden coupling.
- **Resource templates in `resources/` are copied verbatim into user projects.** Do not add Node.js `require()` calls or absolute paths there — they must work standalone.
- **Test stubs must be set up before `require('./src/utils.js')`** in test files. Utils resolves `child_process` and `axios` at load time, so stubbing after the require has no effect.

---

## Explicit Decision Rules

When making a change, apply these rules to resolve ambiguity.

**Which file handles a framework?**

- Angular → `src/configAngular.js`
- Ionic (any sub-framework) → `src/configIonic.js`
- React, Vue → the stylesheet in `src/configStylesheet.js` (the only file they write: the entry's import, or Nuxt's `css` array; otherwise it prints the line); the rest is in the next-steps block
- jQuery, JavaScript → no file modifications; `configStylesheet.checkStylesheet()` finds whether the stylesheet is there, and the next-steps block names the line

**Should a new flag go in `mobiscroll.js` or `utils.js`?**

- If it affects what gets installed or how: `mobiscroll.js` (sets a `handle*()` var, passed into `settings`)
- If it affects file detection/reading: `utils.js`

**v5 vs v6 install command branching:**

- Check `semver.major(mobiscrollVersion) >= 6` (or `=== 5` for legacy paths)
- v6+ uses npm aliases; v5 uses `-ivy` / `-next` suffixes — never mix the two patterns

**When to prompt vs. proceed silently:**

- Prompt the user only for destructive or irreversible choices (overwriting config files, skipping install)
- Always default to the safer/non-destructive option in the `inquirer` `default` field

**Monorepo vs. single-project paths:**

- Always call `findMonorepoRoot(currDir)` first and use its result for lock file detection
- Use `currDir` (not monorepo root) for all project file reads/writes (e.g., `package.json`, `angular.json`)
