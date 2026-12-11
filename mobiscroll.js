#!/usr/bin/env node

const program = require('commander');
const inquirer = require('inquirer');
const fs = require('fs');
const utils = require('./src/utils.js');
const configIonic = require('./src/configIonic.js').configIonic;
const configAngular = require('./src/configAngular.js').configAngular;
const configStylesheet = require('./src/configStylesheet.js');
const configAiSetup = require('./src/configAiSetup.js');
const frameworkSupport = require('./src/frameworkSupport.js');
const chalk = require('chalk');
const path = require('path');
const helperMessages = require('./src/helperMessages.js');
const help = require('./src/help.js');
const ncp = require('ncp').ncp;
const figlet = require('figlet');
const os = require('os');
const semver = require('semver');
const getMainAngularVersion = utils.getMainAngularVersion;

var isNpmSource = true;
var isTrial = false;
var isLite = false;
var isLazy = false;
var legacyPeerFlag = false;
var run = utils.run;
var printFeedback = utils.printFeedback;
//var printError = utils.printError;
var printWarning = utils.printWarning;
var localCliVersion = require('./package.json').version;
var mobiscrollVersion = null;
var useGlobalNpmrc = false;
var proxyUrl = '';
var useScss = undefined;
var startIoncVesrion = '';
var isYes = false;
var usePasswordLogin = false;
var useNoWait = false;
var skipAiSetup = false;

process.env.HOME = process.env.HOME || ''; // fix npm-cli-login plugin on windows

// --yes, or no terminal to type into (most AI agents and scripts): never prompt, use the safe default or stop
function isNonInteractive() {
  return isYes || !process.stdin.isTTY || !process.stdout.isTTY;
}

function loginOptions() {
  return { password: usePasswordLogin, noWait: useNoWait, nonInteractive: isNonInteractive() };
}

function checkUpdate(proxy) {
  let proxyParam = '';
  if (proxy) {
    proxyParam = ' --proxy ' + proxy;
  }
  return new Promise((resolve) => {
    run('npm show @mobiscroll/cli version' + proxyParam, true, true, true).then((npmCliVersion) => {
      // get the mobiscroll cli version from npm

      if (npmCliVersion) {
        npmCliVersion = npmCliVersion.trim();

        if (localCliVersion != npmCliVersion && utils.cliCommand() !== 'mobiscroll') {
          // run by npx from its cache: never install globally, the npx command with @latest is the update
          printWarning(
            `This is the Mobiscroll CLI ${localCliVersion} from npx's cache; the newest is ${npmCliVersion}. To use it, run the command with ${chalk.gray(
              utils.cliCommand(),
            )}.`,
          );
          resolve();
        } else if (localCliVersion != npmCliVersion && isNonInteractive()) {
          printWarning(
            `The Mobiscroll CLI has an update available (${localCliVersion} => ${npmCliVersion}). To install it, run ${chalk.gray(
              'npm install -g @mobiscroll/cli@latest',
            )}`,
          );
          resolve();
        } else if (localCliVersion != npmCliVersion) {
          // if the two versions are not equal ask for update
          inquirer
            .prompt({
              type: 'input',
              name: 'update',
              message: `The Mobiscroll CLI has an update available (${localCliVersion} => ${npmCliVersion})! Would you like to install it? (Y/n)`,
              default: 'y',
            })
            .then((answer) => {
              if (answer.update.toLowerCase() == 'y') {
                run('npm install -g @mobiscroll/cli@latest' + proxyParam).then(() => {
                  printFeedback(`Updated Mobiscroll CLI to ${npmCliVersion}! \n\nPlease re-run your command!\n`);
                  process.exit();
                });
              } else {
                console.log(`Skipping the installation of the latest Mobiscroll CLI version.`);
                resolve();
              }
            });
        } else {
          // No CLI update found continuing the installation...
          resolve();
        }
      } else {
        utils.printWarning(
          `It looks like the CLI couldn't determine the installed cli version. This problem might indicate npm problems on your system. You can update it manually by running the ${chalk.gray(
            'npm install npm@latest -g',
          )} `,
        );
        console.log(`${chalk.magenta('\nIf the problem persists get in touch at support@mobiscroll.com.')}`);
        resolve();
      }
    });
  });
}

function notLoggedInFeedback() {
  printFeedback(`You are not logged in to the Mobiscroll npm registry ${useGlobalNpmrc ? 'globally' : 'locally'}!\n`);
  if (!useGlobalNpmrc) {
    console.log(
      `${chalk.yellow(
        'Please Note:',
      )} If you are logged in globally you will have to use the -g/--global flag with this command.\n\nUsage: ${chalk.gray(
        utils.cliCommand() + ' logout -g',
      )}`,
    );
  }
}

