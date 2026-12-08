const fs = require('fs');
const chalk = require('chalk');
const exec = require('child_process').exec;
const execSync = require('child_process').execSync;
// The Mobiscroll npm registry. TESTING: points at the dev registry.
// Switch back to 'https://npm.mobiscroll.com' before releasing.
const mbscNpmUrl = 'https://npm.mobiscroll.com';
const mbscApiUrlBase = 'https://api.mobiscroll.com';
// The website's Access Tokens page, when the registry doesn't say where it is (an older registry, --password login).
// The browser sign-in and the logout take it from the registry, so a dev or staging registry points to its own website.
const defaultTokensUrl = 'https://mobiscroll.com/account/tokens';
// the token row of the registry in use (mbscNpmUrl)
const dataRowRegex = new RegExp(
  '\\/\\/' +
    mbscNpmUrl
      .replace(/^https?:\/\//, '')
      .replace(/\/$/, '')
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
    '\\/:_authToken=(.*)',
  'im',
);
const terminalLink = require('terminal-link');
const inquirer = require('inquirer');
const path = require('path');
const npmLogin = require('./npm-login/');
const npmToken = require('./token.js');
const webLogin = require('./webLogin.js');
const helperMessages = require('./helperMessages.js');
const ncp = require('ncp').ncp;
const axios = require('axios');
var semver = require('semver');
const yaml = require('js-yaml');
const os = require('os');

function processProxyUrl(url) {
  const proxyObj = {};
  let proxyParts = [];

  if (url.indexOf('@') === -1) {
    proxyParts = url.replace('//', '').split(':');
    proxyObj.protocol = proxyParts[0];
    proxyObj.host = proxyParts[1];

    if (proxyParts.length > 2) {
      proxyObj.port = proxyParts[2];
    }
  } else {
    proxyParts = url.split('@');
    const proxyAuth = proxyParts[0].replace('//', '').split(':');
    const proxyHost = proxyParts[1].split(':');

    proxyObj.protocol = proxyAuth[0];
    proxyObj.host = proxyHost[0];

    if (proxyHost.length > 1) {
      proxyObj.port = proxyHost[1];
    }

    if (proxyAuth.length >= 3) {
      proxyObj.auth = {
        username: proxyAuth[1],
        password: proxyAuth[2],
      };
    }
  }

  return proxyObj;
}

function printNpmWarning(warning, text) {
  console.log('\nnpm ' + chalk.bgYellow.black('WARN') + ' ' + chalk.magenta(warning || '') + ' ' + chalk.bold.yellow(text));
}

function printWarning(text) {
  console.log('\n' + chalk.bold.yellow(text));
}

function printError(text) {
  console.log('\n' + chalk.bold.red(text) + chalk.magenta('\nIf the problem persists get in touch at support@mobiscroll.com'));
  // non-zero, so scripts and AI agents can tell that the command failed
  process.exit(1);
}

function printFeedback(text) {
  console.log('\n' + chalk.bold.cyan(text));
}

function printLog(text) {
  console.log(`${chalk.green('>')} ` + text + '\n');
}

function testPnpm(currDir) {
  // Check if we're in a monorepo submodule and use the root's lock file
  const checkDir = findMonorepoRoot(currDir) || currDir;
  const hasLockFile = fs.existsSync(path.resolve(checkDir, 'pnpm-lock.yaml'));
  return hasLockFile;
}

function testYarn(currDir) {
  // Check if we're in a monorepo submodule and use the root's lock file
  const checkDir = findMonorepoRoot(currDir) || currDir;
  const hasLockFile = fs.existsSync(path.resolve(checkDir, 'yarn.lock'));
  const yarnVersion = runCommandSync('yarn -v', true);
  if (yarnVersion && hasLockFile) {
    return yarnVersion;
  }
  return false;
}

function runCommand(cmd, skipWarning, skipError, skipLog) {
  if (!skipLog) {
    console.log(`${chalk.green('>')} ${cmd}`);
  }
  return new Promise((resolve, reject) => {
    exec(cmd, function (error, stdout, stderr) {
      if (stderr && !skipError && !skipWarning) {
        printWarning(
          'There was an stderror during executing the following command ' +
            chalk.gray(cmd) +
            '. \n\nHere is the warning message: \n\n' +
            stderr,
        );
      }
      if (error && !skipError) {
        //printError('Could not run command ' + chalk.gray(cmd) + '. \n\n' + error);
        reject(error);
      } else {
        resolve(stdout);
      }
    });
  });
}

function runCommandSync(cmd, skipError) {
  try {
    return execSync(cmd, { stdio: 'pipe' }).toString('utf8');
  } catch (error) {
    if (!skipError) {
      console.log('Could not run command ' + chalk.gray(cmd) + '. \n\n' + error);
    }
  }
}

function writeToFile(location, data, callback) {
  if (data) {
    try {
      fs.writeFileSync(location, data);

      if (callback) {
        callback(null, true);
      }
    } catch (err) {
      printError('Could not write to file ' + chalk.gray(location) + '. \n\n' + err);
      callback(err);
    }
  }
}

function appendContentToFile(location, newData, replaceRegex, prepend, skipRegex, callback) {
  try {
    let fileData = fs.readFileSync(location).toString();
    if (skipRegex && skipRegex.test(fileData)) {
      if (callback) {
        callback(null);
      }
    } else {
      if (fileData && replaceRegex && replaceRegex.test(fileData)) {
        fileData = fileData.replace(replaceRegex, newData);
        writeToFile(location, fileData, callback);
      } else if (fileData && fileData.indexOf(newData) == -1) {
        writeToFile(location, prepend ? newData + '\r\n' + fileData : fileData + '\r\n' + newData, callback);
      } else if (callback) {
        callback(null);
      }
    }
  } catch (err) {
    printError('Could append to file ' + chalk.gray(location) + '. \n\n' + err);
  }
}

function importModule(moduleName, location, data, isStandalone) {
  if (data.indexOf(moduleName) === -1) {
    // check if module is not loaded
    data = 'import { ' + moduleName + " } from '" + location + "';\n" + data;
    data = data.replace('imports: [', 'imports: [' + (isStandalone ? moduleName + ', ' : '\n    ' + moduleName + ','));
  }
  return data;
}

function getMobiscrollVersion(proxy, version, callback) {
  var requestOptions = {
    url: mbscApiUrlBase + '/api/getmobiscrollversion' + (version ? '/' + version : ''),
  };

  if (proxy) {
    requestOptions.proxy = processProxyUrl(proxy);
  }

  axios(requestOptions)
    .then((resp) => {
      callback(resp.data.Version);
    })
    .catch((err) => {
      printError('Could not get mobiscroll version. Please see the error message for more information: ' + err);
    });
}

function shapeVersionToArray(version) {
  if (version === undefined) {
    return [];
  }

  return version.split('.').map((x) => {
    return +x.replace(/[^\d]/, '');
  });
}

function deleteFolderRecursive(path) {
  if (fs.existsSync(path)) {
    try {
      fs.readdirSync(path).forEach(function (file) {
        var curPath = path + '/' + file;
        if (fs.lstatSync(curPath).isDirectory()) {
          deleteFolderRecursive(curPath);
        } else {
          // delete file
          fs.unlinkSync(curPath);
        }
      });
      fs.rmdirSync(path);
    } catch (err) {
      console.log(`Couldn't remove the ${path} folder. Error: ` + err);
    }
  }
}

// Licence check on the registry, for the account of the token npm uses. Falls back to the old
// api.mobiscroll.com call when there's no token to send or the registry doesn't have the route yet.
function getApiKey(userName, proxy, framework, callback) {
  const currDir = process.cwd();
  const token = npmToken.readNpmToken({ currDir, monorepoRoot: findMonorepoRoot(currDir), registryUrl: mbscNpmUrl });

  if (!token) {
    getApiKeyFromApi(userName, proxy, framework, callback);
    return;
  }

  axios({
    url: mbscNpmUrl + '/-/mobiscroll/access/' + encodeURIComponent(framework),
    headers: {
      'User-Agent': 'request',
      Authorization: 'Bearer ' + token,
    },
    proxy: proxy ? processProxyUrl(proxy) : undefined,
    validateStatus: () => true,
  })
    .then((resp) => {
      if (resp.status === 200 && resp.data && typeof resp.data.HasAccess === 'boolean') {
        resp.data.userName = userName;
        callback(resp.data);
      } else {
        getApiKeyFromApi(userName, proxy, framework, callback);
      }
    })
    .catch(() => {
      getApiKeyFromApi(userName, proxy, framework, callback);
    });
}

function getApiKeyFromApi(userName, proxy, framework, callback) {
  var requestOptions = {
    url: mbscApiUrlBase + '/api/access/' + userName + '/' + framework,
    // json: true,
    headers: {
      // Older CLIs send 'request'. This one names itself, so the API server's IIS logs tell its fallback calls apart
      // from older CLIs still in use (mobiscroll-web scripts/count-api-access-calls.ps1), until api/access is switched off.
      'User-Agent': 'mobiscroll-cli/' + require('../package.json').version,
    },
  };

  if (proxy) {
    requestOptions.proxy = processProxyUrl(proxy);
  }

  axios(requestOptions)
    .then((resp) => {
      // pass the userName through the data
      resp.data.userName = userName;
      callback(resp.data);
    })
    .catch((err) => {
      printError(
        `There was an error during getting the user's trial code. Status: ${
          err.response && err.response.status
        }, User: ${userName}. \nPlease see the error message for more information: ` + err,
      );
    });
}

function checkMeteor(packageJson, currDir, framework) {
  if (packageJson['meteor']) {
    console.log('\nMeteor based application detected...\n');
    let publicDir = path.resolve(currDir, 'public'),
      nodeDir = path.resolve(currDir, 'node_modules', '@mobiscroll', framework, 'dist', 'css');

    if (!fs.existsSync(publicDir)) {
      fs.mkdirSync(publicDir);
    }

    if (fs.existsSync(nodeDir)) {
      printLog('Copying font files to the public folder.');
      ncp(nodeDir, publicDir, (err) => {
        if (err) {
          printError("Couldn't copy font files to the public folder: " + err);
        }
      });
    } else {
      printLog('No font files found. Skipping copy...');
    }
  }
}

function checkAngularStandaloneComponent(settings) {
  const currDir = settings.currDir;
  const mainTsPath = path.join(currDir, 'src', 'main.ts');

  if (fs.existsSync(mainTsPath)) {
    const content = fs.readFileSync(mainTsPath, 'utf-8');

    // Standalone apps use bootstrapApplication
    // Module-based apps use platformBrowserDynamic().bootstrapModule
    if (content.includes('bootstrapApplication')) {
      return true;
    }

    if (content.includes('bootstrapModule') || content.includes('platformBrowserDynamic')) {
      return false;
    }
  }

  // Fallback: check app.component.ts for standalone: true
  const appComponentPath = path.join(currDir, 'src', 'app', 'app.component.ts');
  if (fs.existsSync(appComponentPath)) {
    const componentContent = fs.readFileSync(appComponentPath, 'utf-8');
    return componentContent.includes('standalone: true');
  }

  // Default to false if uncertain
  return false;
}

function updateAuthTokenInYarnrc(currDir, deleteToken) {
  // in case of yarn2 we need to copy the auth token form the .npmrc file to the .yarnrc.yml
  let data;
  const npmrcPath = path.resolve(currDir, '.npmrc');
  const ymlPath = path.resolve(currDir, '.yarnrc.yml');

  try {
    if (fs.existsSync(ymlPath)) {
      const ymlFile = fs.readFileSync(ymlPath, 'utf8');
      data = yaml.load(ymlFile);
    }
    const isTokenAvailable = data && data.npmScopes && data.npmScopes.mobiscroll && data.npmScopes.mobiscroll.npmAuthToken;
    const isNpmrcAvailable = fs.existsSync(npmrcPath);

    // update the yarnrc.yml with the aut token
    if (!deleteToken && (!isTokenAvailable || isNpmrcAvailable)) {
      // if no mobiscroll token is available, then get it form the .npmrc file and update/create the .yarnrc.yml with the necessary settings
      printLog('Updating .yarnrc.yml file with npm auth token');
      let AUTH_TOKEN = '';
      data = data || {};
      if (isNpmrcAvailable) {
        const npmrcData = fs.readFileSync(npmrcPath, 'utf8').toString();
        const tokenRow = npmrcData.match(dataRowRegex);

        if (tokenRow && tokenRow.length > 1) {
          AUTH_TOKEN = tokenRow[1];
        }
      }

      if (!data.npmScopes) {
        data.npmScopes = {};
      }

      if (!data.npmScopes.mobiscroll) {
        data.npmScopes.mobiscroll = {};
      }

      data.npmScopes.mobiscroll.npmRegistryServer = mbscNpmUrl;
      data.npmScopes.mobiscroll.npmAuthToken = AUTH_TOKEN;
      fs.writeFileSync(ymlPath, yaml.dump(data));
    }

    // remove mobiscroll auth token from the yarnrc.yml
    if (deleteToken && isTokenAvailable) {
      delete data.npmScopes.mobiscroll;
      if (Object.keys(data.npmScopes).length === 0) {
        delete data.npmScopes;
      }
      fs.writeFileSync(ymlPath, yaml.dump(data));
      printLog('Removing npm auth token from .yarnrc.yml file');
    }
  } catch (err) {
    printError("Couldn't copy the npm auth token from the .npmrc to the .yarnrc.yml file. \n\nHere is the error message:\n\n" + err);
  }
}

// After a token was written to .npmrc: Yarn 2+ reads .yarnrc.yml instead, so copy it there too
function syncTokenToYarnrc(useGlobalNpmrc) {
  const currDir = useGlobalNpmrc ? os.homedir() : process.cwd();
  const usePnpm = testPnpm(currDir);
  const useYarn = !usePnpm && testYarn(currDir);

  if (useYarn && semver.gte(useYarn, '2.0.0')) {
    updateAuthTokenInYarnrc(currDir);
  }
}

/**
 * Signs in to the Mobiscroll npm registry and writes the token where it is written today: the project's
 * .npmrc, or the user-level one with -g.
 * @param {boolean} useGlobalNpmrc
 * @param {string} proxy
 * @param {{ password: boolean, noWait: boolean, nonInteractive: boolean, framework: string }} options password: the old
 * username/password prompt instead of the browser sign-in; noWait: print the
 * link and stop (the next run picks the sign-in up); nonInteractive: --yes or no terminal; framework: the config
 * type when known (only for the docs link in the note after the login)
 * @returns {Promise<string>} the user name (with noWait and no approval yet, the process ends instead)
 */
function login(useGlobalNpmrc, proxy, options) {
  options = options || {};
  if (options.password) {
    if (options.nonInteractive) {
      printError(
        `The ${chalk.gray('--password')} login needs a terminal to type into. Run the command without ${chalk.gray(
          '--password',
        )} to sign in through the browser.`,
      );
    }
    return passwordLogin(useGlobalNpmrc, proxy, options.framework);
  }
  return browserLogin(useGlobalNpmrc, proxy, options);
}

// "Using the npm auth token securely" in the docs (environment variable, CI, the user-level ~/.npmrc), for the
// framework when the command knows it (config), else the JavaScript one
function npmTokenDocsUrl(framework) {
  const docsFramework = ['javascript', 'jquery', 'angular', 'react', 'vue'].indexOf(framework) !== -1 ? framework : 'javascript';
  return `https://mobiscroll.com/docs/${docsFramework}/guides/npm-auth-token`;
}

/**
 * After a login saved the token. To the project's .npmrc: a note that committing the file shares the token.
 * To ~/.npmrc (-g): a warning when the project's .npmrc (or the monorepo root's) still has a token line for the
 * registry, because npm, pnpm and Yarn 1 use the project's one, so the new login has no effect in this project.
 * A ${MOBISCROLL_NPM_TOKEN} reference counts as a token line too. Never prints the token.
 * @param {boolean} useGlobalNpmrc
 * @param {string} [framework] the config type, for the docs link
 */
function afterTokenSaved(useGlobalNpmrc, framework) {
  if (!useGlobalNpmrc) {
    console.log(
      chalk.gray(
        `  The token is saved in this project's .npmrc. If you commit that file, installs work for everyone out of the box, but anyone who can read the repository can use the token. Other setups: ${npmTokenDocsUrl(
          framework,
        )}\n`,
      ),
    );
    return;
  }
  const currDir = process.cwd();
  const monorepoRoot = findMonorepoRoot(currDir);
  const dirs = monorepoRoot && monorepoRoot !== currDir ? [currDir, monorepoRoot] : [currDir];
  const projectNpmrc = dirs
    .map((dir) => path.resolve(dir, '.npmrc'))
    .find((file) => npmToken.tokenFromNpmrc(file, mbscNpmUrl, true));
  if (projectNpmrc) {
    const host = mbscNpmUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
    console.log(
      `${chalk.yellow('Please Note:')} this project's .npmrc (${projectNpmrc}) also has a Mobiscroll npm token, and npm uses that one in this project, not the one you just saved to ~/.npmrc. To use the new login here, remove the ${chalk.gray(
        `//${host}/:_authToken`,
      )} line from that file.\n`,
    );
  }
}

function browserLogin(useGlobalNpmrc, proxy, options) {
  return webLogin
    .webLogin({
      registryUrl: mbscNpmUrl,
      proxy: proxy ? processProxyUrl(proxy) : undefined,
      openBrowser: !process.env.CI,
      cliVersion: require('../package.json').version,
      noWait: !!options.noWait,
      // A person in a terminal opens the browser with Enter; agents and --yes get it opened right away
      askFirst: options.nonInteractive === false,
      // config --trial: the approve page offers only the person (a team npm user can't have a trial)
      trial: !!options.trial,
    })
    .then((result) => {
      if (result.pending) {
        printFeedback(
          `After the approval, run the same command again: it picks up this sign-in and continues. The link expires in 10 minutes.\n`,
        );
        // --no-wait: the user asked the CLI to stop here. Exit once the output is written (stdout can be a pipe).
        process.stdout.write('', () => process.exit(0));
        return new Promise(() => {});
      }
      if (options.onSignIn) {
        options.onSignIn(result); // config: whether the approval started the trial (result.trial)
      }
      npmLogin.saveToken(result.token, mbscNpmUrl, '@mobiscroll', useGlobalNpmrc ? undefined : path.resolve(process.cwd(), '.npmrc'));
      console.log(`  Logged in as ${result.username}`);
      printFeedback('Successful login!');
      console.log(`  Your tokens: ${result.tokensUrl || defaultTokensUrl}\n`);
      syncTokenToYarnrc(useGlobalNpmrc);
      afterTokenSaved(useGlobalNpmrc, options.framework);
      return result.username;
    })
    .catch((err) => {
      printError(
        `Sign-in failed. ${err.message}\n\nRun ${chalk.gray(cliCommand() + ' login')} to try again. Teams logging in with the team npm user's secret can use ${chalk.gray(
          cliCommand() + ' login --password',
        )}.`,
      );
    });
}

/**
 * Logout: cancels the token written in the .npmrc on the registry, before the CLI removes it from the file.
 * The registry cancels personal tokens only; a team npm user's token keeps working elsewhere (CI, other
 * machines). A ${VAR} reference is not a token of this machine, so it is left alone.
 * @returns {Promise<{ teamToken: boolean, tokensUrl: string }>} never rejects; teamToken is true when the registry says
 * the token is a team npm user's and so still works (an older registry doesn't say: false); tokensUrl is the website's
 * Access Tokens page as the registry gives it, or defaultTokensUrl
 */
function cancelRegistryToken(npmrcPath, proxy) {
  const token = npmToken.tokenFromNpmrc(npmrcPath, mbscNpmUrl, true);
  if (!token || token.indexOf('${') !== -1) {
    return Promise.resolve({ teamToken: false, tokensUrl: defaultTokensUrl });
  }
  return axios({
    method: 'delete',
    url: mbscNpmUrl + '/-/user/token/' + encodeURIComponent(token),
    headers: {
      'User-Agent': 'request',
      Authorization: 'Bearer ' + token,
    },
    proxy: proxy ? processProxyUrl(proxy) : undefined,
    validateStatus: () => true,
  }).then(
    (res) => {
      const data = res && res.status === 200 && res.data ? res.data : {};
      return {
        teamToken: data.teamToken === true,
        tokensUrl: typeof data.tokensUrl === 'string' && /^https?:\/\//.test(data.tokensUrl) ? data.tokensUrl : defaultTokensUrl,
      };
    },
    () => {
      printWarning('Could not reach the Mobiscroll registry to cancel the token. It is removed from this machine only.');
      return { teamToken: false, tokensUrl: defaultTokensUrl };
    },
  );
}

function passwordLogin(useGlobalNpmrc, proxy, framework) {
  // input questions
  var questions = [
    {
      type: 'input',
      name: 'username',
      message: 'Mobiscroll email or user name:',
      validate: function validateName(name) {
        return name !== '';
      },
    },
    {
      type: 'password',
      name: 'password',
      mask: '*',
      message: 'Mobiscroll password/secret:',
      validate: function validatePassword(passw) {
        return passw !== '';
      },
    },
  ];

  return new Promise((resolve, reject) => {
    inquirer
      .prompt(questions)
      .then((answers) => {
        // Email address is not used by the Mobiscroll NPM registry
        npmLogin(
          answers.username,
          answers.password,
          'any@any.com',
          mbscNpmUrl,
          '@mobiscroll',
          null,
          useGlobalNpmrc ? undefined : path.resolve(process.cwd(), '.npmrc'),
          proxy && processProxyUrl(proxy),
        )
          .then(() => {
            console.log(`  Logged in as ${answers.username}`);
            printFeedback('Successful login!');
            console.log(`  Your tokens: ${defaultTokensUrl}\n`);
            syncTokenToYarnrc(useGlobalNpmrc);
            afterTokenSaved(useGlobalNpmrc, framework);
            resolve(answers.username);
          })
          .catch((error) => {
            const err = error.message;
            if (
              err.indexOf('Could not find user with the specified username or password') !== -1 ||
              err.indexOf('Incorrect username or password') !== -1
            ) {
              printWarning(
                `We couldn’t log you in. This might be either because your account does not exist or you mistyped your login information. You can update your credentials ` +
                  terminalLink('from your account', 'https://mobiscroll.com/account') +
                  '.',
              );
              printWarning(`If you don’t have an account yet, you can start a free trial from https://mobiscroll.com/starttrial`);
              console.log(`${chalk.magenta('\nIf the problem persists get in touch at support@mobiscroll.com.')}`);
              process.exit();
            }

            printError('npm login failed.\n\n' + err);
            reject(err);
          });
      })
      .catch((err) => {
        reject(err);
      });
  });
}

