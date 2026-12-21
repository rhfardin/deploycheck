# Contributing to DeployCheck

Use Node.js 24.11 or newer and run `npm ci` followed by `npm test` from a fresh checkout.

For a bug report, include the Node version, operating system, a minimal synthetic input and the output you expected. Remove private addresses, credentials, real user data and local paths. For a change in behavior, include a regression test, update the usage example and describe any compatibility impact in your pull request.

## A useful first contribution

Add a failing example for a newly supported binding type, including a staging environment where its type changes.

Keep tests reproducible offline after installation. Avoid contacting third-party services in the test suite.
