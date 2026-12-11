const chalk = require('chalk');
const semver = require('semver');

function getStyleStatement(stylePath, useScss, scssSyntax) {
  if (useScss) {
    return `${scssSyntax || '@import'} '${stylePath}';`;
  }

  return `import '${stylePath}';`;
}

/**
 * The Mobiscroll stylesheet of a React, Vue, JavaScript or jQuery project, as imported from the installed package.
 * With --no-npm the package was built from the downloaded files, whose stylesheet names carry the framework
 * (mobiscroll.react.min.css). Shared by the help below and src/configStylesheet.js, so the two can't drift.
 */
function stylePath(framework, options) {
  const opts = options || {};
  const lite = framework === 'react' && opts.isLite ? '-lite' : '';
  const local = opts.isNpmSource === false && (framework === 'react' || framework === 'vue') ? framework + '.' : '';
  return `@mobiscroll/${framework}${lite}/dist/css/mobiscroll.${local}${opts.useScss ? 'scss' : 'min.css'}`;
}

// How to use a component, per framework (JavaScript and jQuery: the docs say it best)
const USE_LINE = {
  react: (pkg) => `import { Eventcalendar } from '${pkg}'; /* or any other component */`,
  vue: (pkg) => `import { MbscEventcalendar } from '${pkg}'; /* or any other component */`,
  angular: (pkg) => `import { MbscModule } from '${pkg}'; /* in your component's or module's imports */`,
};

/**
 * The block that ends `mobiscroll config`, the same for everyone: whether a person or an agent reads it can't be told
 * reliably (no terminal also means a script, CI or a piped command), so the CLI doesn't try.
 * info: { framework: 'react' | 'vue' | 'angular' | 'javascript' | 'jquery' (an Ionic app's own framework),
 *   version, isLite, isNpmSource, useTrial, trial: the registry's Trial ('none' | 'expired' | 'active' | undefined),
 *   stylesheet: the result of configStylesheet.addStylesheet / the JS check ({ status, file, line, link }) or undefined
 *   when the framework's own config handled it (Angular, Ionic), manualSetup: Angular's module couldn't be added,
 *   aiSetup: configAiSetup.runAiSetup's result ({ written, present, manual }), or { skipped: 'flag' | 'ci' | 'declined' },
 *   cliCommand: how to run the CLI again (utils.cliCommand()), default mobiscroll,
 *   trialStarting: this run's approval opened the person's trial starter (the licence check's SignInTrial),
 *   npmUser: signed in as a team npm user, which can't have a trial }
 */
function nextSteps(info) {
  const fw = info.framework;
  const cli = info.cliCommand || 'mobiscroll'; // under npx: npx @mobiscroll/cli@latest
  const pkg = `@mobiscroll/${fw}${info.isLite ? '-lite' : ''}`;
  const done = [];
  const left = [];

  if (info.download) {
    // a download in the project: config installed nothing (no package, no stylesheet, no project changes)
    done.push(`found Mobiscroll from a download (${info.download}), installed nothing from npm`);
    left.push('to switch to npm: remove the downloaded Mobiscroll files, then run ' + cli + ' config ' + fw + ' again');
    if (info.download.indexOf('package.json') !== 0) {
      left.push('to keep the download as a local package: ' + cli + ' config ' + fw + ' --no-npm');
    }
  } else if (info.isNpmSource === false) {
    done.push('configured the downloaded Mobiscroll package');
  } else {
    done.push(`installed ${pkg}${info.version ? '@' + info.version : ''}${info.isLite ? '' : info.useTrial ? ' (trial)' : ' (licensed)'}`);
  }

  const style = info.stylesheet;
  if (info.download) {
    // nothing configured
  } else if (!style) {
    done.push(info.manualSetup ? '' : 'configured the project');
  } else if (style.status === 'added') {
    done.push(`stylesheet added to ${style.file}`);
  } else if (style.status === 'present') {
    done.push(`stylesheet already in ${style.file}`);
  } else {
    left.push(`add the stylesheet once: ${style.line}` + (style.link ? ` (without a bundler: ${style.link})` : ''));
  }
  if (info.manualSetup) {
    left.push('add the Mobiscroll module and the stylesheet by hand, as shown above');
  }
  if (info.support) {
    left.push(info.support.left);
  }

  const ai = info.aiSetup;
  let aiRow = null;
  if (ai && !ai.skipped) {
    const files = (ai.written || []).concat(ai.present || []);
    if (files.length) {
      done.push('AI setup: ' + files.join(', '));
    }
    (ai.manual || []).forEach((m) => left.push(`add the Mobiscroll MCP server to ${m.file} by hand, as shown above`));
  } else if (ai && (ai.skipped === 'flag' || ai.skipped === 'declined')) {
    aiRow = 'skipped; run ' + cli + ' ai-setup any time to add the MCP server and the AGENTS.md note';
  }

  if (info.useTrial && info.npmUser && info.trial !== 'active') {
    left.push('sign in as yourself (a team npm user has no trial): ' + cli + ' login, choose Myself, then run this command again');
  } else if (info.useTrial && info.trialStarting && info.trial !== 'active') {
    left.push(
      'your free trial starts in the browser tab the approval opened; if the app shows "Trial not found": https://mobiscroll.com/accounttrialstarter',
    );
  } else if (info.useTrial && info.trial === 'none') {
    left.push('start the free trial (same account): https://mobiscroll.com/accounttrialstarter');
  } else if (info.useTrial && info.trial === 'expired') {
    left.push('the free trial has ended: write to support@mobiscroll.com to extend it');
  }

  const rows = [['Done:', done.filter(Boolean).join(' · ')]];
  left.forEach((item, i) => rows.push([i === 0 ? 'Left:' : '', item]));
  if (aiRow) {
    rows.push(['AI setup:', aiRow]);
  }
  if (USE_LINE[fw] && !info.download) {
    rows.push(['Use it:', USE_LINE[fw](pkg)]);
  }
  rows.push(['Docs:', `https://mobiscroll.com/docs/${fw}`]);
  rows.push(['Examples:', `https://demo.mobiscroll.com/llms.txt (every demo's code, for AI agents)`]);
  rows.push(['', `https://demo.mobiscroll.com/${fw}/eventcalendar/`]);

  console.log('\n' + chalk.bold.cyan('NEXT STEPS') + (left.length ? '' : chalk.cyan(' - Mobiscroll UI is set up.')));
  rows.forEach(([label, text]) => console.log('  ' + chalk.bold(label.padEnd(10)) + text));
  console.log('');
}

