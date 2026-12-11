# Mobiscroll CLI

[![npm version](https://img.shields.io/npm/v/@mobiscroll/cli.svg)](https://www.npmjs.com/package/@mobiscroll/cli)
[![license](https://img.shields.io/npm/l/@mobiscroll/cli.svg)](./LICENSE)

A command-line tool for installing and configuring [Mobiscroll UI](https://mobiscroll.com/) components in your project. It's for Mobiscroll UI only: Mobiscroll Connect (server-side calendar sync) has its own SDKs and doesn't use the CLI.

## `npm install @mobiscroll/react` fails with a 404?

The Mobiscroll UI packages (`@mobiscroll/react`, `@mobiscroll/angular`, `@mobiscroll/vue`, `@mobiscroll/javascript`, `@mobiscroll/jquery` and the others) aren't on the public npm registry, so `npm install` answers 404 (E404 Not Found) there. They're on Mobiscroll's own registry, which needs a sign-in. This CLI sets that up: `npx @mobiscroll/cli@latest config <framework>` (or `mobiscroll config <framework>`) signs you in, points `@mobiscroll` to Mobiscroll's registry in the project's `.npmrc`, and installs the package your account has (the trial or your license). The CLI itself is on the public registry.

## What is it?

The Mobiscroll CLI automates the setup work that would otherwise be done by hand: authenticating with the Mobiscroll npm registry, installing the right package for your framework and license, and wiring up framework-specific configuration (module imports, `angular.json`, stylesheets, etc.).

It supports:

- **Angular**
- **Ionic** (Angular, React, or Vue)
- **React**
- **Vue** 3+
- **JavaScript**
- **jQuery**

## Installation

```bash
npm install -g @mobiscroll/cli
```

Or run it without installing, with npx (it comes with npm). `@latest` gets the newest CLI every time:

```bash
npx @mobiscroll/cli@latest config react
```

In a terminal npx asks once before it downloads the CLI; without a terminal (an AI agent, CI) it doesn't ask. Under npx, the commands the CLI prints name `npx @mobiscroll/cli@latest` instead of `mobiscroll`.

## Usage

```bash
mobiscroll config <type>
```

Installs and configures Mobiscroll UI for the given framework (`angular`, `ionic`, `react`, `vue`, `jquery`, or `javascript`) in the current project. It also adds the Mobiscroll stylesheet: for React and Vue to the app's entry (Vite, Create React App, Vue CLI, Next.js, Nuxt), unless the project already imports it; where it can't tell the entry, and for jQuery and JavaScript, it prints the line to add.

In a project that already has Mobiscroll from a download (`mobiscroll.*.min.js` files, or the local package `--no-npm` made), `config` installs nothing from npm, since that would add a second copy: it says what it found and how to switch to npm, and still runs the AI setup.

When the project's framework is below the minimum of the Mobiscroll version installed (Mobiscroll 6: React 17, Angular 9, Vue 3, jQuery 1.7, TypeScript 4; Mobiscroll 5: React 16.2, Angular 4, Vue 3, jQuery 1.7), `config` warns once and names the minimum; when Mobiscroll 5 still supports the project, it names `--version 5`.

If you're not signed in, the command signs you in first: it prints a sign-in link and a code; press Enter to open the link in your browser, and approve. On another device, open `mobiscroll.com/device` and type the code. Without a license, the CLI installs the trial; when your license doesn't cover the framework, it asks first (with `--yes` it installs it right away). For an account without a license or a trial, approving the sign-in as yourself also starts the free trial, in a new browser tab. With `--trial`, the approve page offers only your own account, since a team npm user can't have a trial. After a trial install, it tells you whether your account's trial works: if it's starting in that tab, it says so; if you haven't started one, it links the page that starts it; if you're signed in as a team npm user, it says to sign in as yourself; if it has ended, how to extend it.

```bash
mobiscroll login
mobiscroll logout
```

Signs you in to the Mobiscroll npm registry, or signs you out. Each sign-in creates a token in the project's `.npmrc` (or the global one with `-g`). Tokens don't expire: see and cancel them at [mobiscroll.com/account/tokens](https://mobiscroll.com/account/tokens). `mobiscroll logout` also cancels your token. To sign in with your user name and password (or the team npm user secret) in the terminal instead of the browser, add `--password`. If you commit the project's `.npmrc`, installs work for everyone out of the box, but anyone who can read the repository can use the token; for other setups see [Using the npm auth token securely](https://mobiscroll.com/docs/javascript/guides/npm-auth-token). With `-g`, the CLI doesn't touch the project's `.npmrc`; if that file has a token, npm keeps using it, and the CLI warns you.

At the end, `config` sets up AI coding agents for Mobiscroll (the AI setup, below). In a terminal it asks first (Enter means yes); with `--yes` or without a terminal it runs right away; `--skip-ai-setup` skips it, and so does a CI environment (`CI` set).

```bash
mobiscroll ai-setup [type]
```

The AI setup on its own. It adds the Mobiscroll MCP server (`https://mcp.mobiscroll.com/`) to the project config of the AI coding editors it finds: `.mcp.json` for Claude Code, `.cursor/mcp.json` for Cursor, `.vscode/mcp.json` for VS Code and GitHub Copilot. It also adds a short note to `AGENTS.md` (created if missing, and to `CLAUDE.md` if there is one) that tells agents where the Mobiscroll docs and the MCP server are. Other settings in these files are kept, and running it again changes nothing. With no editor config in the project, only `AGENTS.md` is written. The type is optional: it's detected from `package.json`.

```bash
mobiscroll start <type> <name>
```

Clones a Mobiscroll UI demo project to get you up and running quickly.

## AI agents and CI

An AI agent can't approve a sign-in. It runs:

```bash
mobiscroll config <type> --yes --no-wait
```

The command prints a sign-in link and a code, then stops. The agent shows both to you, you approve in your browser, and the agent runs the same command again (within 10 minutes). The agent never approves the sign-in itself, never asks for your password and never runs `npm login`. If the CLI prints a note or warning about the token or the trial, the agent shows it to you. `--yes` never asks a question; it's automatic when there is no terminal. The CLI prints these rules next to the sign-in link too, so an agent that only reads the output knows them. Every `config` run ends with a "Next steps" block: what was done, what's left, how to use a component, the docs and the examples. Run by an agent, `config` also does the AI setup (the MCP server and the `AGENTS.md` note) without asking; add `--skip-ai-setup` to leave it out.

A CI pipeline doesn't run the sign-in: nobody is there to approve it. Sign in once, store your token in a CI secret and reference it from `.npmrc`, as described in [Using the npm auth token securely](https://mobiscroll.com/docs/javascript/guides/npm-auth-token). An AI agent working without a browser, for example in a cloud sandbox, still uses the command above: you approve on your own device.

## Reference

For the full command and flag reference, run:

```bash
mobiscroll --help
```

or visit the [CLI docs page](https://mobiscroll.com/docs/tooling/cli).

## License

Apache-2.0