// Major used when a framework version can't be determined; modern projects are the far more likely case.
const ASSUMED_MODERN_MAJOR = 9999;

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    return null;
  }
}

function readYamlSafe(filePath) {
  try {
    return yaml.load(fs.readFileSync(filePath, 'utf8')) || null;
  } catch (e) {
    return null;
  }
}

// Looks up a `catalog:` / `catalog:<name>` spec in pnpm, yarn and bun/npm style catalog definitions.
function lookupCatalogSpec(packageName, spec, rootDir) {
  if (!rootDir) {
    return null;
  }

  const catalogName = spec.slice('catalog:'.length).trim();
  const isDefault = !catalogName || catalogName === 'default';
  const sources = [readYamlSafe(path.join(rootDir, 'pnpm-workspace.yaml')), readYamlSafe(path.join(rootDir, '.yarnrc.yml'))];
  const rootPkg = readJsonSafe(path.join(rootDir, 'package.json'));

  if (rootPkg) {
    sources.push(rootPkg);
    if (rootPkg.workspaces && !Array.isArray(rootPkg.workspaces)) {
      sources.push(rootPkg.workspaces);
    }
  }

  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    if (!source) {
      continue;
    }
    const catalogs = source.catalogs || {};
    const candidates = isDefault ? [source.catalog, catalogs.default] : [catalogs[catalogName]];
    for (let j = 0; j < candidates.length; j++) {
      const catalog = candidates[j];
      if (catalog && typeof catalog[packageName] === 'string') {
        return catalog[packageName];
      }
    }
  }

  return null;
}

