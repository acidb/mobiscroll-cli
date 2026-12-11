/**
 * Tests for the browser sign-in (src/webLogin.js), reading the npm token (src/token.js),
 * the licence check through the registry (getApiKey) and the logout token cancel.
 * Network, shell and the home folder are stubbed.
 *
 * Run with: node tests/integration/test-web-login.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ── Temporary home folder (machine id, user-level .npmrc) ──────────────────
const realHome = os.homedir();
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mbsc-cli-weblogin-'));
const home = path.join(tmpRoot, 'home');
fs.mkdirSync(home);
process.env.HOME = home;
process.env.USERPROFILE = home;
delete process.env.NPM_CONFIG_USERCONFIG;

// ── Stub child_process (must be done before any require of utils) ──────────
const cp = require('child_process');
const executed = [];
// `npm whoami` answers this user name ('' = not logged in)
let whoamiUser = '';
cp.exec = (cmd, cb) => {
  executed.push(cmd);
  cb(null, cmd.indexOf('npm whoami') === 0 ? whoamiUser : '', '');
};
cp.spawn = (cmd, args) => {
  executed.push([cmd].concat(args || []).join(' '));
  return { on: () => {}, unref: () => {} };
};
cp.execSync = (cmd) => {
  if (cmd === 'yarn -v') throw new Error('yarn not present in test harness');
  return Buffer.from('');
};

// ── Stub axios: answers come from a queue, requests are recorded ───────────
const requests = [];
let answers = [];
const axiosPath = require.resolve('axios');
require.cache[axiosPath] = {
  id: axiosPath,
  filename: axiosPath,
  loaded: true,
  exports: Object.assign(
    (opts) => {
      requests.push(opts);
      const next = answers.shift();
      if (!next) {
        return Promise.reject(new Error('No stubbed answer for ' + (opts.method || 'get') + ' ' + opts.url));
      }
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    { defaults: { headers: {} } },
  ),
};

// Polling waits Retry-After seconds: run timers immediately
global.setTimeout = (fn) => {
  fn();
  return 0;
};

const webLogin = require('../../src/webLogin.js');
const npmToken = require('../../src/token.js');
const utils = require('../../src/utils.js');

// Keep the printed sign-in text out of the test output, but let the summary through
const log = console.log;
const printed = [];
console.log = (...args) => printed.push(args.join(' '));

let passed = 0;
let failed = 0;

// The --no-wait sign-in kept in ~/.mobiscroll/cli.json
const stateFile = path.join(home, '.mobiscroll', 'cli.json');
function readStateFile() {
  return fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
}
function pendingState() {
  return readStateFile().pending;
}
function writePending(fields) {
  const state = readStateFile();
  state.pending = Object.assign(
    {
      registryUrl: 'https://npm.mobiscroll.com',
      loginUrl: 'https://mobiscroll.com/cli/approve?id=kept',
      doneUrl: 'https://npm.mobiscroll.com/-/v1/done/kept',
      code: 'KEPT-KEPT',
      expiresAt: Date.now() + 60000,
    },
    fields,
  );
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state));
}
function clearPendingState() {
  const state = readStateFile();
  delete state.pending;
  fs.writeFileSync(stateFile, JSON.stringify(state));
}

// A browser sign-in through utils.login, run in `dir` (-g or not): resolves the printed output
function browserLoginIn(dir, useGlobalNpmrc, framework) {
  const cwd = process.cwd();
  process.chdir(dir);
  answers = [
    { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve/abc', doneUrl: utils.npmUrl + '/-/v1/done/xyz', code: 'WDJB-MJHT' } },
    { status: 200, data: { token: 'TOKEN-VALUE', username: 'anna@acme.com' } },
  ];
  printed.length = 0;
  return utils.login(useGlobalNpmrc, undefined, { nonInteractive: true, framework }).then(
    () => {
      process.chdir(cwd);
      return printed.join('\n');
    },
    (err) => {
      process.chdir(cwd);
      throw err;
    },
  );
}

function reset() {
  requests.length = 0;
  executed.length = 0;
  printed.length = 0;
  answers = [];
}

const cases = [
  {
    name: 'browser sign-in: 202 until approved, then the token',
    run: () => {
      answers = [
        // a dev registry whose website is a local one: the tokens page is on the approve link's site
        { status: 200, data: { loginUrl: 'https://mobiscrollprod.com/cli/approve/abc', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/xyz', code: 'WDJB-MJHT' } },
        { status: 202, headers: { 'retry-after': '2' }, data: {} },
        { status: 202, headers: { 'retry-after': '2' }, data: {} },
        { status: 200, data: { token: 'TOKEN-VALUE', username: 'anna@acme.com' } },
      ];
      return webLogin
        .webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: true, cliVersion: '9.9.9' })
        .then((result) => {
          assert.strictEqual(result.token, 'TOKEN-VALUE');
          assert.strictEqual(result.username, 'anna@acme.com');
          assert.strictEqual(result.tokensUrl, 'https://mobiscrollprod.com/account/tokens', 'tokens page on the site of the approve link');
          assert.strictEqual(requests[0].method, 'post');
          assert.strictEqual(requests[0].url, 'https://npm.mobiscroll.com/-/v1/login');
          assert.strictEqual(requests[0].data.team, undefined, 'no team flag is sent');
          assert.ok(requests[0].data.machineId, 'machine id sent');
          assert.strictEqual(requests.length, 4, 'polled until 200');
          assert.ok(printed.join('\n').indexOf('WDJB-MJHT') !== -1, 'code printed');
          assert.ok(printed.join('\n').indexOf('TOKEN-VALUE') === -1, 'token never printed');
          assert.ok(executed.some((cmd) => cmd.indexOf('https://mobiscrollprod.com/cli/approve/abc') !== -1), 'browser opened');
        });
    },
  },
  {
    name: 'browser sign-in, agent / --yes: opens the browser at once and says a person must approve',
    run: () => {
      answers = [
        {
          status: 200,
          data: { loginUrl: 'https://mobiscroll.com/cli/approve?id=ag', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/ag', deviceUrl: 'https://mobiscroll.com/device', code: 'AGAG-AGAG' },
        },
        { status: 200, data: { token: 'T-AG', username: 'x' } },
      ];
      return webLogin.webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: true, cliVersion: '9.9.9' }).then(() => {
        const out = printed.join('\n');
        assert.ok(/A person must approve this sign-in\. Opening the approve page/.test(out), 'person + opening');
        assert.ok(out.indexOf('No browser window? Open the link above, or open https://mobiscroll.com/device') !== -1, 'fallback');
        assert.ok(/AI agents: show this link and code to the user now/.test(out), 'agent line');
        // waiting: the agent must not start a second sign-in
        assert.ok(out.indexOf("This command waits for the approval and then continues: don't run it again.") !== -1, 'waits, no rerun');
        assert.ok(out.indexOf('run the same command again') === -1, 'no rerun advice while waiting');
        assert.ok(out.indexOf("never ask for the user's password and never run npm login") !== -1, 'password and npm login rule');
        assert.ok(out.indexOf('Press Enter') === -1, 'no Enter prompt');
        assert.ok(executed.some((cmd) => cmd.indexOf('id=ag') !== -1), 'browser opened');
      });
    },
  },
  {
    name: 'browser sign-in, a person in a terminal: the browser opens only on Enter',
    run: () => {
      const EventEmitter = require('events');
      const input = new EventEmitter();
      let paused = false;
      input.resume = () => {
        paused = false;
      };
      input.pause = () => {
        paused = true;
      };
      answers = [
        { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve?id=tt', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/tt', code: 'TTTT-TTTT' } },
        { status: 202, headers: { 'retry-after': '2' }, data: {} },
        { status: 200, data: { token: 'T-TT', username: 'x' } },
      ];
      const signedIn = webLogin.webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: true, askFirst: true, input: input, cliVersion: '9.9.9' });
      assert.strictEqual(executed.length, 0, 'not opened before Enter');
      return signedIn.then(() => {
        const out = printed.join('\n');
        assert.ok(/Press Enter to open the link in your browser/.test(out), 'Enter prompt');
        assert.ok(out.indexOf('AI agents') === -1, 'no agent line for a person');
        assert.strictEqual(executed.length, 0, 'approved without Enter: never opened');
        assert.ok(paused && input.listenerCount('data') === 0, 'stopped listening after the approval');
      });
    },
  },
  {
    name: 'browser sign-in, a person in a terminal: Enter opens the browser',
    run: () => {
      const EventEmitter = require('events');
      const input = new EventEmitter();
      input.resume = () => input.emit('data', '\n'); // Enter pressed as soon as the CLI listens
      input.pause = () => {};
      answers = [
        { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve?id=en', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/en', code: 'ENEN-ENEN' } },
        { status: 200, data: { token: 'T-EN', username: 'x' } },
      ];
      return webLogin
        .webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: true, askFirst: true, input: input, cliVersion: '9.9.9' })
        .then(() => {
          assert.strictEqual(executed.filter((cmd) => cmd.indexOf('id=en') !== -1).length, 1, 'opened once');
        });
    },
  },
  {
    name: 'browser sign-in: the machine id is kept between sign-ins',
    run: () => {
      const first = webLogin.getMachineId();
      assert.strictEqual(webLogin.getMachineId(), first);
      assert.ok(fs.existsSync(path.join(home, '.mobiscroll', 'cli.json')));
      return Promise.resolve();
    },
  },
  {
    name: 'browser sign-in: denied on the website',
    run: () => {
      answers = [
        { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve/a', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/b', code: 'BBBB-CCCC' } },
        { status: 403, data: { error: 'The sign-in was denied.' } },
      ];
      return webLogin.webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9' }).then(
        () => assert.fail('should be rejected'),
        (err) => {
          assert.ok(/denied/.test(err.message));
          assert.strictEqual(executed.length, 0, 'no browser opened');
        },
      );
    },
  },
  {
    name: 'browser sign-in: expired',
    run: () => {
      answers = [
        { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve/a', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/b' } },
        { status: 410, data: { error: 'The sign-in expired. Run the command again.' } },
      ];
      return webLogin.webLogin({ registryUrl: 'https://npm.mobiscroll.com', cliVersion: '9.9.9' }).then(
        () => assert.fail('should be rejected'),
        (err) => assert.ok(/expired/.test(err.message)),
      );
    },
  },
  {
    name: 'browser sign-in: a network error while polling is retried',
    run: () => {
      answers = [
        { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve/a', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/b' } },
        new Error('ECONNRESET'),
        { status: 200, data: { token: 'T2', username: 'x' } },
      ];
      return webLogin.webLogin({ registryUrl: 'https://npm.mobiscroll.com', cliVersion: '9.9.9' }).then((result) => {
        assert.strictEqual(result.token, 'T2');
      });
    },
  },
  {
    name: '--no-wait: prints the link, code and /device address, keeps the sign-in, does not poll',
    run: () => {
      answers = [
        {
          status: 200,
          data: {
            loginUrl: 'https://mobiscroll.com/cli/approve?id=nw',
            doneUrl: 'https://npm.mobiscroll.com/-/v1/done/nw-done',
            deviceUrl: 'https://mobiscroll.com/device',
            code: 'NWNW-NWNW',
          },
        },
      ];
      return webLogin
        .webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9', noWait: true })
        .then((result) => {
          assert.deepStrictEqual(result, { pending: true });
          assert.strictEqual(requests.length, 1, 'no polling');
          const out = printed.join('\n');
          assert.ok(out.indexOf('https://mobiscroll.com/cli/approve?id=nw') !== -1, 'link printed');
          assert.ok(out.indexOf('https://mobiscroll.com/device') !== -1, '/device printed');
          // --no-wait stops: the agent runs the command again after the approval
          assert.ok(
            out.indexOf('AI agents: show this link and code to the user, wait until they say they approved, then run the same command again.') !== -1,
            'agent line: rerun after the approval',
          );
          assert.ok(out.indexOf("never ask for the user's password and never run npm login") !== -1, 'password and npm login rule');
          assert.strictEqual(pendingState().doneUrl, 'https://npm.mobiscroll.com/-/v1/done/nw-done');
        });
    },
  },
  {
    name: '--no-wait again while still waiting: no new sign-in, the same link again',
    run: () => {
      answers = [{ status: 202, headers: { 'retry-after': '2' }, data: {} }];
      return webLogin
        .webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: true, cliVersion: '9.9.9', noWait: true })
        .then((result) => {
          assert.deepStrictEqual(result, { pending: true });
          assert.strictEqual(executed.length, 0, 'the browser is not opened again');
          assert.ok(/still waiting for a person to approve it/.test(printed.join('\n')));
          assert.strictEqual(requests.length, 1);
          assert.strictEqual(requests[0].method, 'get', 'checks the kept sign-in, starts none');
          assert.strictEqual(requests[0].url, 'https://npm.mobiscroll.com/-/v1/done/nw-done');
          assert.ok(printed.join('\n').indexOf('NWNW-NWNW') !== -1, 'the same code again');
          assert.ok(/then run the same command again\. Never approve/.test(printed.join('\n')), 'the agent rule again');
          assert.ok(pendingState(), 'still kept');
        });
    },
  },
  {
    name: '--no-wait, then a normal run: waits for the kept sign-in and forgets it',
    run: () => {
      answers = [
        { status: 202, headers: { 'retry-after': '2' }, data: {} },
        { status: 202, headers: { 'retry-after': '2' }, data: {} },
        { status: 200, data: { token: 'KEPT-TOKEN', username: 'anna@acme.com' } },
      ];
      return webLogin.webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9' }).then((result) => {
        assert.strictEqual(result.token, 'KEPT-TOKEN');
        assert.strictEqual(result.tokensUrl, 'https://mobiscroll.com/account/tokens', 'tokens page from the link of the kept sign-in');
        assert.ok(requests.every((r) => r.method === 'get'), 'no new sign-in started');
        assert.strictEqual(pendingState(), undefined, 'forgotten');
        assert.ok(printed.join('\n').indexOf('KEPT-TOKEN') === -1, 'token never printed');
      });
    },
  },
  {
    name: '--no-wait: an approved kept sign-in is collected straight away',
    run: () => {
      writePending({});
      answers = [{ status: 200, data: { token: 'T3', username: 'x' } }];
      return webLogin
        .webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9', noWait: true })
        .then((result) => {
          assert.strictEqual(result.token, 'T3');
          assert.strictEqual(requests.length, 1);
          assert.strictEqual(pendingState(), undefined);
        });
    },
  },
  {
    name: '--no-wait: a denied or expired kept sign-in is forgotten and a new one started',
    run: () => {
      writePending({});
      answers = [
        { status: 410, data: { error: 'The sign-in expired. Run the command again.' } },
        { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve?id=new', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/new', code: 'NEWW-NEWW' } },
      ];
      return webLogin
        .webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9', noWait: true })
        .then((result) => {
          assert.deepStrictEqual(result, { pending: true });
          assert.strictEqual(requests[1].method, 'post', 'new sign-in');
          assert.strictEqual(pendingState().doneUrl, 'https://npm.mobiscroll.com/-/v1/done/new');
        });
    },
  },
  {
    name: '--no-wait: a kept sign-in is not reused for another registry or after it expired',
    run: () => {
      writePending({ registryUrl: 'https://other.example.com' });
      answers = [{ status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve?id=p', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/p' } }];
      return webLogin
        .webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9', noWait: true })
        .then(() => {
          assert.strictEqual(requests[0].method, 'post', 'the other registry\'s sign-in is not used, a new one is started');

          reset();
          writePending({ expiresAt: Date.now() - 1000 });
          answers = [{ status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve?id=q', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/q' } }];
          return webLogin.webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9', noWait: true });
        })
        .then(() => {
          assert.strictEqual(requests[0].method, 'post', 'expired one not checked');
          clearPendingState();
        });
    },
  },
  {
    name: 'token: project .npmrc wins over the user-level one, ${VAR} is expanded',
    run: () => {
      const project = path.join(tmpRoot, 'project');
      fs.mkdirSync(project, { recursive: true });
      fs.writeFileSync(path.join(home, '.npmrc'), '//npm.mobiscroll.com/:_authToken=USER-LEVEL\n');
      assert.strictEqual(npmToken.readNpmToken({ currDir: project, registryUrl: 'https://npm.mobiscroll.com' }), 'USER-LEVEL');

      fs.writeFileSync(
        path.join(project, '.npmrc'),
        '@mobiscroll:registry=https://npm.mobiscroll.com\n//npm.mobiscroll.com/:_authToken=${MBSC_TEST_TOKEN}\n',
      );
      process.env.MBSC_TEST_TOKEN = 'FROM-ENV';
      assert.strictEqual(npmToken.readNpmToken({ currDir: project, registryUrl: 'https://npm.mobiscroll.com' }), 'FROM-ENV');
      assert.strictEqual(npmToken.tokenFromNpmrc(path.join(project, '.npmrc'), 'https://npm.mobiscroll.com', true), '${MBSC_TEST_TOKEN}');
      delete process.env.MBSC_TEST_TOKEN;
      return Promise.resolve();
    },
  },
  {
    name: 'token: Yarn 2+ .yarnrc.yml with ${VAR-} default',
    run: () => {
      const project = path.join(tmpRoot, 'yarn-project');
      fs.mkdirSync(project, { recursive: true });
      fs.unlinkSync(path.join(home, '.npmrc'));
      fs.writeFileSync(
        path.join(project, '.yarnrc.yml'),
        'npmScopes:\n  mobiscroll:\n    npmRegistryServer: https://npm.mobiscroll.com\n    npmAuthToken: ${MBSC_TEST_TOKEN-}\n',
      );
      assert.strictEqual(npmToken.readNpmToken({ currDir: project, registryUrl: 'https://npm.mobiscroll.com' }), '');
      process.env.MBSC_TEST_TOKEN = 'YARN-ENV';
      assert.strictEqual(npmToken.readNpmToken({ currDir: project, registryUrl: 'https://npm.mobiscroll.com' }), 'YARN-ENV');
      delete process.env.MBSC_TEST_TOKEN;
      return Promise.resolve();
    },
  },
  {
    name: 'logout: cancels a real token on the registry, never a ${VAR} reference',
    run: () => {
      const project = path.join(tmpRoot, 'logout-project');
      fs.mkdirSync(project, { recursive: true });
      const npmrc = path.join(project, '.npmrc');
      // the registry the CLI is built for (utils.npmUrl)
      const registryHost = utils.npmUrl.replace(/^https?:\/\//, '');
      fs.writeFileSync(npmrc, '//' + registryHost + '/:_authToken=ab+c/d=\n');
      // an older registry: no teamToken field
      answers = [{ status: 200, data: { ok: 'Logged out' } }];
      return utils
        .cancelRegistryToken(npmrc)
        .then((result) => {
          assert.strictEqual(requests.length, 1);
          assert.strictEqual(requests[0].method, 'delete');
          assert.strictEqual(requests[0].url, utils.npmUrl + '/-/user/token/' + encodeURIComponent('ab+c/d='));
          assert.strictEqual(requests[0].headers.Authorization, 'Bearer ab+c/d=');
          assert.strictEqual(result.teamToken, false, 'an older registry says nothing: no team note');
          assert.strictEqual(result.tokensUrl, 'https://mobiscroll.com/account/tokens', 'an older registry: the default tokens page');

          reset();
          answers = [
            { status: 200, data: { ok: 'Logged out', cancelled: false, teamToken: true, tokensUrl: 'https://mobiscrollprod.com/account/tokens' } },
          ];
          return utils.cancelRegistryToken(npmrc);
        })
        .then((result) => {
          assert.strictEqual(result.teamToken, true, 'a team token is reported, so logout can say it still works');
          assert.strictEqual(result.tokensUrl, 'https://mobiscrollprod.com/account/tokens', 'the tokens page the registry gives');

          reset();
          answers = [{ status: 200, data: { ok: 'Logged out', cancelled: true, teamToken: false } }];
          return utils.cancelRegistryToken(npmrc);
        })
        .then((result) => {
          assert.strictEqual(result.teamToken, false, 'a cancelled personal token: no team note');

          reset();
          answers = [new Error('ECONNREFUSED')];
          return utils.cancelRegistryToken(npmrc);
        })
        .then((result) => {
          assert.strictEqual(result.teamToken, false, 'registry not reachable: still resolves');
          assert.strictEqual(result.tokensUrl, 'https://mobiscroll.com/account/tokens');

          reset();
          fs.writeFileSync(npmrc, '//' + registryHost + '/:_authToken=${MOBISCROLL_NPM_TOKEN}\n');
          return utils.cancelRegistryToken(npmrc);
        })
        .then((result) => {
          assert.strictEqual(requests.length, 0, 'a reference is not cancelled');
          assert.strictEqual(result.teamToken, false);
        });
    },
  },
  {
    name: '--yes: a licence without this framework installs the trial right away and says so',
    run: () => {
      // signed in (npm whoami answers), with a token in the user-level .npmrc for the licence check
      whoamiUser = 'anna@acme.com';
      const registryHost = utils.npmUrl.replace(/^https?:\/\//, '');
      fs.writeFileSync(path.join(home, '.npmrc'), '//' + registryHost + '/:_authToken=TOKEN-VALUE\n');
      // a Vue framework licence asked for Angular
      answers = [{ status: 200, data: { HasAccess: false, License: 'framework' } }];
      return new Promise((resolve) => {
        utils.checkMbscNpmLogin(false, false, undefined, 'angular', undefined, (userName, useTrial) => resolve({ userName, useTrial }), {
          nonInteractive: true,
        });
      }).then((result) => {
        whoamiUser = '';
        fs.unlinkSync(path.join(home, '.npmrc'));
        assert.strictEqual(result.useTrial, true, 'the trial is installed without asking');
        assert.strictEqual(result.userName, 'anna@acme.com');
        assert.strictEqual(requests[0].url, utils.npmUrl + '/-/mobiscroll/access/angular');
        const out = printed.join('\n');
        assert.ok(out.indexOf('No active licence for') !== -1 && out.indexOf('installing the trial') !== -1, 'says why');
        assert.ok(out.indexOf('mobiscroll.com/account/licenses') !== -1, 'says where to buy or renew');
        assert.ok(out.indexOf('Run the command again') === -1, 'no need to run the command again');
        assert.ok(out.indexOf('TOKEN-VALUE') === -1, 'token never printed');
      });
    },
  },
  {
    name: 'login -g: warns when the project .npmrc still has a token (npm uses that one), never prints it',
    run: () => {
      const registryHost = utils.npmUrl.replace(/^https?:\/\//, '');
      const project = path.join(tmpRoot, 'shadow-project');
      fs.mkdirSync(project, { recursive: true });
      const npmrc = path.join(project, '.npmrc');
      const before = '@mobiscroll:registry=' + utils.npmUrl + '\n//' + registryHost + '/:_authToken=OLD-PROJECT-TOKEN\n';
      fs.writeFileSync(npmrc, before);
      return browserLoginIn(project, true, 'react').then((out) => {
        assert.ok(out.indexOf('Please Note:') !== -1 && out.indexOf(npmrc) !== -1, 'warns and names the project file');
        assert.ok(out.indexOf('//' + registryHost + '/:_authToken') !== -1, 'names the line to remove');
        assert.ok(out.indexOf('OLD-PROJECT-TOKEN') === -1 && out.indexOf('TOKEN-VALUE') === -1, 'no token printed');
        assert.ok(out.indexOf('If you commit that file') === -1, 'no commit note for a -g login');
        assert.strictEqual(fs.readFileSync(npmrc, 'utf8'), before, 'the project file is not touched');
      });
    },
  },
  {
    name: 'login -g: a ${MOBISCROLL_NPM_TOKEN} reference in the project .npmrc also gets the warning',
    run: () => {
      const registryHost = utils.npmUrl.replace(/^https?:\/\//, '');
      const project = path.join(tmpRoot, 'shadow-ref-project');
      fs.mkdirSync(project, { recursive: true });
      fs.writeFileSync(path.join(project, '.npmrc'), '//' + registryHost + '/:_authToken=${MOBISCROLL_NPM_TOKEN}\n');
      return browserLoginIn(project, true).then((out) => {
        assert.ok(out.indexOf('Please Note:') !== -1, 'warns');
      });
    },
  },
  {
    name: 'login -g: no warning without a project token for this registry',
    run: () => {
      const empty = path.join(tmpRoot, 'no-npmrc-project');
      fs.mkdirSync(empty, { recursive: true });
      const other = path.join(tmpRoot, 'other-registry-project');
      fs.mkdirSync(other, { recursive: true });
      fs.writeFileSync(path.join(other, '.npmrc'), '//registry.example.com/:_authToken=OTHER\n');
      return browserLoginIn(empty, true)
        .then((out) => {
          assert.ok(out.indexOf('Please Note:') === -1, 'no project .npmrc: no warning');
          return browserLoginIn(other, true);
        })
        .then((out) => {
          assert.ok(out.indexOf('Please Note:') === -1, 'another registry only: no warning');
        });
    },
  },
  {
    name: 'project login: the note on committing .npmrc, with the framework docs link, and no warning',
    run: () => {
      const project = path.join(tmpRoot, 'note-project');
      fs.mkdirSync(project, { recursive: true });
      // a token in ~/.npmrc doesn't matter: the project's new one wins
      const registryHost = utils.npmUrl.replace(/^https?:\/\//, '');
      fs.writeFileSync(path.join(home, '.npmrc'), '//' + registryHost + '/:_authToken=USER-LEVEL\n');
      return browserLoginIn(project, false, 'vue')
        .then((out) => {
          assert.ok(out.indexOf("The token is saved in this project's .npmrc. If you commit that file") !== -1, 'the note');
          assert.ok(out.indexOf('https://mobiscroll.com/docs/vue/guides/npm-auth-token') !== -1, 'the framework docs link');
          assert.ok(out.indexOf('Please Note:') === -1, 'no warning');
          assert.ok(out.indexOf('TOKEN-VALUE') === -1 && out.indexOf('USER-LEVEL') === -1, 'no token printed');
          // a plain `mobiscroll login` has no framework: the JavaScript page
          return browserLoginIn(project, false);
        })
        .then((out) => {
          fs.unlinkSync(path.join(home, '.npmrc'));
          assert.ok(out.indexOf('https://mobiscroll.com/docs/javascript/guides/npm-auth-token') !== -1, 'the JavaScript docs link');
        });
    },
  },
  {
    name: 'licence check fallback to api/access names the CLI in the User-Agent',
    run: () => {
      // signed in, but no token to read: the licence check falls back to api.mobiscroll.com/api/access
      whoamiUser = 'anna@acme.com';
      answers = [{ status: 200, data: { HasAccess: true, License: 'framework', LatestVersion: '6.0.0', NpmUser: true } }];
      return new Promise((resolve) => {
        utils.checkMbscNpmLogin(false, false, undefined, 'react', undefined, () => resolve(), { nonInteractive: true });
      }).then(() => {
        whoamiUser = '';
        assert.strictEqual(requests.length, 1);
        assert.ok(requests[0].url.indexOf('/api/access/anna@acme.com/react') !== -1, 'the old endpoint');
        // older CLIs send 'request'; the IIS logs tell the two apart by this
        assert.strictEqual(requests[0].headers['User-Agent'], 'mobiscroll-cli/' + require('../../package.json').version);
      });
    },
  },
  {
    name: 'trial status: no trial yet links the trial start and says it can take a few minutes',
    run: () => {
      utils.printTrialStatus({ Trial: 'none', TrialValid: null });
      const out = printed.join('\n');
      assert.ok(out.indexOf('Trial not found') !== -1, out);
      assert.ok(out.indexOf('https://mobiscroll.com/accounttrialstarter') !== -1, out);
      assert.ok(out.indexOf('Your app works right away') !== -1, out);
      assert.ok(out.indexOf('few minutes') !== -1, out);
    },
  },
  {
    name: 'trial status: an expired trial says when, and how to extend it or buy',
    run: () => {
      utils.printTrialStatus({ Trial: 'expired', TrialValid: '2026-01-15T12:00:00.000Z' });
      const out = printed.join('\n');
      assert.ok(out.indexOf('ended on January 15, 2026') !== -1, out);
      assert.ok(out.indexOf('support@mobiscroll.com') !== -1, out);
      assert.ok(out.indexOf('https://mobiscroll.com/contact') !== -1, out);
      assert.ok(out.indexOf('https://mobiscroll.com/pricing') !== -1, out);
      assert.ok(out.indexOf('accounttrialstarter') === -1, 'no trial start link for an expired trial');
    },
  },
  {
    name: 'trial status: an active trial only gives its end',
    run: () => {
      utils.printTrialStatus({ Trial: 'active', TrialValid: '2027-02-10T12:00:00.000Z' });
      const out = printed.join('\n');
      assert.ok(out.indexOf('active until February 10, 2027') !== -1, out);
      assert.ok(out.indexOf('Trial not found') === -1, out);
    },
  },
  {
    name: 'trial sign-in: --trial sends trial: true, and the approval\'s "starting" comes back (agent_operations/0090)',
    run: () => {
      answers = [
        { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve/abc', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/xyz', code: 'WDJB-MJHT' } },
        { status: 200, data: { token: 'T-TRIAL', username: 'anna@acme.com', trial: 'starting' } },
      ];
      return webLogin
        .webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9', trial: true })
        .then((result) => {
          assert.strictEqual(requests[0].data.trial, true, 'the flag is sent');
          assert.strictEqual(result.trial, 'starting');
          reset();
          answers = [
            { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve/abc', doneUrl: 'https://npm.mobiscroll.com/-/v1/done/xyz', code: 'WDJB-MJHT' } },
            // an older registry, or any other value: nothing
            { status: 200, data: { token: 'T-PLAIN', username: 'anna@acme.com', trial: 'requested' } },
          ];
          return webLogin.webLogin({ registryUrl: 'https://npm.mobiscroll.com', openBrowser: false, cliVersion: '9.9.9' });
        })
        .then((result) => {
          assert.strictEqual(requests[0].data.trial, undefined, 'no flag without --trial');
          assert.strictEqual(result.trial, undefined);
        });
    },
  },
  {
    name: 'config --trial: the sign-in carries the flag, and the licence check data gets SignInTrial',
    run: () => {
      const project = path.join(tmpRoot, 'trial-signin-project');
      fs.mkdirSync(project, { recursive: true });
      const cwd = process.cwd();
      process.chdir(project);
      answers = [
        { status: 200, data: { loginUrl: 'https://mobiscroll.com/cli/approve/abc', doneUrl: utils.npmUrl + '/-/v1/done/xyz', code: 'WDJB-MJHT' } },
        { status: 200, data: { token: 'T-TRIAL', username: 'anna@acme.com', trial: 'starting' } },
        // the licence check: no licence, and the trial not readable yet (it starts in the tab)
        { status: 200, data: { HasAccess: false, License: '', TrialCode: 'abc', Trial: 'none', TrialValid: null } },
      ];
      return new Promise((resolve) => {
        utils.checkMbscNpmLogin(true, false, undefined, 'react', undefined, (userName, useTrial, data) => resolve(data), {
          nonInteractive: true,
        });
      }).then(
        (data) => {
          process.chdir(cwd);
          assert.strictEqual(requests[0].url, utils.npmUrl + '/-/v1/login');
          assert.strictEqual(requests[0].data.trial, true, 'the sign-in says it is a trial install');
          assert.strictEqual(data.SignInTrial, 'starting');
          printed.length = 0;
          utils.printTrialStatus(data);
          const out = printed.join('\n');
          assert.ok(out.indexOf('starts in the browser tab the approval opened') !== -1, out);
          assert.ok(out.indexOf("hasn't started a free trial") === -1, 'not reported as never started');
          assert.ok(out.indexOf('T-TRIAL') === -1, 'token never printed');
        },
        (err) => {
          process.chdir(cwd);
          throw err;
        },
      );
    },
  },
  {
    name: 'trial status: signed in as the team npm user says to sign in as yourself',
    run: () => {
      utils.printTrialStatus({ Trial: 'none', TrialValid: null, NpmUser: true });
      const out = printed.join('\n');
      assert.ok(out.indexOf("team's npm user, which can't have a free trial") !== -1, out);
      assert.ok(out.indexOf('mobiscroll login') !== -1 && out.indexOf('choose Myself') !== -1, out);
      assert.ok(out.indexOf('accounttrialstarter') === -1, 'no trial starter: it would start nothing for the team user');
    },
  },
  {
    name: 'trial status: a starting trial that already reads active just gives its end',
    run: () => {
      utils.printTrialStatus({ Trial: 'active', TrialValid: '2027-03-08T12:00:00.000Z', SignInTrial: 'starting' });
      const out = printed.join('\n');
      assert.ok(out.indexOf('active until March 8, 2027') !== -1, out);
      assert.ok(out.indexOf('browser tab') === -1, out);
    },
  },
  {
    name: 'trial status: nothing when the registry does not send it (older registry, api/access fallback)',
    run: () => {
      utils.printTrialStatus({ HasAccess: false, License: '', TrialCode: 'abc' });
      utils.printTrialStatus(undefined);
      assert.strictEqual(printed.join(''), '');
    },
  },
];

cases
  .reduce(
    (chain, c) =>
      chain.then(() => {
        reset();
        return Promise.resolve()
          .then(c.run)
          .then(
            () => {
              passed++;
              log('  ✓ ' + c.name);
            },
            (err) => {
              failed++;
              log('  ✗ ' + c.name + '\n    ' + (err && err.stack ? err.stack : err));
            },
          );
      }),
    Promise.resolve(),
  )
  .then(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    process.env.HOME = realHome;
    log(`\n${passed} passed, ${failed} failed`);
    if (failed) {
      process.exit(1);
    }
  });
