const chalk = require('chalk');
const terminalLink = require('terminal-link');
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

module.exports = {
  stylePath,
  getStyleStatement,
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
  // stylesheet: { found } from src/configStylesheet.js findStylesheet() (whether the project already references one),
  // or undefined (--no-npm: no styles line, as before)
  jsHelp: (framework, stylesheet) => {
    if (stylesheet) {
      const cssPath = stylePath(framework);
      if (stylesheet.found) {
        console.log(`\n  The Mobiscroll stylesheet is already referenced in ${chalk.grey(stylesheet.found)}.`);
      } else {
        console.log(`\nNEXT STEP: add the Mobiscroll stylesheet once.`);
        console.log(`  With a bundler, import it at your app's entry: ${chalk.bold.cyan(`import '${cssPath}';`)}`);
        console.log(`  Without a bundler, link it in your HTML: ${chalk.bold.cyan(`<link rel="stylesheet" href="node_modules/${cssPath}">`)}`);
      }
    }
    console.log(`\nFind more information about the usage on the ` + terminalLink('documentation page:', `https://mobiscroll.com/docs/${framework}`));
    console.log(`\nFind usage examples on the ` + terminalLink('demo page:', `https://demo.mobiscroll.com/${framework}/eventcalendar/`) + '\n');
  },
  // skipStyle: the stylesheet was already handled (src/configStylesheet.js), so only the component import is shown
  vueHelp: (npmSource, useScss, version, scssSyntax, skipStyle) => {
    const cssPath = stylePath('vue', { isNpmSource: npmSource, useScss });
    console.log(
      `

import { MbscEventcalendar } from '@mobiscroll/vue'; /* or import any other component */
${skipStyle ? '' : getStyleStatement(cssPath, useScss, scssSyntax)}
        `
    );

    console.log(`\nFind more information about the usage on the ` + terminalLink('documentation page:', 'https://mobiscroll.com/docs/vue'));
    console.log(`\nFind usage examples on the ` + terminalLink('demo page:', 'https://demo.mobiscroll.com/vue/eventcalendar/') + '\n');
  },
  // skipStyle: the stylesheet was already handled (src/configStylesheet.js), so only the component import is shown
  reactHelp: (isTrial, isLite, npmSource, useScss, version, scssSyntax, skipStyle) => {
    const cssPath = stylePath('react', { isLite, isNpmSource: npmSource, useScss });

    if (semver.gte(version, '5.0.0-beta')) {
      console.log(
        `
import { Eventcalendar } from '@mobiscroll/react'; /* or import any other component */
${skipStyle ? '' : getStyleStatement(cssPath, useScss, scssSyntax)}
            `
      );

      console.log(
        `\nFind more information about the usage on the ` + terminalLink('documentation page:', 'https://mobiscroll.com/docs/react')
      );
      console.log(`\nFind usage examples on the ` + terminalLink('demo page:', 'https://demo.mobiscroll.com/react/eventcalendar/') + '\n');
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