// Turns a package.json version spec into a concrete semver version, or null if it can't be determined.
function specToVersion(packageName, spec, rootDir, depth) {
  if (typeof spec !== 'string' || depth > 3) {
    return null;
  }

  spec = spec.trim();

  if (spec.indexOf('catalog:') === 0) {
    return specToVersion(packageName, lookupCatalogSpec(packageName, spec, rootDir), rootDir, depth + 1);
  }

  if (spec.indexOf('npm:') === 0) {
    const at = spec.lastIndexOf('@');
    return at > 3 ? specToVersion(packageName, spec.slice(at + 1), rootDir, depth + 1) : null;
  }

  if (!semver.validRange(spec)) {
    // workspace:, file:, link:, git urls, tags like `latest`...
    return null;
  }

  try {
    // For `^18 || ^19` the lowest version is picked, the conservative choice
    return semver.minVersion(spec).version;
  } catch (e) {
    return null;
  }
}

function getInstalledVersion(packageName, dirs) {
  for (let i = 0; i < dirs.length; i++) {
    if (!dirs[i]) {
      continue;
    }
    const installed = readJsonSafe(path.resolve(dirs[i], 'node_modules', packageName, 'package.json'));
    if (installed && semver.valid(installed.version)) {
      return installed.version;
    }
  }
  return null;
}

