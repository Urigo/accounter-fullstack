# Connect Accounter to your AI assistant

Accounter has a connector that lets an AI assistant work in your books: look things up, answer
questions about charges, documents and reports, and make the changes you ask for. This guide shows
how to add it to each assistant.

The steps below were checked against each product's own documentation on 2026-12-08. These products
change their menus often. If a label has moved, look for the same idea under a nearby name: a custom
connector, a custom MCP server, a custom app.

## What you need

- **An Accounter account.** The assistant signs in as you, through the same sign-in page as the app,
  and can work in the businesses you are a member of, with your role.
- **The connector address:** `https://mcp.accounter.tax/mcp`
- **A client ID for your assistant.** Accounter lets only known applications sign in, so each
  assistant has an ID of its own. It is not a password and can be shared. Where Accounter signs you
  in itself, [none is needed](#where-no-client-id-is-needed).

| Assistant                                          | Status                                                | Client ID                          |
| -------------------------------------------------- | ----------------------------------------------------- | ---------------------------------- |
| [Claude](#claude) (web, desktop, mobile, Cowork)   | Works                                                 | `YHHwkpmelOQBnQw4WLctlIBcBsWrcuis` |
| [Claude Code](#claude-code)                        | Works, through the connector added in Claude          | none needed                        |
| [Cursor](#cursor)                                  | Works                                                 | `gcOHgI2VxNcwLPmmBZwIG93GKHTLw5G5` |
| [ChatGPT](#chatgpt)                                | [Not set up yet](#assistants-that-are-not-set-up-yet) | not issued                         |
| [Gemini](#gemini)                                  | [Not set up yet](#assistants-that-are-not-set-up-yet) | not issued                         |
| [Microsoft Copilot, VS Code and others](#the-rest) | [Not set up yet](#assistants-that-are-not-set-up-yet) | not issued                         |

If you run your own Accounter, the address and the client IDs are your deployment's own. The
operator guide, [`connecting-clients.md`](../../packages/mcp-server/docs/connecting-clients.md),
says how they are created.

## Where no client ID is needed

Accounter is getting a sign-in of its own, in place of Auth0. Where it is on, an assistant registers
itself with Accounter, so nobody has to set it up first. That goes for the ones listed as not set up
yet too. You can tell by the menu under your initials in Accounter: it has an **Account** page.

1. Add the connector with its address alone, and leave the client ID and the secret empty:
   - **Claude:** as [below](#claude), but keep the option it preselects under **OAuth client**.
   - **Claude Code:** `claude mcp add --transport http accounter https://mcp.accounter.tax/mcp`,
     then `/mcp` in a session.
   - **Cursor:** as [below](#cursor), without the `auth` part.
   - **Others:** as in [the list below](#assistants-that-are-not-set-up-yet).
2. Connect, and sign in to Accounter in the window that opens. It asks for that even if you are
   signed in already, unless you did so in the last 15 minutes.
3. Accounter shows the name the app gives itself and where your answer goes. Choose **Only read** or
   **Read and make changes**. Select **Allow** only if you have just started this yourself.

If you connected the assistant earlier with a client ID, remove that connector first.

An assistant that insists on a client secret, as Microsoft Copilot Studio does, cannot connect.

**A program that cannot open a sign-in page**, such as a script, can use an access token. Make one
on your **Account** page and have the program send it as `Authorization: Bearer …`. It only reads
unless you choose otherwise, can be limited to some of your businesses, and has an end date. Whoever
holds it can do what it allows, so treat it like a password.

## Claude

Works in Claude on the web, Claude Desktop, Cowork and the mobile apps. Add it on the web or in the
desktop app; once added, it is available on your phone too.

1. Open **Customize → Connectors** (`claude.ai/customize/connectors`).
2. Select **Add**, then **Add custom connector**.
3. Enter `https://mcp.accounter.tax/mcp` and select **Continue**.
4. Check the name (`Accounter`) and that the sign-in method is **OAuth**.
5. Under **OAuth client**, choose **Your own OAuth client** and enter the client ID
   `YHHwkpmelOQBnQw4WLctlIBcBsWrcuis`. Leave the client secret empty.

   Claude preselects another option here. With it, sign-in succeeds and the connector then answers
   "not authorized".

6. Select **Add**, then **Connect**, and sign in to Accounter in the window that opens.
7. In a chat, turn the connector on and ask: _Which businesses can I work in on Accounter?_

Good to know:

- **You cannot change the sign-in settings of a connector you already added.** If you added it
  without the client ID, remove it and add it again.
- **Plans.** Every plan can add a custom connector; the Free plan allows one. On Team and Enterprise
  an owner adds it under **Organization settings → Connectors**, and each member then selects
  **Connect**.
- **Approvals.** Claude asks before it uses a tool. You can set each tool to **Always allow**,
  **Needs approval** or **Blocked**. Keep `accounter_mutate`, the tool that changes data, on **Needs
  approval**.

## Claude Code

If you sign in to Claude Code with your Claude account, the connector you added in [Claude](#claude)
is available there as well. Run `/mcp` to see it.

Adding the server to Claude Code directly, with `claude mcp add`, is
[not set up yet](#assistants-that-are-not-set-up-yet): that path needs a client ID of its own.

## Cursor

Cursor's documentation now calls the product Grok Build. The file and its keys are the same.

1. Remove any earlier Accounter entry from Cursor's MCP settings.
2. Add this to `~/.cursor/mcp.json`:

   ```json
   {
     "mcpServers": {
       "accounter": {
         "url": "https://mcp.accounter.tax/mcp",
         "auth": {
           "CLIENT_ID": "gcOHgI2VxNcwLPmmBZwIG93GKHTLw5G5",
           "scopes": ["openid", "profile", "email", "offline_access"]
         }
       }
     }
   }
   ```

   There is no client secret. `offline_access` keeps you signed in between sessions.

3. Connect and sign in. You are asked once to approve access.
4. Ask the agent: _Which businesses can I work in on Accounter?_

This is the desktop app. Cursor's web and cloud agents sign in through a different address, which is
[not set up yet](#assistants-that-are-not-set-up-yet).

## Assistants that are not set up yet

The assistants in this section cannot connect today. Each one needs a client ID of its own, and an
Accounter operator creates it once. Until then, a connection attempt ends in one of two ways: the
sign-in page reports a callback URL mismatch, or sign-in succeeds and the connector answers "not
authorized".

The steps are here so that connecting takes a minute once the ID exists. They come from each
product's documentation and have not been run against Accounter. What an operator has to do first is
in
[`connecting-clients.md`](../../packages/mcp-server/docs/connecting-clients.md#not-yet-configured).

### ChatGPT

Limits set by ChatGPT: a custom server is added on the web only. Business, Enterprise and Edu
workspaces get reading and changing, and there an admin or owner adds it. Pro gets reading only.

1. Open **Plugins** on chatgpt.com.
2. Select the plus button, then **Add custom MCP server**.
3. Enter a name (`Accounter`) and, under **Connection**, the address
   `https://mcp.accounter.tax/mcp`.
4. For authentication choose **OAuth** and enter the client ID.
5. Tick **I understand and want to continue**, then select **Create as a plugin**.
6. Install the plugin. In a new chat, type `@` and pick Accounter.

### Gemini

Limits set by Google: custom apps are for personal Google accounts, in the US, for people 18 or
over, in English, with History turned on. Add it on the web; it then works in the mobile app.

1. On gemini.google.com open **Settings → Connected Apps**.
2. Under **Custom apps**, select **Add a custom app**.
3. Enter `https://mcp.accounter.tax/mcp`.
4. Next to **Advanced features** select **Show more** and enter the client ID.
5. Select **Next** and follow the sign-in.

### The rest

| Assistant                         | Where a custom server is added                                                             | What stands in the way today                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Microsoft Copilot                 | In Copilot Studio, per agent: **Tools → Add a tool → New tool → Model Context Protocol**   | Built by whoever makes the agent, not added by its users. It asks for a client secret.   |
| VS Code with GitHub Copilot       | `~/.copilot/mcp-config.json`, with the client ID as `oauthClientId`                        | No client ID yet                                                                         |
| Claude Code, added directly       | `claude mcp add --transport http --client-id … --callback-port …`                          | No client ID yet                                                                         |
| Perplexity                        | **Plugins → Add custom → Add MCP connector → Remote**; the client ID is under **Advanced** | No client ID yet                                                                         |
| Gemini CLI, Antigravity           | Their MCP settings file, with the client ID under `oauth`                                  | No client ID yet                                                                         |
| Devin Desktop (formerly Windsurf) | `~/.config/devin/mcp_config.json`, with the client ID as `oauthClientId`                   | No client ID yet                                                                         |
| Mistral Vibe (formerly Le Chat)   | **Connectors → Add Connector → Custom MCP Connector**                                      | It has no place to enter a client ID, so it cannot connect while Accounter requires one. |

## What the assistant can do

After connecting, the assistant has up to four tools:

| Tool                 | What it does                                                                       |
| -------------------- | ---------------------------------------------------------------------------------- |
| `accounter_search`   | Finds the part of Accounter's API a task needs. It reads no data of yours.         |
| `accounter_query`    | Reads: charges, transactions, documents, businesses, ledger records, reports.      |
| `accounter_mutate`   | Changes data. It is there only where the operator has turned changes on.           |
| `accounter_feedback` | Sends the people who build Accounter a note about what was missing or hard to use. |

Ask in your own words. A few to start with:

- _Which businesses can I work in on Accounter?_
- _Which charges from last month have no document?_
- _How much did we pay each supplier this quarter?_
- _Open the invoice of this hotel charge and tell me how it splits between nights and meals._
- _Tag every charge from this supplier as software, and show me the list before you save._

## Skills for recurring work

Accounter also publishes agent skills: written procedures your assistant follows step by step. They
work with or without Accounter connected; when it is connected, the assistant reads what it needs
(registration ids, for example) from your books instead of asking you.

| Skill             | What it does                                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `israeli-payroll` | From the month's payroll run in Accounter, or an outside payroll accountant's report: reconcile it, prepare the salary and pension batches at the bank, pay Bituach Leumi and the income-tax withholding, and close the month. |

In Claude Code:

```text
/plugin install israeli-payroll --marketplace Urigo/accounter-fullstack
```

On Claude Code older than 2.1.275, run `/plugin marketplace add Urigo/accounter-fullstack` first,
then `/plugin install israeli-payroll@accounter`.

In claude.ai, the Claude desktop app and other assistants that read `SKILL.md` skills, zip the
skill's folder from [`plugins/israeli-payroll/skills`](../../plugins/israeli-payroll/skills) and
upload it, or copy it into the assistant's skills folder.

A skill prepares; you decide. In the payroll skill you log in, type every one-time code and press
every send, sign and pay button yourself.

## What keeps your books safe

- **The assistant is you, and no more.** It signs in with your account and sees the businesses you
  can see in the app. It cannot reach another tenant's books.
- **Only what was opened to assistants.** Accounter decides, change by change, what an assistant may
  do. Anything not opened is refused, whichever assistant asks.
- **Reading alone, if you prefer.** Where [no client ID is needed](#where-no-client-id-is-needed),
  you choose when you connect an assistant whether it may change anything at all.
- **Deletes and merges need your word.** A change that cannot be put back does not run when the
  assistant asks for it. Accounter returns a preview of what would happen, and the change runs only
  when the assistant sends it again after you agree. Read the preview.
- **A change can be tried first.** Ask the assistant to do a dry run: Accounter runs the change,
  shows the result and saves nothing.
- **Many changes at once are all or nothing** when the assistant asks for that, so a batch that
  fails halfway leaves nothing behind.
- **It is on record.** Every request an assistant makes is logged with the assistant's name.

Two things Accounter cannot do for you:

- **What the assistant reads goes to the company that runs it.** A query result is sent to that
  company's model like anything else in the conversation. Connect only an assistant you would show
  your books to.
- **The assistant can be wrong.** It can misread a request or pick the wrong charge. Check what it
  proposes before you approve a change, as you would with a new bookkeeper.

The feedback tool is for the API, not for your data. The assistant is told to describe the problem
it ran into and never the contents of your books.

## Disconnecting and signing in again

- **Claude:** open **Customize → Connectors**, select Accounter, and disconnect or remove it.
- **Cursor:** remove the `accounter` entry from `~/.cursor/mcp.json`.
- **Any of them, from Accounter:** where [no client ID is needed](#where-no-client-id-is-needed),
  your **Account** page lists the assistants you connected. Disconnect one there and it stops
  working at once, wherever it runs.

A sign-in lasts 30 days, or 15 days without use. After that the assistant asks you to connect again.
That is expected. Without a client ID it is 180 days, or 30 days without use.

## When something goes wrong

| What you see                                   | Why                                                                                                                  | What to do                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Sign-in works, then "not authorized"           | The assistant connected without the client ID.                                                                       | Remove the connector and add it again with the client ID from this guide.            |
| The sign-in page says "Callback URL mismatch"  | The assistant is [not set up yet](#assistants-that-are-not-set-up-yet).                                              | Tell your Accounter operator which assistant you tried.                              |
| "Accounter does not know this app any more"    | The assistant uses a client ID where [none is needed](#where-no-client-id-is-needed), or was connected too long ago. | Remove the connector and add it again without a client ID.                           |
| "This access is only for reading"              | You chose **Only read** when you connected it.                                                                       | Connect it again and choose **Read and make changes**.                               |
| Signed in, but the assistant finds no business | Your account is not a member of a business.                                                                          | Ask the person who manages your business in Accounter to invite you.                 |
| The assistant asks you to connect again        | The sign-in ran out.                                                                                                 | Connect again.                                                                       |
| The assistant says it cannot make a change     | Changes are turned off, or that change is not open to assistants.                                                    | Make the change in Accounter. Ask the assistant to report it with the feedback tool. |
| It asks you to confirm a delete or a merge     | This is the preview step.                                                                                            | Read what it will do. Agree only if it is what you meant.                            |

For anything else, operators have a longer table in
[`connecting-clients.md`](../../packages/mcp-server/docs/connecting-clients.md#troubleshooting).
