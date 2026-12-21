# DeployCheck

Catch a missing staging binding or an empty D1 migration before running Wrangler. DeployCheck compares one Worker environment against its base config locally. No account, network access or deployment token is needed for the check.

**v0.1.0 · Developer preview · MIT · Node.js 24.11+**

## Try it locally

```sh
git clone https://github.com/rhfardin/deploycheck.git
cd deploycheck
npm ci
npm test
node cli.js example
node cli.js example --env staging
```

The [sample Worker](example/wrangler.jsonc) declares DB and MEDIA. Staging declares DB alone. The second command gives this warning.

```text
warning [absent-in-environment] MEDIA
```

Some differences are intentional. Add `--strict` to fail on warnings. To inspect your own project, use a single wrangler.jsonc, wrangler.json or wrangler.toml file at the given root.

```sh
node cli.js /path/to/worker --env staging --strict --json
node cli.js /path/to/worker --secrets .dev.vars
```

## Checks

- Valid calendar date, local Worker entry point or assets directory, duplicate names and changed binding types. Paths must stay inside the project.
- Variables, D1, KV, R2, services, Hyperdrive, Vectorize, Analytics Engine, Durable Objects, queue producers and asset bindings. A missing base name in the selected environment is a warning.
- D1 migration files in `migrations` or an explicit directory. Reports the sorted last filename, empty SQL files, reused numeric prefixes and missing explicit directories.
- Suspicious names such as API_KEY in plaintext vars. The optional secrets file is relative to the Worker root. Simple KEY=value lines are checked against `secrets.required` without displaying values.

Exit codes are 0 for no blocking findings, 1 for findings that block the check, and 2 for invalid inputs. This is a static subset of [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/). It cannot verify remote resources, applied SQL, secret contents or all inheritance rules. Missing resource IDs alone are allowed. Follow up with a Wrangler dry run.

## Related projects

[Wrangler](https://github.com/cloudflare/workers-sdk) builds and deploys Workers. [wrangler-deploy](https://github.com/jagreehal/wrangler-deploy) orchestrates environments. DeployCheck makes the binding diff and local migration inventory available as one reviewable JSON report before either step.

## GitHub Actions

Run this job on a Linux runner. The composite action installs its own dependencies and runs the check on your checkout. Pin the action to a reviewed commit for sensitive projects.

```yaml
name: DeployCheck
on: [pull_request]
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: rhfardin/deploycheck@v0.1.0
        with:
          environment: staging
          strict: "true"
```

## Contributing

Add a failing example for a newly supported binding type, including a staging environment where its type changes. See [the contribution guide](CONTRIBUTING.md) and [MIT license](LICENSE).

## Reading migration findings

A file containing only SQL comments, whitespace or semicolons triggers `empty-migration`. The warning `migration-order` means the numeric prefixes decrease in filename order, as when `10_add.sql` sorts ahead of `2_create.sql`. Use consistent padding for new files. Check the applied migration history before changing any existing filename. This check never runs SQL.