/**
 * Resolves the version of a dependency of the user's project to a concrete semver string.
 * Looks in dependencies, devDependencies and peerDependencies, and understands ranges, npm: aliases,
 * `catalog:` specs (pnpm / yarn / bun) and falls back to the installed version in node_modules.
 * Returns null if the package is not found or its version can't be determined.
 * Prints a warning when the package is declared but its version can't be determined (not with quiet).
 */
function resolvePackageVersion(packageJson, packageName, currDir, quiet) {
  const baseDir = currDir || process.cwd();
  const rootDir = findMonorepoRoot(baseDir);
  const spec = ['dependencies', 'devDependencies', 'peerDependencies']
    .map((key) => packageJson && packageJson[key] && packageJson[key][packageName])
    .filter(Boolean)[0];

  const declared = spec && specToVersion(packageName, spec, rootDir, 0);
  if (declared) {
    return declared;
  }

  const installed = getInstalledVersion(packageName, [baseDir, rootDir]);
  if (installed) {
    return installed;
  }

  if (spec && !quiet) {
    printWarning(
      `Could not determine the version of ${packageName} from "${spec}" in package.json. Assuming a current version of ${packageName}.`,
    );
  }

  return null;
}

// Returns the major version of a dependency, or null if it can't be determined.
function getMainPackageVersion(packageJson, packageName, currDir) {
  const version = resolvePackageVersion(packageJson, packageName, currDir);
  return version ? semver.major(version) : null;
}

