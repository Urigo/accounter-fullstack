# Releases

- **Staging** follows `main`: every merge deploys it.
- **Production** follows `prod`. To release, move `prod` forward to a commit of `main`. The
  [Release workflow](../../.github/workflows/release.yml) does the rest.

Merge pull requests into `main`, never into `prod`: a commit that `main` does not have is refused.
The one exception is "Upcoming Release Changes", which publishes the npm packages. Merging it
releases nothing else, and the next release needs its commit on `main` first.

## What happens

The API server, the MCP server, the email gateway and the service that
[draws the pages of files](../../packages/page-pictures/README.md) run as
[container images](container-images.md). Each has a second slot beside the live one, which is
stopped between releases.

1. GitHub builds the images, starts them once to check them, and uploads them.
2. The new version starts in the second slots. There the API server applies its migrations first.
   Users are still on the live version.
3. Once all of them answer, the slots are swapped. First the service that draws pages, because the
   API server calls it, then the API server, then the other two. What a server is working on at that
   moment, it finishes: for up to two minutes, or ten seconds for the MCP server.
4. The second slots, which now hold the version before, are stopped.
5. The web app is published last, because it may ask for something that only the new API server
   knows.

[`scripts/release-servers.ts`](../../scripts/release-servers.ts) does steps 2 to 4.

## What this asks of a change

For some minutes the version before and the new one work side by side, and after going back that
takes longer. So a change has to suit the version before it:

- **Database.** Stop using a column or table in one release, and drop it in a later one. A new
  column needs a default, or has to allow `NULL`, because the version before does not fill it.
- **API.** The web app, the MCP server and the email gateway talk to the new API server before their
  own turn comes, and an open browser tab keeps its web app until it is loaded again. So stop asking
  for a field in one release, and remove it in a later one.
- **Drawing pages.** In the same way, the API server talks to the new service before its own turn
  comes.
- **Tables in use.** A migration waits 10 seconds for a table that is in use, because users would
  wait behind it. Then it lets them pass and tries again, up to ten times. Once it has the table,
  they do wait until it ends, so split up what takes long.
- **Migrations with `noTransaction`** wait for up to 10 minutes per statement, and nothing takes
  them back when they fail halfway. Write them so that they can run again. An index that was built
  halfway stays behind, for example, and has to be dropped first: see
  `2026-12-20T10-00-00.index-owner-id-on-discussed-items.ts`.

## When a release stops

The failed step says why, and once the new version was started, the run's summary also says what is
live now. GitHub mails whoever started the run, unless they turned those mails off.

| It says                                      | What is live                           | What to do                                                                                                                                                                            |
| -------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The images do not build or start             | The version before                     | Fix it on `main`, move `prod` again                                                                                                                                                   |
| "the two slots do not have the same …"       | The version before                     | Someone changed a setting in one slot only. Change it in the other one too, and run the release again                                                                                 |
| "its public address turns this machine away" | The version before                     | The release could not check its own work. If someone stopped the live server, start it. Otherwise Cloudflare refuses GitHub's machine: run the release again, which takes another one |
| "MIGRATE_ON_START is not a setting …"        | The version before                     | The API server's second slot lost a setting. [Setting it up](#setting-it-up) says which it needs                                                                                      |
| "the second slot turns this machine away"    | The version before                     | GitHub's machine reaches Azure from another address than Cloudflare sees. Run the release again, which takes another machine                                                          |
| "The migrations of … failed"                 | The version before                     | The log of the API server's second slot names the migration. Those before it stay applied. A lock timeout means that a table was in use all the time: run the release again           |
| "… did not start"                            | The version before                     | Often a new setting that is missing. The log of that server's second slot says which                                                                                                  |
| "could not switch to …"                      | The version before, on that server     | Azure's reason is in brackets. Run the release again                                                                                                                                  |
| "… did not answer its users, so … is live …" | The version before, on that server     | It was swapped back by itself. Find out why in its log                                                                                                                                |
| "its users get no answer now"                | A version that does not work           | [Go back](#going-back) at once                                                                                                                                                        |
| The web app is not published                 | The new servers with the older web app | Run the failed job again                                                                                                                                                              |

Running a failed release again is safe. It does only what is missing, but asks every server that has
a public address again. Once `prod` has moved on, GitHub's button for repeating an older run changes
nothing any more.

## Going back

In GitHub, open Actions → Release → Run workflow, choose the branch `prod`, and enter the version
that was live before. The summary of the release that replaced it names it. It takes a few minutes,
because that version's images exist already.

- It is the same release with an older version, in the same order. So for some minutes the web app
  is newer than the API server, and a page that needs something new fails. Whoever has Accounter
  open loads it again afterwards.
- Migrations are not undone.
- The service that draws pages stays as it is when you go back to a version from before there was
  one.
- It works for versions from December 30, 2026 on. The one before them can be gone back to only
  right after the release that replaced it, while the second slots still hold it.

## Changing a setting

Set it in both slots of the server. A swap takes the second slot's settings along, so a change in
the live slot alone would be lost with the next release. The release compares them, and stops before
it changes anything when they differ.

## Setting it up

Per server, on Azure App Service (Standard tier or higher):

- A slot named `next` with the same settings as the live one, except for its access rules: it is
  closed to everyone, and the release opens it for itself while it runs.
- On the API server's slot, two settings that stay with the slot: `MIGRATE_ON_START=1`, and
  `WEBSITES_CONTAINER_START_TIME_LIMIT=1800`, which gives long migrations half an hour.
- In both slots, `WEBSITES_CONTAINER_STOP_TIME_LIMIT=120`: the seconds that a server gets to finish
  what it is working on. Without it, Azure ends it after 5.
- The service that draws pages lets in only the API server, and cannot reach anything itself. So
  nobody can ask it after the switch, and the release relies on Azure, which switches only to a
  version that has started.

In GitHub, an environment named `production-servers` that only the branch `prod` may use. Create it
before the identity below: when a workflow names an environment that does not exist, GitHub creates
it, open to every branch.

An identity for GitHub, without a password: a user-assigned managed identity with a federated
credential for `repo:<owner>/<repo>:environment:production-servers`. It needs `AcrPush` on the image
registry and `Website Contributor` on each server. In newer repositories that name also has ids in
it: `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` shows how yours begins.

The environment holds these secrets:

| Secret                                                        | What it is                                                                                                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | The identity above, and where it signs in                                                                                                         |
| `AZURE_REGISTRY`                                              | The registry's address, such as `example.azurecr.io`                                                                                              |
| `AZURE_API_APP`, `AZURE_MCP_APP`, `AZURE_GATEWAY_APP`         | The resource ids of these servers                                                                                                                 |
| `AZURE_PICTURES_APP`                                          | The resource id of the service that draws pages. Without this one, its image is uploaded and nothing else                                         |
| `API_URL`, `MCP_URL`, `GATEWAY_URL`                           | The addresses their users have, such as `https://api.example.com`. Cloudflare has to serve the first one: the release asks it for its own address |

None of these is a password. They are secrets because the log of a public repository is public.

Whoever can push to `prod` can release. To have a person confirm each release, add required
reviewers to the environment.
