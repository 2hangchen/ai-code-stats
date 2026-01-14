// This file is optional and can be used to customize pnpm behavior
// See: https://pnpm.io/pnpmfile

function readPackage(pkg, context) {
  return pkg;
}

module.exports = {
  hooks: {
    readPackage
  }
};