function getMainAngularVersion(packageJson, currDir) {
  const major = getMainPackageVersion(packageJson, '@angular/core', currDir);
  return major === null ? ASSUMED_MODERN_MAJOR : major;
}

function getPackageVersion(packageJson, packageName, currDir) {
  const dependencies = packageJson && packageJson.dependencies;
  const devDependencies = packageJson && packageJson.devDependencies;

  const declaredVersion = (dependencies && dependencies[packageName]) || (devDependencies && devDependencies[packageName]);

  if (declaredVersion) {
    return declaredVersion;
  }

  const baseDir = currDir || process.cwd();
  const installedPkgJson = path.resolve(baseDir, 'node_modules', packageName, 'package.json');

  if (fs.existsSync(installedPkgJson)) {
    try {
      const installedPkg = JSON.parse(fs.readFileSync(installedPkgJson, 'utf8'));
      return installedPkg.version || '';
    } catch (e) {
      return '';
    }
  }

  return '';
}

function getSassLoader(packageJson, currDir) {
  const nodeSassVersion = getPackageVersion(packageJson, 'node-sass', currDir);
  if (nodeSassVersion) {
    return {
      implementation: 'node-sass',
      version: nodeSassVersion,
      syntax: '@import',
    };
  }

  const sassVersion = getPackageVersion(packageJson, 'sass', currDir);
  const sassSemver = sassVersion && semver.coerce(sassVersion);
  const shouldUseImport = sassSemver && semver.lt(sassSemver, '1.23.0');

  return {
    implementation: sassVersion ? 'sass' : '',
    version: sassVersion || '',
    syntax: shouldUseImport ? '@import' : '@use',
  };
}

function getScssLoadStatement(packageJson, stylesheetPath, currDir) {
  return `${getSassLoader(packageJson, currDir).syntax} "${stylesheetPath}";`;
}

// Folders a project scan never enters: dependencies, git, build output and caches
const SCAN_SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'www',
  'coverage',
  '.angular',
  '.next',
  '.nuxt',
  '.output',
  '.svelte-kit',
]);
const SCAN_MAX_DEPTH = 6;
const SCAN_MAX_FILES = 3000;

/**
 * The first file in the project (relative to currDir, with forward slashes) that matches, or null.
 * Skips node_modules, .git and the build folders, at most 6 levels deep and 3000 candidate files.
 * @param {string} currDir
 * @param {{ candidate: (name: string) => boolean, match?: (fullPath: string) => boolean, skipDir?: (name: string) => boolean }} options
 *   candidate: which file names count (and are counted); match: a further check (the default: any candidate);
 *   skipDir: more folders to leave out
 */
function findProjectFile(currDir, options) {
  const match = options.match || (() => true);
  const skipDir = options.skipDir || (() => false);
  let seen = 0;

  function walk(dir, depth) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return null;
    }
    for (const entry of entries) {
      if (seen >= SCAN_MAX_FILES) {
        return null;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < SCAN_MAX_DEPTH && !SCAN_SKIP_DIRS.has(entry.name) && !skipDir(entry.name)) {
          const found = walk(full, depth + 1);
          if (found) {
            return found;
          }
        }
      } else if (entry.isFile() && options.candidate(entry.name)) {
        seen++;
        if (match(full)) {
          return path.relative(currDir, full).split(path.sep).join('/');
        }
      }
    }
    return null;
  }

  return walk(currDir, 0);
}

/**
 * Mobiscroll from a download in the project, or null: a mobiscroll.*.min.js file (the download packages' bundles,
 * e.g. src/lib/mobiscroll/js/mobiscroll.react.min.js), or an @mobiscroll package from a local file (what --no-npm
 * installs). The npm package's own copies are in node_modules, which is never scanned.
 * @returns {string|null} the file found, or 'package.json (@mobiscroll/x: file:...)'
 */
/**
 * How to run this CLI again, for the commands it prints: under npx (its cache, `_npx` in the path) there is no
 * `mobiscroll` command, so the output names `npx @mobiscroll/cli@latest` instead. dir: for tests, defaults to this file's.
 */
