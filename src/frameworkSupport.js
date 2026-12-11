// The minimum framework versions of Mobiscroll 5 and 6 (C5): `config` warns once when the project is below the
// minimum of the Mobiscroll version it installed, so an AI agent (or a person) learns it before the build fails.
// Only a warning: the install has run, and the exit code stays 0. Only minimums: the docs' "up to" versions are what
// was tested, not limits (the packages' peerDependencies have no upper bound), and they trail new framework releases.
//
// Keep in step with the "Supported versions" box of each framework's overview page in mobiscroll-docs:
//   v6: versioned_docs/version-6.3.0/<framework>/getting-started/overview.md (and docs/), plus the v6 upgrade guides
//       (TypeScript 4 for React and Vue when the project uses TypeScript)
//   v5: versioned_docs/version-5.35.0/<framework>/getting-started/overview.md

const semver = require('semver');
const utils = require('./utils.js');

const NAMES = { react: 'React', angular: 'Angular', vue: 'Vue', jquery: 'jQuery' };
const PACKAGES = { react: 'react', angular: '@angular/core', vue: 'vue', jquery: 'jquery' };

// Shown as written ("16.2"), compared as semver (16.2.0)
const MINIMUMS = {
  6: {
    react: { min: '17', typescript: '4' },
    angular: { min: '9', typescript: '4' },
    vue: { min: '3', typescript: '4' },
    jquery: { min: '1.7' },
  },
  5: {
    react: { min: '16.2' },
    angular: { min: '4', typescript: '2.2' },
    vue: { min: '3' },
    jquery: { min: '1.7' },
  },
};

function below(version, min) {
  const v = semver.coerce(version);
  return !!v && semver.lt(v, semver.coerce(min));
}

/**
 * The warning for a project below the minimum, or null.
 * @param {string} framework react | angular | vue | jquery (Ionic: the framework underneath)
 * @param {string} mobiscrollVersion the installed Mobiscroll version (or major)
 * @param {{ framework?: string, typescript?: string }} versions the project's versions; a missing one isn't checked
 * @param {string} [type] the config type for the command line (ionic stays ionic), default: framework
 * @param {string} [cli] how to run the CLI (utils.cliCommand(): `mobiscroll`, or the npx form), default: mobiscroll
 * @returns {{ warning: string, left: string } | null}
 */
function checkSupport(framework, mobiscrollVersion, versions, type, cli) {
  const v = semver.coerce(mobiscrollVersion);
  const major = v && (v.major >= 6 ? 6 : v.major === 5 ? 5 : null);
  const rule = major && MINIMUMS[major][framework];
  if (!rule) {
    return null;
  }
  const name = NAMES[framework];
  const problems = [];
  const todo = [];
  if (versions.framework && below(versions.framework, rule.min)) {
    problems.push(`${name} ${versions.framework} is below the minimum for Mobiscroll ${major} (${name} ${rule.min}).`);
    todo.push(`upgrade ${name} to ${rule.min} or newer (it's ${versions.framework})`);
  }
  if (rule.typescript && versions.typescript && below(versions.typescript, rule.typescript)) {
    problems.push(`TypeScript ${versions.typescript} is below the minimum for Mobiscroll ${major} (TypeScript ${rule.typescript}).`);
    todo.push(`upgrade TypeScript to ${rule.typescript} or newer (it's ${versions.typescript})`);
  }
  if (!problems.length) {
    return null;
  }

  // Mobiscroll 5 still supports it: say how to install that instead (the CLI doesn't switch on its own)
  let v5 = '';
  const rule5 = MINIMUMS[5][framework];
  if (
    major === 6 &&
    !(versions.framework && below(versions.framework, rule5.min)) &&
    !(rule5.typescript && versions.typescript && below(versions.typescript, rule5.typescript))
  ) {
    v5 = `${cli || 'mobiscroll'} config ${type || framework} --version 5`;
  }

  return {
    warning:
      problems.join(' ') +
      ` The components may not work until you upgrade.` +
      (v5 ? ` Mobiscroll 5 supports ${name} ${rule5.min} or newer: ${v5}` : ''),
    left: todo.join(', ') + (v5 ? `, or use Mobiscroll 5: ${v5}` : ''),
  };
}

/**
 * The check for a finished `config` run, from its settings: the installed version, the project's package.json.
 * Not for --lite (the old lite packages) or a download found in the project (nothing was installed).
 */
function checkProject(settings) {
  const framework = settings.framework || settings.projectType;
  if (settings.isLite || settings.download || !PACKAGES[framework] || !settings.mobiscrollVersion) {
    return null;
  }
  const packageJson = settings.packageJson;
  // quiet: an unresolvable version was already reported by the install
  const read = (name) => utils.resolvePackageVersion(packageJson, name, settings.currDir, true);
  return checkSupport(
    framework,
    settings.mobiscrollVersion,
    { framework: read(PACKAGES[framework]), typescript: read('typescript') },
    settings.projectType,
    utils.cliCommand(),
  );
}

module.exports = {
  checkSupport,
  checkProject,
  MINIMUMS,
};
