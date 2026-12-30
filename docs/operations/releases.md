# Releases

- **Staging** follows `main`: every merge deploys it.
- **Production** follows `prod`. To release, move `prod` forward to a commit of `main`. The
  [Release workflow](../../.github/workflows/release.yml) does the rest, and nobody is interrupted.

## What happens

The API server, the MCP server and the email gateway run as [container images](container-images.md).
Each has a second slot beside the live one, which is stopped between releases.

1. GitHub builds the three images, starts the servers once to check them, and uploads the images.
2. The new version starts in the second slots. There the API server applies its migrations first.
   Users are still on the live version.
3. Once all three answer, the slots are swapped: the API server first, then the other two.
4. The second slots, which now hold the version before, are stopped.
5. The web app is published last, so it never talks to an API server older than itself.

[`scripts/release-servers.ts`](../../scripts/release-servers.ts) does steps 2 to 4.

## What this asks of a change

For some minutes the live version works on a database that already has the new version's migrations,
and after going back it does so for longer. So a migration must not break the version before it:

- Stop using a column or table in one release, and drop it in a later one.
- A new column needs a default, or has to allow `NULL`, because the version before does not fill it.

## When a release stops

GitHub mails whoever moved `prod`. The failed step says how far it got:

| It says                          | What is live       | What to do                                                                                                                                            |
| -------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| The images do not build or start | The version before | Fix it on `main`, move `prod` again                                                                                                                   |
| "The migrations of … failed"     | The version before | The log of the API server's second slot names the migration. Those before it stay applied, and the failed one is rolled back                          |
| "… did not start"                | The version before | Often a new setting that is missing. The log of that server's second slot says which. A last answer of 403 means that it turned GitHub's machine away |
| "… did not answer its users"     | The version before | That server was swapped back by itself. The ones before it in the log stay on the new version                                                         |
| The web app is not published     | The new servers    | Run the failed job again                                                                                                                              |

Running a failed release again is safe: it does only what is missing.

## Going back

In GitHub, open Actions → Release → Run workflow, choose the branch `prod`, and enter the commit
that was live before. Every release's summary names it. It takes a few minutes, because that
version's images exist already.

Going back does not undo migrations.

## Setting it up

Per server, on Azure App Service (Standard tier or higher):

- A slot named `next` with the same settings as the live one, except for its access rules: it is
  closed to everyone, and the release opens it for itself while it runs.
- On the API server's slot, two settings that stay with the slot: `MIGRATE_ON_START=1`, and
  `WEBSITES_CONTAINER_START_TIME_LIMIT=1800`, which gives long migrations half an hour.

An identity for GitHub, without a password: a user-assigned managed identity with a federated
credential for `repo:<owner>/<repo>:environment:production-servers`. It needs `AcrPush` on the image
registry and `Website Contributor` on the three servers.

In GitHub, an environment named `production-servers` that only the branch `prod` may use, with these
secrets:

| Secret                                                        | What it is                                                                                                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | The identity above, and where it signs in                                                                                                         |
| `AZURE_REGISTRY`                                              | The registry's address, such as `example.azurecr.io`                                                                                              |
| `AZURE_API_APP`, `AZURE_MCP_APP`, `AZURE_GATEWAY_APP`         | The resource ids of the three servers                                                                                                             |
| `API_URL`, `MCP_URL`, `GATEWAY_URL`                           | The addresses their users have, such as `https://api.example.com`. Cloudflare has to serve the first one: the release asks it for its own address |

None of these is a password. They are secrets because the log of a public repository is public.

Whoever can push to `prod` can release. To have a person confirm each release, add required
reviewers to the environment.