function cliCommand(dir) {
  return /[\\/]_npx[\\/]/.test(dir || __dirname) ? 'npx @mobiscroll/cli@latest' : 'mobiscroll';
}

function findDownloadedMobiscroll(currDir, packageJson) {
  const deps = Object.assign({}, packageJson && packageJson.devDependencies, packageJson && packageJson.dependencies);
  const local = Object.keys(deps).find((name) => name.indexOf('@mobiscroll/') === 0 && /^file:|\.tgz$/.test(String(deps[name])));
  if (local) {
    return `package.json (${local}: ${deps[local]})`;
  }
  return findProjectFile(currDir, { candidate: (name) => /^mobiscroll\.[\w.-]+\.min\.js$/i.test(name) });
}

function findMonorepoRoot(currDir) {
  const maxLevels = 5;
  let currentDir = currDir || process.cwd();

  for (let i = 0; i < maxLevels; i++) {
    // Check for npm/yarn workspaces
    const pkgJsonPath = path.join(currentDir, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
        if (pkg.workspaces) {
          return currentDir;
        }
      } catch (e) {
        // Continue searching
      }
    }

    // Check for pnpm root markers
    if (fs.existsSync(path.join(currentDir, 'pnpm-workspace.yaml')) || fs.existsSync(path.join(currentDir, 'pnpm-lock.yaml'))) {
      return currentDir;
    }

    // Move up one level
    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      // Reached filesystem root
      break;
    }
    currentDir = parentDir;
  }

  return null;
}

/**
 * After the trial package is installed: whether it will work. The registry's licence check returns the account's trial
 * (Trial: 'active' / 'expired' / 'none', TrialValid: its end) and whether the account is a team npm user (NpmUser); the
 * trial package only runs with an active trial ("Trial not found" without one). SignInTrial: 'starting' when this run's
 * approval opened the person's trial starter in the browser (an account with no licence and no trial; the trial starts
 * in that tab, so the registry can still say 'none' here). Nothing is printed when the registry doesn't send Trial (an
 * older registry, or the api.mobiscroll.com fallback), unless the trial is starting.
 */
function printTrialStatus(data) {
  if (!data) {
    return;
  }
  const end = data.TrialValid
    ? new Date(data.TrialValid).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    : '';
  const starter = chalk.gray('https://mobiscroll.com/accounttrialstarter');
  if (data.NpmUser && data.Trial !== 'active') {
    // A trial installed as the team npm user (approved as the team, or its secret): it can't have a trial
    printWarning(
      `You're signed in as your team's npm user, which can't have a free trial, so the trial package will show "Trial not found" in your app. Trials run on your personal account: run ${chalk.gray(
        cliCommand() + ' login',
      )}, choose Myself on the approve page, then run this command again.`,
    );
  } else if (data.SignInTrial === 'starting' && data.Trial !== 'active') {
    printFeedback(
      `Your free trial starts in the browser tab the approval opened. If your app shows "Trial not found", start it here (sign in with the same account): ${starter}`,
    );
  } else if (!data.Trial) {
    return;
  } else if (data.Trial === 'none') {
    printWarning(
      `Your account hasn't started a free trial yet, so the trial package will show "Trial not found" in your app. Start the trial (sign in with the same account): ${starter}, then reload your app. Already started it? Your app works right away; this message can still show here for a few minutes.`,
    );
  } else if (data.Trial === 'expired') {
    printWarning(
      `Your free trial ended${end ? ' on ' + end : ''}, so the trial package won't work in your app. To extend it, write to us at ${chalk.gray(
        'support@mobiscroll.com',
      )} or go to ${chalk.gray('https://mobiscroll.com/contact')}. Or buy a license: ${chalk.gray('https://mobiscroll.com/pricing')}`,
    );
  } else if (data.Trial === 'active' && end) {
    printFeedback(`Your free trial is active until ${end}.`);
  }
}