function removeTokenFromNpmrc(currDir) {
  const npmrcPath = path.resolve(currDir, '.npmrc');
  const yarnRcPath = path.resolve(currDir, '.yarnrc.yml');
  if (fs.existsSync(npmrcPath)) {
    // cancel the token on the registry first (personal tokens only), then remove it from the file
    utils.cancelRegistryToken(npmrcPath, proxyUrl).then((result) => {
      const original = fs.readFileSync(npmrcPath).toString();
      if (original.length > 5) {
        // there is difference in the format of the auth token
        // the registry's host (utils.npmUrl)
        const host = utils.npmUrl
          .replace(/^https?:\/\//, '')
          .replace(/\/$/, '')
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regexNpmFormat = new RegExp('\\/\\/' + host + '\\/:_authToken=.+\\s\\S+' + host + '\\/?', 'gim');
        const regexCliFormat = new RegExp('@mobiscroll:registry=https?:\\/\\/' + host + '(\\/?)\\s+(\\S+)$', 'gim');
        const content = original.replace(regexCliFormat, '').replace(regexNpmFormat, '');

        if (content !== original) {
          utils.writeToFile(npmrcPath, content, () => {
            printFeedback('Successful logout!\n');
            if (result.teamToken) {
              // the registry doesn't cancel a team npm user's token: teammates and CI may use it
              printWarning(`This was a team token: it still works elsewhere. Cancel it on ${result.tokensUrl} if needed.\n`);
            }
          });
        } else {
          notLoggedInFeedback();
        }
      } else {
        notLoggedInFeedback();
      }

      if (fs.existsSync(yarnRcPath)) {
        utils.updateAuthTokenInYarnrc(currDir, true);
      }
    });
  } else {
    console.log(`No${useGlobalNpmrc ? ' global' : ' local'} .npmrc file found.`);
    notLoggedInFeedback();
  }
}

function handleScss() {
  useScss = true;
}

function handleCss() {
  useScss = false;
}

function handleProxy(url) {
  proxyUrl = url;
}

function handleTrial() {
  isTrial = true;
}

function handleLite() {
  isLite = true;
}

function handleNpmInstall() {
  isNpmSource = false;
}

function handleLegacyPeerFlags() {
  legacyPeerFlag = true;
}

function handleMobiscrollVersion(vers) {
  mobiscrollVersion = vers;
}

function handleStartIonicVersion(version) {
  startIoncVesrion = version;
}

function handleGlobalInstall() {
  useGlobalNpmrc = true;
}

function handleYes() {
  isYes = true;
}

function handlePasswordLogin() {
  usePasswordLogin = true;
}

function handleNoWait() {
  useNoWait = true;
}

function handleSkipAiSetup() {
  skipAiSetup = true;
}

function config(settings, callback) {
  var packageJson = settings.packageJson;

  if (!packageJson) {
    try {
      packageJson = require(settings.packageJsonLocation);
      settings.packageJson = packageJson;
    } catch (err) {
      utils.printError('Could not open package.json file.\n\n' + err);
    }
  }

  let projectType = settings.projectType;
  utils.checkMeteor(packageJson, settings.currDir, projectType);

  switch (projectType) {
    case 'angular':
      settings.isIonicApp = false;
      configAngular(settings, callback);
      break;
    case 'angularjs':
      break;
    case 'ionic':
      settings.isLazy = isLazy;
      configIonic(settings, callback);
      break;
    case 'react':
    case 'vue':
      // the stylesheet; the component import, the docs and the examples are in the next-steps block (finishConfig)
      settings.stylesheet = configStylesheet.addStylesheet(settings);
      if (callback) {
        callback();
      }
      break;
    case 'jquery':
    case 'javascript': {
      // no bundler to rely on: nothing is written, the next-steps block names the line (with --no-npm: nothing)
      if (settings.isNpmSource !== false) {
        settings.stylesheet = configStylesheet.checkStylesheet(settings);
      }
      if (callback) {
        callback();
      }
      break;
    }
  }
}

/**
 * The end of `mobiscroll config`, once: whether the installed trial will work, the AI setup, then the next-steps block
 * (the same for a person and an agent: which one reads the output can't be told reliably). data: the licence check's
 * answer, if any.
 */
function finishConfig(settings, data) {
  if (settings.finished) {
    return; // some Ionic paths call back more than once
  }
  settings.finished = true;
  if (settings.useTrial && data) {
    utils.printTrialStatus(data);
  }
  // below the framework's minimum for the installed Mobiscroll version: one warning (src/frameworkSupport.js)
  const support = frameworkSupport.checkProject(settings);
  if (support) {
    printWarning(support.warning);
  }
  configAiSetup.configStep(settings, { interactive: !isNonInteractive(), prompt: inquirer.prompt }).then((aiSetup) => {
    helperMessages.nextSteps({
      framework: settings.framework || settings.projectType,
      version: settings.mobiscrollVersion,
      isLite: settings.isLite,
      isNpmSource: settings.isNpmSource,
      useTrial: settings.useTrial,
      trial: data && data.Trial,
      trialStarting: !!(data && data.SignInTrial === 'starting'),
      npmUser: !!(data && data.NpmUser),
      stylesheet: settings.stylesheet,
      manualSetup: settings.manualSetup,
      download: settings.download,
      support,
      aiSetup,
      cliCommand: utils.cliCommand(),
    });
  });
}

/** `mobiscroll ai-setup [framework]`: the AI setup on its own. Running it is the answer, so it never asks. */
function handleAiSetup(type) {
  const currDir = process.cwd();
  const packageJsonLocation = path.resolve(currDir, 'package.json');
  let packageJson = null;
  try {
    packageJson = fs.existsSync(packageJsonLocation) ? JSON.parse(fs.readFileSync(packageJsonLocation, 'utf8')) : null;
  } catch (e) {
    packageJson = null;
  }
  const types = ['angular', 'ionic', 'javascript', 'jquery', 'react', 'vue'];
  if (type && types.indexOf(type) === -1) {
    printWarning(`Unknown type: ${type}. Use one of: ${types.join(', ')}, or leave it out to detect it from package.json.`);
    process.exitCode = 1;
    return;
  }
  // Ionic: the note names the framework underneath
  const framework = type && type !== 'ionic' ? type : configAiSetup.detectFramework(packageJson);
  const result = configAiSetup.runAiSetup({ currDir, framework });
  printFeedback(
    result.manual.length
      ? 'AI setup done, with the steps above left to do by hand.'
      : result.written.length
        ? 'AI setup done. Restart your AI coding agent or editor so it loads the Mobiscroll MCP server.'
        : 'AI setup: everything was already in place.',
  );
}

function cloneProject(url, type, framework, name, newAppLocation, gitOptions, callback) {
  utils.printLog(`Cloning ${type} demo app from git: ${url}`);
  utils
    .run('git clone ' + url + ' ' + name, true)
    .then(() => {
      utils.printLog(`Repository cloned successfully.`);
      process.chdir(newAppLocation); // change directory to node modules folder
      console.log(`Installing dependencies may take several minutes:\n`);

      utils.checkMbscNpmLogin(
        isTrial,
        useGlobalNpmrc,
        proxyUrl,
        framework,
        mobiscrollVersion,
        (userName, useTrial, data) => {
          let configObject = {
            projectType: type.replace('-ts', ''),
            currDir: newAppLocation,
            userName,
            useTrial,
            mobiscrollVersion: 5,
            proxyUrl,
            package: type.replace('-ts', ''),
            nonInteractive: isNonInteractive(),
          };

          try {
            packageJson = require(path.resolve(newAppLocation, 'package.json'));
            configObject.packageJson = packageJson;
          } catch (err) {
            utils.printError('Could not open package.json file.\n\n' + err);
          }

          utils.installMobiscroll(configObject, () => {
            if (callback) {
              callback();
            }
            if (useTrial) {
              utils.printTrialStatus(data);
            }
          });
        },
        loginOptions(),
      );
    })
    .catch((err) => {
      utils.printError('Could not clone starter project from git.\n\n' + err);
    });
}

function askStyleSheetType(version, useScss, config, callback) {
  var skipQuestion = false;
  var localScss = undefined;
  var isIonic = config.projectType === 'ionic' && config.framework !== 'react';
  var globalScssPath = path.resolve(config.currDir, 'src', isIonic ? 'global.scss' : 'styles.scss');
  var isGlobalScss = fs.existsSync(globalScssPath);

  if (useScss === undefined && config.packageJson) {
    var isOldIonic =
      config.packageJson.dependencies && config.packageJson.dependencies['ionic-angular'] !== undefined; /* ionic version 2/3*/

    // ionic && angular cli
    if ((config.projectType === 'angular' || config.projectType === 'ionic') && !isOldIonic) {
      let checkStyleLoaded = isGlobalScss && fs.readFileSync(globalScssPath, 'utf8').toString();

      if (isGlobalScss && checkStyleLoaded && checkStyleLoaded.indexOf('mobiscroll') !== -1) {
        skipQuestion = true;
        localScss = true;
      } else {
        skipQuestion = !isGlobalScss; // only ask if the angular project was set up with scss
        localScss = false;
        if (isIonic && fs.existsSync(path.resolve(config.currDir, 'angular.json'))) {
          checkStyleLoaded = fs.readFileSync(path.resolve(config.currDir, 'angular.json'), 'utf8').toString();
          skipQuestion = checkStyleLoaded && checkStyleLoaded.indexOf('mobiscroll') !== -1;
          localScss = false;
        }
      }
    }
  }

  if (config.projectType === 'jquery' || config.projectType === 'javascript') {
    skipQuestion = true;
  }

  // only ask the scss install if the version is larger then 4.7.0
  if (semver.gte(version, '4.7.0') && useScss === undefined && !skipQuestion && isNonInteractive()) {
    // the question's default, without asking
    console.log(`\nUsing ${isIonic ? 'SCSS' : 'CSS'} stylesheets. Pass ${chalk.gray('--scss')} or ${chalk.gray('--css')} to choose.`);
    if (callback) {
      callback(isIonic);
    }
  } else if (semver.gte(version, '4.7.0') && useScss === undefined && !skipQuestion) {
    let choices = ['CSS', 'SCSS'];
    console.log('\n');
    inquirer
      .prompt({
        type: 'list',
        name: 'stylesheet',
        message: `Which stylesheet format would you like to use?`,
        default: isIonic ? 'SCSS' : 'CSS',
        choices: isIonic ? choices.reverse() : choices,
      })
      .then((answer) => {
        if (callback) {
          callback(answer.stylesheet === 'SCSS');
        }
      });
  } else {
    if (callback) {
      callback(localScss || useScss);
    }
  }
}

function startProject(url, type, framework, name, gitOptions, callback) {
  printFeedback('Mobiscroll start command started.');

  var currDir = process.cwd(), // get the directory where the mobiscroll command was executed
    newAppLocation = path.resolve(currDir, name);

  if (fs.existsSync(newAppLocation) && isNonInteractive()) {
    utils.printError(`The directory .\\${name} already exists. Run the command again with another project name.`);
  } else if (fs.existsSync(newAppLocation)) {
    inquirer
      .prompt({
        type: 'input',
        name: 'confirm',
        message: `The directory .\\${chalk.gray(name)} exists. Would you like to overwrite the directory with this new project?(y/N)`,
        default: 'N',
      })
      .then((answer) => {
        if (answer.confirm.toLowerCase() == 'y') {
          utils.deleteFolder(newAppLocation); // delete the app with the same name
          cloneProject(url, type, framework, name, newAppLocation, gitOptions, callback);
        } else {
          console.log(`Not erasing existing project in .\\${name}`);
          return;
        }
      });
  } else {
    cloneProject(url, type, framework, name, newAppLocation, gitOptions, callback);
  }
}

function createProject(type, name) {
  const printNextSteps = (name, runCmd) => {
    printFeedback(`
Done. Now run:

  ${chalk.gray(`cd ${name}`)}
  ${chalk.gray(runCmd || 'npm run dev')}
      `);
  };
  switch (type) {
    case 'angular':
      startProject('https://github.com/acidb/mobiscroll-demos-angular', type, 'angular', name, undefined, () => {
        printNextSteps(name, 'ng s -o');
      });
      break;
    case 'react':
      startProject('https://github.com/acidb/mobiscroll-demos-react', type, 'react', name, undefined, () => {
        printNextSteps(name, 'npm run dev');
      });
      break;
    case 'react-ts':
      startProject('https://github.com/acidb/mobiscroll-demos-react-ts', type, 'react', name, undefined, () => {
        printNextSteps(name, 'npm run dev');
      });
      break;
    case 'vue':
      startProject('https://github.com/acidb/mobiscroll-demos-vue', type, 'vue', name, undefined, () => {
        printNextSteps(name, 'npm run dev');
      });
      break;
    case 'vue-ts':
      startProject('https://github.com/acidb/mobiscroll-demos-vue-ts', type, 'vue', name, undefined, () => {
        printNextSteps(name, 'npm run dev');
      });
      break;
    case 'javascript':
      startProject('https://github.com/acidb/mobiscroll-demos-javascript', type, 'javascript', name, undefined, () => {
        printNextSteps(name, 'npm run dev');
      });
      break;
    case 'jquery':
      startProject('https://github.com/acidb/mobiscroll-demos-jquery', type, 'jquery', name, undefined, () => {
        printNextSteps(name, 'npm run dev');
      });
      break;
    default:
      printWarning(
        'No valid project type was specified. Currently the following project types are supported: [ angular, react, vue, vue-ts, javascript, jquery ]',
      );
      break;
  }
}

function handleStart(type, name) {
  if (!name && isNonInteractive()) {
    utils.printError(`Pass a project name: ${chalk.gray(`${utils.cliCommand()} start ${type || '<type>'} <name>`)}`);
  } else if (!name) {
    inquirer
      .prompt([
        {
          type: 'input',
          name: 'projectName',
          message: 'What would you like to name your project:',
          validate: function validateProjectName(name) {
            return name !== '';
          },
        },
      ])
      .then((answer) => {
        createProject(type, answer.projectName);
      });
  } else {
    createProject(type, name);
  }
}

function handleConfig(projectType) {
  if (!projectType) {
    printWarning(
      'Please specify the project type. [ionic, angular, javascript, jquery, react, vue] \n\nFor more information please run the ' +
        chalk.gray(utils.cliCommand() + ' config --help') +
        ' command.',
    );
    return;
  }

  checkUpdate(proxyUrl).then(() => {
    var framework = projectType,
      jsFileName = `@mobiscroll/angular${isLite ? '-lite' : ''}`,
      cssFileName = `../node_modules/@mobiscroll/angular${isLite ? '-lite' : ''}/dist/css/mobiscroll.min.css`,
      currDir = process.cwd(), // get the directory where the mobiscroll command was executed
      packageJsonLocation = path.resolve(currDir, 'package.json'),
      packageJson = '';

    // check if package.json is in the current directory
    if (!fs.existsSync(packageJsonLocation)) {
      printWarning("There is no package.json in this directory.\nPlease run this command in the project's root directory!");
      process.exit();
    }

    if (packageJsonLocation) {
      try {
        packageJson = require(packageJsonLocation);
      } finally {
        const dependencies = packageJson.dependencies || {};
        framework =
          projectType == 'ionic' ? (dependencies['@ionic/react'] ? 'react' : dependencies['@ionic/vue'] ? 'vue' : 'angular') : projectType;
      }
    }

    printFeedback('Mobiscroll configuration started.');

    // Mobiscroll from a download: the npm package would be a second copy, so nothing is installed (no sign-in either).
    // The AI setup and the next steps still run. --no-npm is the download flow itself, so it isn't checked there.
    if (isLite || isNpmSource) {
      const download = utils.findDownloadedMobiscroll(currDir, packageJson);
      if (download) {
        printWarning(
          `Mobiscroll is already in this project from a download: ${download}.\n` +
            'config installs the npm package, which would add a second copy, so nothing was installed from npm.',
        );
        finishConfig({ projectType, currDir, packageJsonLocation, packageJson, isNpmSource, isLite, framework, skipAiSetup, download });
        return;
      }
    }

    if (isLite) {
      utils.installMobiscrollLite(projectType, mobiscrollVersion, function () {
        let configObject = {
          projectType,
          currDir,
          packageJsonLocation,
          jsFileName,
          cssFileName,
          isNpmSource,
          apiKey: '',
          isLite,
          useScss,
          framework,
          mobiscrollVersion,
          skipAiSetup,
        };

        config(configObject, () => finishConfig(configObject));
      });
    } else if (isNpmSource) {
      utils.checkMbscNpmLogin(
        isTrial,
        useGlobalNpmrc,
        proxyUrl,
        framework,
        mobiscrollVersion,
        (userName, useTrial, data) => {
          utils.removeUnusedPackages(projectType, packageJsonLocation, useTrial, false, () => {
            let configObject = {
              projectType,
              currDir,
              packageJsonLocation,
              packageJson,
              jsFileName,
              cssFileName,
              isNpmSource,
              apiKey: useTrial ? data.TrialCode : '',
              isLite,
              useScss,
              userName,
              useTrial,
              mobiscrollVersion,
              proxyUrl,
              framework,
              legacyPeerFlag,
              package: data.Package,
              nonInteractive: isNonInteractive(),
              skipAiSetup,
            };

            // Install mobiscroll npm package
            utils.installMobiscroll(configObject, (version) => {
              configObject.mobiscrollVersion = version;
              askStyleSheetType(version, useScss, configObject, (isScssSelected) => {
                configObject.useScss = isScssSelected;
                // last: whether the installed trial will work, then the next steps
                config(configObject, () => finishConfig(configObject, data));
              });
            });
          });
        },
        loginOptions(),
      );
    } else {
      // if no-npm flag is set
      var files,
        localCssFileName = [],
        localJsFileName = [],
        esmBundleAvailable = false,
        // framework = projectType == 'ionic' ? ( packageJson.dependencies['@ionic/react'] ? 'react' : 'angular') : projectType,
        mbscFolderLocation = path.resolve(currDir, 'src', 'lib', 'mobiscroll'),
        jsFileLocation = path.resolve(mbscFolderLocation, 'js'),
        esmFileLocation = path.resolve(mbscFolderLocation, 'esm5'),
        cssFileLocation = path.resolve(mbscFolderLocation, 'css');

      utils.removeUnusedPackages(
        projectType,
        packageJsonLocation,
        false,
        false,
        () => {
          // check if mobiscroll js files are copied to the specific location and get the js file name
          if (fs.existsSync(jsFileLocation)) {
            files = fs.readdirSync(jsFileLocation);
            localJsFileName = files.filter(function (item) {
              return item.match(/^mobiscroll\..*\.js$/);
            });
          }

          // check if there's an esm bundle
          esmBundleAvailable = fs.existsSync(esmFileLocation);

          // check if css files are copied to the specific location and get the css file name
          if (fs.existsSync(cssFileLocation)) {
            files = fs.readdirSync(cssFileLocation);
            localCssFileName = files.filter(function (item) {
              return item.match(/^mobiscroll\..*\.css$/);
            });
          }

          // Prefer the non-legacy css file when multiple mobiscroll css files are present.
          const selectedCssFileName = localCssFileName.find((item) => item.indexOf('.legacy.') === -1) || localCssFileName[0];

          if (!localJsFileName.length || !localCssFileName.length) {
            printWarning(
              `No mobiscroll js/css files were found in your project's src/lib/mobiscroll folder. \n\nPlease make sure to extract the downloaded Mobiscroll package, then grab the ${
                framework == 'angular'
                  ? 'lib folder and copy it into src folder of your app!'
                  : 'js and css folders and copy it into src/lib/mobiscroll folder of your app. If there is no such folder available, you can create it.'
              }`,
            );
            return;
          }

          var jsFileContent = fs.readFileSync(path.resolve(jsFileLocation, localJsFileName.toString()).toString()).toString();
          let versionResult = /\{version:\s?['"]([a-z0-9.-]+)['"]\}/gim.exec(jsFileContent); // regex for version 5
          if (versionResult === null) {
            // it's version 4
            versionResult = /version:\s?['"]([a-z0-9.-]+)['"]/gim.exec(jsFileContent);
          }
          const version = versionResult[1];
          let packageFolder = path.resolve(currDir, 'src', 'lib', 'mobiscroll-package');
          let distFolder = path.resolve(packageFolder, 'dist');

          mobiscrollVersion = version;

          // create new folders
          if (!fs.existsSync(packageFolder)) {
            fs.mkdirSync(packageFolder, 0o777);
            fs.mkdirSync(distFolder, 0o777);
          }

          let configObject = {
            localCssFileName: selectedCssFileName,
            localJsFileName: localJsFileName[0],
            projectType,
            currDir,
            packageJsonLocation,
            packageJson,
            jsFileName,
            isNpmSource,
            apiKey: '',
            isLite,
            useScss,
            framework,
            mobiscrollVersion,
            skipAiSetup,
          };

          askStyleSheetType(version, useScss, configObject, (isScssSelected) => {
            const isAngular = framework == 'angular';
            const mainAngularVersion = getMainAngularVersion(packageJson, currDir);
            configObject.useScss = isScssSelected;

            if (configObject.useScss) {
              let scssFileLocation = path.resolve(cssFileLocation, `mobiscroll.${framework}.scss`);
              let fileData = fs.readFileSync(scssFileLocation).toString();

              if (fileData && isAngular) {
                fileData = fileData.replace(
                  "$mbsc-font-path: '' !default;",
                  `$mbsc-font-path: '${mainAngularVersion > 13 ? '' : '~'}@mobiscroll/angular/dist/css/' !default;`,
                );
                utils.writeToFile(scssFileLocation, fileData);
              }
            }

            // copy the mobiscroll resources to another folder for packing
            ncp(mbscFolderLocation, path.resolve(distFolder), (err) => {
              if (err) {
                utils.printError('Could not copy Mobiscroll resources.\n\n' + err);
                return;
              }
              var noNpmPackageJson = '';

              try {
                noNpmPackageJson = require(path.resolve(__dirname, 'resources', framework, 'pckg.json'));
              } catch (err) {
                utils.printError('Could not open package.json file.\n\n' + err);
              }

              console.log(`\n${chalk.green('>')} Mobiscroll resources were copied successfully.`);

              // create the package.json file for the
              noNpmPackageJson.version = version;
              if (noNpmPackageJson.main) {
                noNpmPackageJson.main = noNpmPackageJson.main + localJsFileName[0];
              }
              if (noNpmPackageJson.module) {
                noNpmPackageJson.module = noNpmPackageJson.module + localJsFileName[0];
              }
              if (semver.gte(version, '5.0.0-beta6') && !isAngular && esmBundleAvailable) {
                noNpmPackageJson.module = 'dist/esm5/' + localJsFileName[0];
                if (noNpmPackageJson.files && noNpmPackageJson.files.length !== undefined) {
                  noNpmPackageJson.files.push('dist/esm5/**');
                }
              }

              if (!esmBundleAvailable || (isAngular && packageJson && packageJson.dependencies && mainAngularVersion < 16)) {
                delete noNpmPackageJson.exports;
              }

              if (noNpmPackageJson.types) {
                noNpmPackageJson.types = noNpmPackageJson.types + localJsFileName[0].replace('js', 'd.ts');
              }
              if (noNpmPackageJson.style) {
                noNpmPackageJson.style = noNpmPackageJson.style + selectedCssFileName;
              }

              if (semver.gte(version, '5.0.0-beta') && !isAngular) {
                // typing location is different in v5 except angular
                noNpmPackageJson.typings = 'dist/src/' + framework + '/bundle.d.ts';
              }

              let useYarn = utils.testYarn(currDir);

              // remove previously installed mobiscroll package (fix npm caching the local package)
              utils.run(`${useYarn ? 'yarn remove' : 'npm uninstall'} @mobiscroll/${framework}`, true, true, true).then(() => {
                utils.printLog('Removing old Mobiscroll version.');
                // write the new package.json
                utils.writeToFile(path.resolve(packageFolder, 'package.json'), JSON.stringify(noNpmPackageJson, null, 2), () => {
                  function pack() {
                    // pack with npm pack
                    utils.packMobiscroll(packageFolder, currDir, framework, useYarn, mobiscrollVersion, (packageName) => {
                      var packageJson = '';
                      try {
                        packageJson = require(packageJsonLocation);
                      } catch (err) {
                        utils.printError('Could not open package.json file.\n\n' + err);
                      }

                      if (useYarn) {
                        // workaround delete yarn cache tmp folder manually. Issue (https://github.com/yarnpkg/yarn/issues/5357)
                        let yarnCacheLocation = utils.runSync('yarn cache dir');
                        utils.deleteFolder(path.resolve(yarnCacheLocation.trim(), '.tmp'));
                        utils.runSync(`yarn cache clean @mobiscroll/${framework}`);
                      } else {
                        packageJson.dependencies[`@mobiscroll/${framework}`] = 'file:./src/lib/mobiscroll-package/' + packageName;
                      }

                      utils.writeToFile(packageJsonLocation, JSON.stringify(packageJson, null, 4), () => {
                        console.log(
                          `${
                            chalk.green('>') + chalk.grey(' package.json')
                          } modified to load mobiscroll from the generated package file. \n`,
                        );

                        // run npm install
                        const npmInstallCmd = 'npm install' + (legacyPeerFlag ? ' --legacy-peer-deps' : '');
                        utils.run(useYarn ? 'yarn add file:./src/lib/mobiscroll-package/' + packageName : npmInstallCmd, true).then(() => {
                          cssFileName =
                            (projectType == 'ionic'
                              ? packageJson.dependencies['@ionic/angular']
                                ? `./node_modules/@mobiscroll/${framework}/dist/css/`
                                : 'lib/mobiscroll/css/'
                              : `../node_modules/@mobiscroll/${framework}/dist/css/`) + selectedCssFileName;
                          configObject.cssFileName = cssFileName;

                          //config(projectType, currDir, packageJsonLocation, jsFileName, cssFileName, isNpmSource, false, false, () => {
                          config(configObject, () => {
                            console.log(`\n${chalk.green('>')} Removing unused mobiscroll files.`);
                            fs.unlinkSync(path.resolve(packageFolder, 'package.json')); // delete the package.json in dist
                            utils.deleteFolder(mbscFolderLocation); // delete source folder
                            utils.deleteFolder(distFolder); // delete created dist
                            finishConfig(configObject);
                          });
                        });
                      });
                    });
                  }

                  if (esmBundleAvailable) {
                    utils.writeToFile(
                      path.resolve(packageFolder, 'dist/esm5/package.json'),
                      `{ "type": "module", "version": "${version}" }`,
                      pack,
                    );
                  } else {
                    pack();
                  }
                });
              });
            });
          });
        },
        true,
      );
    }
  });
}

function handleLogin() {
  utils.login(useGlobalNpmrc, proxyUrl, loginOptions());
}

function handleLogout() {
  removeTokenFromNpmrc(path.resolve(useGlobalNpmrc ? os.homedir() : process.cwd()));
}

// options
program
  .option(
    '-g, --global',
    "Save and use the login in your user-level ~/.npmrc instead of the project's .npmrc. npm still prefers a token in the project's .npmrc.",
    handleGlobalInstall,
  )
  .option('-y, --yes', 'Never ask questions (automatic without a terminal)', handleYes)
  // not .version(): commander 2 can't take two flags for it; --version is handled before parse (see below)
  .option('-v, -V', 'output the version number', () => {
    process.stdout.write(localCliVersion + '\n');
    process.exit(0);
  })
  .usage('<command> [options]');
// The help row also names --version; commander matches -v / -V through the option's short / long, not this text
program.options.find((o) => o.short === '-v').flags = '-v, -V, --version';
program.helpInformation = () => help.main(program);

const noWaitOptionText = 'Print the sign-in link and code, then stop; rerun after approving';
const passwordOptionText = 'Sign in with user name and password (or the team npm user secret) instead of the browser';
const proxyOptionText = 'Pass a proxy URL which will be passed to the internal requests.';

// commands

// config command
const configCommand = program
  .command('config [types]')
  .description(
    `Installs and configures Mobiscroll UI in your current project, signing you in first if needed. For more information run the ${chalk.gray(
      'mobiscroll config --help',
    )} command.\n`,
  )
  .action(handleConfig)
  //.option('-l, --lazy', 'Skipping MbscModule injection from app.module.ts in case of Ionic lazy loading project.\n', handleLazy)
  .option('-t, --trial', 'The project will be tuned up with trial configuration.\n', handleTrial)
  .option('-i, --lite', 'The project will be tuned up with lite configuration.\n', handleLite)
  .option(
    '-n, --no-npm',
    "Mobiscroll resources won't be installed from npm. In this case the Mobiscroll resources must be copied manually to the src/lib folder.\n",
    handleNpmInstall,
  )
  .option(
    '--version [version]',
    `Pass the Mobiscroll version which you want to install. Supports the following formats: ${chalk.gray(
      '--version=4.7.1',
    )} or ${chalk.gray('--version=5')}\n`,
    handleMobiscrollVersion,
  )
  .option(
    '--proxy [proxy]',
    `Pass a proxy URL which will be passed to the internal requests. Supports the following formats: ${chalk.gray(
      '{protocol}://{host}:{port} example: --proxy=http://myproxy.com:1122',
    )} or with auth details ${chalk.gray(
      '{protocol}://{user}:{password}@{host}:{port} example: --proxy=http://myuser:mypass@myproxy.com:1122',
    )}`,
    handleProxy,
  )
  .option('--scss', 'The project will be configured with scss styles instead of css.', handleScss)
  .option('--css', 'The project will be configured with css styles instead of scss.', handleCss)
  .option(
    '--legacy-peer-deps',
    `Pass the ${chalk.gray('--legacy-peer-deps')} flag to internally executed npm install command.`,
    handleLegacyPeerFlags,
  )
  .option('--password', passwordOptionText, handlePasswordLogin)
  .option('--no-wait', noWaitOptionText, handleNoWait)
  .option('--skip-ai-setup', "Don't add the Mobiscroll MCP server and the AGENTS.md note (the last step of config)", handleSkipAiSetup);
configCommand.helpInformation = () => help.config(configCommand);

const loginCommand = program
  .command('login')
  .description(
    'Logs you in to the Mobiscroll npm registry: approve the sign-in in your browser. (Use the --global flag if you want to login globally). \n',
  )
  .option('--password', passwordOptionText, handlePasswordLogin)
  .option('--no-wait', noWaitOptionText, handleNoWait)
  .option('--proxy [proxy]', proxyOptionText, handleProxy)
  .action(handleLogin);
loginCommand.helpInformation = () => help.login(loginCommand);

const logoutCommand = program
  .command('logout')
  .description(
    "Logs you out from the Mobiscroll npm registry and cancels your token (a team npm user's token is only removed from the file). (Use the --global flag if you want to log out globally).\n",
  )
  .option('--proxy [proxy]', proxyOptionText, handleProxy)
  .action(handleLogout);
logoutCommand.helpInformation = () => help.logout(logoutCommand);

const aiSetupCommand = program
  .command('ai-setup [types]')
  .description(
    'Sets up AI coding agents for Mobiscroll UI: adds the Mobiscroll MCP server to the editor configs in the project (Claude Code, Cursor, VS Code) and a note to AGENTS.md. Also the last step of mobiscroll config.',
  )
  .action(handleAiSetup);
aiSetupCommand.helpInformation = () => help.aiSetup(aiSetupCommand);

const startCommand = program
  .command('start [types] [name]')
  .description(`Creates a new Mobiscroll UI starter project and installs the Mobiscroll UI packages from npm.`)
  .option('-t, --trial', 'The project will be tuned up with trial configuration.\n', handleTrial)
  .option('--password', passwordOptionText, handlePasswordLogin)
  .option('--proxy [proxy]', proxyOptionText, handleProxy)
  .action(handleStart);
startCommand.helpInformation = () => help.start(startCommand);

program.on('command:*', function () {
  // warning on unknown commands
  printWarning(`Invalid command: ${chalk.green(program.args.join(' '))}`);
  console.error('\nSee --help for a list of available commands.');
  process.exit(1);
});

// --version: commander 2 can't give the -v option a third flag, and config has its own --version (the Mobiscroll UI
// version to install), so it is handled here, and only when no command is given (mobiscroll --version, also with
// -g / -y). Any other word (a command, an option value) leaves the arguments to commander, exactly as before.
const topArgs = process.argv.slice(2);
if (topArgs.includes('--version') && topArgs.every((arg) => arg.startsWith('-'))) {
  process.stdout.write(localCliVersion + '\n');
  process.exit(0);
}

program.parse(process.argv);

// print help if no commands or options was passed
if (!program.args.length) {
  console.log(figlet.textSync('Mobiscroll CLI'));
  console.log('  Version: ' + localCliVersion);

  if (program.rawArgs.indexOf('-v') == -1) {
    program.help();
  }
}