module.exports = {
  stylePath,
  getStyleStatement,
  nextSteps,
  angularLazy: (isTrial, isLite, isStandalone, isWarning) => {
    const standaloneCode = `
    @Component({
        standalone: true,
        // add the mobiscroll and form modules
        imports: [ MbscModule, FormsModule, /* leave the other imports as they are */],
        // ...
    `;

    console.log(
      `\n ${isWarning ? '1. M' : 'You can m'}anually include the ${chalk.grey('MbscModule')} and ${chalk.grey('FormsModule')} to your ${isStandalone ? 'component' : chalk.grey('*.module.ts') + ' file'
      } the following way:\n`
    );
    console.log("    import { MbscModule } from '@mobiscroll/angular" + (isLite ? '-lite' : '') + "';");
    console.log("    import { FormsModule } from '@angular/forms';\n");

    if (isStandalone) {
      console.log(standaloneCode);
    } else {
      console.log('    @NgModule({');
      console.log('        imports: [');
      console.log('            // leave the other imports as they are');
      console.log('            // ... ');
      console.log('            MbscModule, // add the mobiscroll module');
      console.log('            FormsModule // add the forms module');
      console.log('        ],');
      console.log('        declarations: // ...\n');

      if (isWarning) {
        console.log(
          `\n  If you are using standalone components, include it in the component file the following way:\n`
        );
      }
      console.log(standaloneCode);
    }
  },
  // Ionic only (React and Vue apps get the next-steps block instead): the component import and the stylesheet line.
  // The docs and the examples are in the next-steps block that ends every config run.
  vueHelp: (npmSource, useScss, version, scssSyntax) => {
    const cssPath = stylePath('vue', { isNpmSource: npmSource, useScss });
    console.log(
      `

import { MbscEventcalendar } from '@mobiscroll/vue'; /* or import any other component */
${getStyleStatement(cssPath, useScss, scssSyntax)}
        `
    );
  },
  reactHelp: (isTrial, isLite, npmSource, useScss, version, scssSyntax) => {
    const cssPath = stylePath('react', { isLite, isNpmSource: npmSource, useScss });

    if (semver.gte(version, '5.0.0-beta')) {
      console.log(
        `
import { Eventcalendar } from '@mobiscroll/react'; /* or import any other component */
${getStyleStatement(cssPath, useScss, scssSyntax)}
            `
      );
    } else {
      console.log(
        `
You can import Mobiscroll to your react component like:

import mobiscroll from ` +
        `'@mobiscroll/react` +
        (isLite ? '-lite' : '') +
        `';
      ${getStyleStatement(cssPath, useScss, scssSyntax)}
        `
      );
    }
  },
  startNextSteps: (folderName, runCommand) => {
    console.log('\nNEXT STEPS');
    console.log(`
  - Go to your newly created project: ${chalk.bold.cyan('cd .\\' + folderName)} 
  - Run the app with the following command: ${chalk.bold.cyan(runCommand)}
        `);
  },
};