module.exports = {
  printTrialStatus,
  cliCommand,
  checkTypescriptVersion: (packageJson) => {
    var version = (packageJson.devDependencies ? packageJson.devDependencies.typescript : '') || packageJson.dependencies.typescript;

    var v = shapeVersionToArray(version);

    if (v[0] < 2 || (v[0] == 2 && v[1] < 2)) {
      printWarning(
        `Your app's TypeScript version is older then the minimum required version for Mobiscroll. (${version} < 2.2.0) Please update your project's Typescript version. (You can update the following way: $ npm install typescript@latest)`,
      );
      return false;
    }

    if (v.length === 0) {
      printWarning(
        `No TypeScript version was found in the package.json. The TypeScript >= 2.2.0 is required for the @mobiscroll/angular package.`,
      );
    }

    return true;
  },
  installMobiscrollLite: function (framework, version, callback) {
    framework = framework.indexOf('ionic') > -1 ? 'angular' : framework;
    runCommand(`npm install @mobiscroll/${framework}-lite@${version || 'latest'}`, true).then(() => {
      printFeedback(`The lite version of Mobiscroll for ${framework} installed.`);
      callback();
    });
  },
  removeUnusedPackages: function (framework, packageJsonLocation, isTrial, isLite, callback, noNpm) {
    framework = framework.indexOf('ionic') > -1 ? 'angular' : framework;

    var changed,
      packageName = `@mobiscroll/${framework}`,
      trialPackageName = packageName + '-trial',
      litePackageName = `@mobiscroll/${framework}-lite`,
      packageJson = JSON.parse(fs.readFileSync(packageJsonLocation, 'utf8')); // TODO: check if packageJsonLocation exists, because curently there is an ugly error

    if (noNpm) {
      // delete the mobiscroll references if it was installed from a local file system
      delete packageJson.dependencies[trialPackageName];
      delete packageJson.dependencies[packageName];
      delete packageJson.dependencies[litePackageName];
      changed = true;
    } else if (packageJson && packageJson.dependencies) {
      if (!isTrial && packageJson.dependencies[trialPackageName]) {
        changed = true;
        // Remove mobiscroll-trial package from package.json if the licenced version is installed
        delete packageJson.dependencies[trialPackageName];
      } else if (isTrial && packageJson.dependencies[packageName]) {
        changed = true;
        // Remove mobiscroll package from package.json if the trial version is installed
        delete packageJson.dependencies[packageName];
      }

      if (!isLite && packageJson.dependencies[litePackageName]) {
        changed = true;
        // delete lite package
        delete packageJson.dependencies[litePackageName];
      }
    }

    if (changed) {
      writeToFile(packageJsonLocation, JSON.stringify(packageJson, null, 4), callback);
    } else {
      callback();
    }
  },
  /**
   * options: { password, noWait, nonInteractive } - see login()
   */
  checkMbscNpmLogin: (isTrial, useGlobalNpmrc, proxy, framework, installVersion, callback, options) => {
    options = options || {};
    // A browser sign-in in this run: whether its approval opened the person's trial starter (trial: 'starting')
    let signIn = null;
    printFeedback('Checking logged in status...');
    // check if the user is already logged in
    runCommand('npm whoami --registry=' + mbscNpmUrl + (proxy ? ' --proxy ' + proxy : ''), false, true)
      .then(
        (userName) => {
          if (userName) {
            userName = userName.trim();
            console.log(`  Logged in as ${userName}`);
            return userName;
          }
          console.log(`  Logging in to the Mobiscroll NPM registry...`);
          return login(
            useGlobalNpmrc,
            proxy,
            Object.assign({}, options, { framework, trial: isTrial, onSignIn: (result) => (signIn = result) }),
          );
        },
        (err) => {
          console.log('Login error' + err);
        },
      )
      .then((userName) => {
        getApiKey(userName, proxy, framework, installHandler);

        function installHandler(data) {
          const instVersion = installVersion || data.LatestVersion;
          // For printTrialStatus: the approval in this run opened the person's trial starter (agent_operations/0090)
          if (data && signIn && signIn.trial) {
            data.SignInTrial = signIn.trial;
          }

          if (data.HasAccess === false && data.License !== '') {
            if (data.License === 'complete') {
              printWarning(
                `Looks like your maintenance agreement expired. You can check and renew your maintenance from your account at: ${chalk.gray(
                  'https://mobiscroll.com/account/licenses',
                )}`,
              );
            } else {
              printWarning(
                `Looks like you don't have access to ${chalk.gray(
                  '@mobiscroll/' + framework,
                )} or your maintenance agreement is expired. Make sure to double check your license and/or renew your maintenance agreement from your account: ${chalk.gray(
                  'https://mobiscroll.com/account/licenses',
                )}`,
              );
            }

            if (data.License === 'component') {
              printWarning(
                `With a Component license the CLI can't install from NPM. Go to ${chalk.gray(
                  'https://download.mobiscroll.com',
                )}, manually download the package, copy it into your project and run the same command with the ${chalk.gray(
                  '--no-npm',
                )} flag.`,
              );
              printWarning(`If you wish to use NPM installs, you can always upgrade to the Framework or Complete license.`);
            }

            printWarning(
              `In case there's any trouble, submit a support ticket from: ${chalk.gray('https://mobiscroll.com/account/supporttickets')}`,
            );

            if (options.nonInteractive) {
              // --yes or no terminal (an agent, a script): no question, the trial goes on right away. The line says why,
              // so an agent can tell the person to buy or renew. A person in a terminal is still asked (below).
              printWarning(
                `No active licence for ${chalk.gray('@mobiscroll/' + framework)}: installing the trial. Buy or renew at ${chalk.gray(
                  'https://mobiscroll.com/account/licenses',
                )}`,
              );
              callback(data.userName, true, data);
              return;
            }

            inquirer
              .prompt({
                type: 'input',
                name: 'confirm',
                message: `Would you like to install the trial version? (y/N)`,
                default: 'N',
              })
              .then((answer) => {
                if (answer.confirm.toLowerCase() == 'y') {
                  callback(data.userName, true, data);
                } else {
                  process.exit();
                }
              });
          } else {
            if (data.HasAccess) {
              if (!data.NpmUser && !data.NpmUserNoWarn) {
                if (data.NpmUserSet) {
                  // A personal token works for installs: warn, but don't stop (no password prompt anymore)
                  printWarning(
                    `Your team installs through its team NPM user, but you are signed in as ${userName}. To switch, run ${chalk.gray(
                      cliCommand() + ' login',
                    )} and pick the team NPM user on the approve page.`,
                  );
                } else {
                  printNpmWarning(
                    'team access not set up',
                    `Looks like you don't have team NPM access configured. Please head on over to your account page to set it up: ${chalk.gray(
                      'https://mobiscroll.com/account/licenses#npm-user-setup',
                    )}\n`,
                  );
                }
              }
            }
            callback(
              userName,
              data.LatestVersion && !isTrial
                ? semver.gt('3.2.4', semver.valid(instVersion) ? instVersion : semver.coerce(instVersion))
                : true,
              data,
            );
          }
        }
      });
  },

  installMobiscroll: (config, callback) => {
    var framework = config.projectType,
      currDir = config.currDir,
      isTrial = config.useTrial,
      installVersion = config.mobiscrollVersion,
      proxy = config.proxyUrl,
      packageJson = config.packageJson,
      npmFlag = config.legacyPeerFlag,
      frameworkName = '',
      mainVersion;
    const package = config.package;
    const dependencies = packageJson && packageJson.dependencies;

    switch (framework) {
      case 'ionic':
        frameworkName =
          dependencies && dependencies['@ionic/react'] ? 'react' : dependencies && dependencies['@ionic/vue'] ? 'vue' : 'angular';
        break;
      default:
        frameworkName = framework;
        break;
    }

    let isIvy = false;
    if (frameworkName === 'angular' && packageJson) {
      isIvy = getMainAngularVersion(packageJson, currDir) >= 13;
    }

    let isReactNext = false;

    if (frameworkName === 'react' && packageJson) {
      const reactMajor = getMainPackageVersion(packageJson, 'react', currDir);
      isReactNext = reactMajor === null || reactMajor >= 18;
    }

    if (!semver.valid(installVersion)) {
      mainVersion = installVersion;
    }

    getMobiscrollVersion(proxy, mainVersion, (version) => {
      const usePnpm = testPnpm(currDir);
      const useYarn = !usePnpm && testYarn(currDir);
      const isYarn2 = useYarn && semver.gte(useYarn, '2.0.0');
      if (mainVersion) {
        installVersion = version;
      }

      const packageManagerName = usePnpm ? 'pnpm' : useYarn ? `yarn (v${useYarn.trim()})` : 'npm';
      printLog(`Detected package manager: ${packageManagerName}`);

      isIvy = isIvy && semver.gte(installVersion || version, '5.23.0');
      isReactNext = isReactNext && semver.gte(installVersion || version, '5.30.0');
      const isV6 = semver.gte(installVersion || version, '6.0.0');
      // For v6+: Package name renames
      // angular-ivy -> angular (Angular 13+)
      // angular -> angular-legacy (Angular 9-12)
      // react-next -> react (React 18+)
      // react -> react-legacy (React <18)
      let suffix = '';
      if (isV6) {
        if (frameworkName === 'angular') {
          suffix = isIvy ? '' : '-legacy';
        } else if (frameworkName === 'react') {
          suffix = isReactNext ? '' : '-legacy';
        }
      } else {
        // Pre-v6: use -ivy and -next suffixes
        suffix = (isReactNext ? '-next' : '') + (isIvy ? '-ivy' : '');
      }

      let pkgName = package + suffix + (isTrial ? '-trial' : ''),
        command;

      if (isYarn2) {
        updateAuthTokenInYarnrc(currDir);
      }

      let installCmd = usePnpm ? 'pnpm add' : useYarn ? 'yarn add' : 'npm install';
      if (isV6) {
        // v6+: normalize package modifiers away so the alias stays framework-stable.
        const baseAliasName = package
          .replace(/^datepicker-/, '')
          .replace(/-trial$/, '')
          .replace(/-legacy$/, '');
        const aliasPackageName = `@mobiscroll/${baseAliasName}`;
        const targetPackageName = `@mobiscroll/${pkgName}`;

        if (aliasPackageName === targetPackageName) {
          command = `${installCmd} ${targetPackageName}@${installVersion || version}`;
        } else {
          command = `${installCmd} ${aliasPackageName}@npm:${targetPackageName}@${installVersion || version}`;
        }
        command =
          aliasPackageName === targetPackageName
            ? `${installCmd} ${targetPackageName}@${installVersion || version}`
            : `${installCmd} ${aliasPackageName}@npm:${targetPackageName}@${installVersion || version}`;
      } else {
        // Pre-v6: trial packages are still installed behind the framework package name.
        if (isTrial) {
          command = `${installCmd} @mobiscroll/${frameworkName}@npm:@mobiscroll/${pkgName}@${installVersion || version}`;
        } else if (isIvy) {
          command = `${installCmd} @mobiscroll/angular@npm:@mobiscroll/${pkgName}@${installVersion || version}`;
        } else if (isReactNext) {
          command = `${installCmd} @mobiscroll/react@npm:@mobiscroll/${pkgName}@${installVersion || version}`;
        } else {
          command = `${installCmd} @mobiscroll/${pkgName}@${installVersion || version}`;
        }
      }

      if (proxy) {
        command += ' --proxy ' + proxy;
      }

      if (npmFlag) {
        command += ' --legacy-peer-deps';
      }

      // Skip node warnings
      if (usePnpm) {
        printFeedback('Updating registry configuration for Mobiscroll...');
        runCommand('pnpm install', true)
          .then(addPackage)
          .catch((reason) => {
            printError('Could not run pnpm install.\n\n' + reason);
          });
      } else {
        addPackage();
      }
      function addPackage() {
        printFeedback(`Installing packages via ${usePnpm ? 'pnpm' : useYarn ? 'yarn' : 'npm'}...`);
        runCommand(command, true)
          .then((out) => {
            // let version = /@mobiscroll\/[a-z]+@([0-9a-z.-]+)/gmi.exec(out)[1]; // TODO handle when the npm install didn't return the package name and the version
            printFeedback(`Mobiscroll for ${framework} installed.`);
            callback(installVersion || version);
          })
          .catch((reason) => {
            printError('Could not install Mobiscroll.\n\n' + reason);
          });
      }
    });
  },
  packMobiscroll: (packLocation, currDir, framework, useYarn, version, callback) => {
    process.chdir(packLocation); // change directory to node modules folder
    console.log(`${chalk.green('>')} changed current directory to ${packLocation}. \n`);

    runCommand(`${useYarn ? 'yarn pack' : 'npm pack'}`, true).then(() => {
      // run npm pack which will generate the mobiscroll package
      fs.readdir(packLocation, function (err, files) {
        if (err) {
          printError('Could not access to the directory files.\n\n' + err);
          return;
        }
        let mbscPackage = files.filter((f) => {
          const rgx = new RegExp('mobiscroll-[a-z]+-v?' + version + '.tgz');
          return rgx.test(f);
        });

        if (mbscPackage.length) {
          // set the current directory back to the default
          process.chdir(currDir);

          callback(mbscPackage[0]);
        }
      });
    });
  },
  importModules: (moduleLocation, moduleName, mbscFileName, isStandaloneComponent) => {
    console.log(`  Adding module loading scripts to ${chalk.grey(moduleName)}`);

    // Modify *.module.ts add necessary modules
    if (fs.existsSync(moduleLocation)) {
      try {
        let data = fs.readFileSync(moduleLocation, 'utf8').toString();

        if (data.indexOf('MbscModule') === -1) {
          // Add angular module imports which are needed for mobiscroll
          data = importModule('FormsModule', '@angular/forms', data, isStandaloneComponent);
          data = importModule('MbscModule', mbscFileName, data, isStandaloneComponent);

          writeToFile(moduleLocation, data);
        }
      } catch (err) {
        printError('There was an error during reading app.module.ts. \n\nHere is the error message:\n\n' + err);
        return;
      }
    } else {
      console.log(`  Could not find module in the following location: ${chalk.grey(moduleLocation)}`);
      return false;
    }

    return true;
  },
  deleteFolder: deleteFolderRecursive,
  npmUrl: mbscNpmUrl,
  run: runCommand,
  runSync: runCommandSync,
  writeToFile,
  shapeVersionToArray,
  getMobiscrollVersion,
  printFeedback,
  printWarning,
  printError,
  printLog,
  checkMeteor,
  login,
  cancelRegistryToken,
  testYarn,
  appendContentToFile,
  checkAngularStandaloneComponent,
  updateAuthTokenInYarnrc,
  getMainAngularVersion,
  getMainPackageVersion,
  resolvePackageVersion,
  getSassLoader,
  getScssLoadStatement,
  findMonorepoRoot,
  findProjectFile,
  findDownloadedMobiscroll,
};
