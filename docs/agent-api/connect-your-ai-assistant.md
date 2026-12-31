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

That is all. An assistant registers itself with Accounter when you connect it, so leave every field
for a client ID or a client secret empty.

| Assistant                                        | Status                                        |
| ------------------------------------------------ | --------------------------------------------- |
| [Claude](#claude) (web, desktop, mobile, Cowork) | Works                                         |
| [Claude Code](#claude-code)                      | Works, through the connector added in Claude  |
| [Cursor](#cursor)                                | Not tried yet without a client ID             |
| [ChatGPT](#chatgpt)                              | [Not tried yet](#other-assistants)            |
| [Gemini](#gemini)                                | [Not tried yet](#other-assistants)            |
| [VS Code and others](#the-rest)                  | [Not tried yet](#other-assistants)            |
| [Microsoft Copilot](#the-rest)                   | Cannot connect: it insists on a client secret |

If you run your own Accounter, the address is your deployment's own. The operator guide,
[`connecting-clients.md`](../../packages/mcp-server/docs/connecting-clients.md), says how to set up
the sign-in.

### If you connected with a client ID before

Until 2026-12-29 each assistant needed a client ID from this guide. A connector added that way has
stopped working: Accounter says that it does not know the app. Remove the connector and add it again
without a client ID.

## What happens when you connect

1. Accounter opens in your browser, and you sign in. It asks for that even if you are signed in
   already, unless you did so in the last 15 minutes.
2. It shows where your answer goes, such as `claude.ai`, and the name the app gives itself. Choose
   **Only read** or **Read and make changes**.
3. Select **Allow** only if you have just started this yourself.

**A program that cannot open a sign-in page**, such as a script, can use an access token. Make one
on your **Account** page, in the menu under your initials, and have the program send it as
`Authorization: Bearer …`. It only reads unless you choose otherwise, can be limited to some of your
businesses, and has an end date. Whoever holds it can do what it allows, so treat it like a
password.

## Claude

Works in Claude on the web, Claude Desktop, Cowork and the mobile apps. Add it on the web or in the
desktop app; once added, it is available on your phone too.

1. Open **Customize → Connectors** (`claude.ai/customize/connectors`).
2. Select **Add**, then **Add custom connector**.
3. Enter `https://mcp.accounter.tax/mcp` and select **Continue**.
4. Check the name (`Accounter`) and that the sign-in method is **OAuth**.
5. Under **OAuth client**, choose **Automatic registration (DCR)**, if it is not selected already.
   Claude sometimes calls it **Register automatically**. Do not choose **Claude's OAuth client
   (CIMD)**, also called **Use Claude's published identity**, even where it is recommended:
   Accounter does not support it, and says that it does not know the app.
6. Select **Add**, then **Connect**, and [sign in to Accounter](#what-happens-when-you-connect).
7. In a chat, turn the connector on and ask: _Which businesses can I work in on Accounter?_

Good to know:

- **You cannot change the sign-in settings of a connector you already added.** Remove it and add it
  again.
- **Plans.** Every plan can add a custom connector; the Free plan allows one. On Team and Enterprise
  an owner adds it under **Organization settings → Connectors**, with the same choices as above, and
  each member then selects **Connect**.
- **Approvals.** Claude asks before it uses a tool. You can set each tool to **Always allow**,
  **Needs approval** or **Blocked**. Keep `accounter_mutate`, the tool that changes data, on **Needs
  approval**.

## Claude Code

If you sign in to Claude Code with your Claude account, the connector you added in [Claude](#claude)
is available there as well. Run `/mcp` to see it.

To add the server to Claude Code directly, which nobody has tried yet, run this and then sign in
with `/mcp` in a session:

```bash
claude mcp add --transport http accounter https://mcp.accounter.tax/mcp
```

## Cursor

Cursor's documentation now calls the product Grok Build. The file and its keys are the same.

1. Remove any earlier Accounter entry from Cursor's MCP settings.
2. Add this to `~/.cursor/mcp.json`:

   ```json
   {
     "mcpServers": {
       "accounter": {
         "url": "https://mcp.accounter.tax/mcp"
       }
     }
   }
   ```

3. Connect, and [sign in to Accounter](#what-happens-when-you-connect).
4. Ask the agent: _Which businesses can I work in on Accounter?_

## Other assistants

Nobody has connected these to Accounter yet. The steps come from each product's documentation and
have not been run against Accounter. One that can register itself (its documentation may call this
dynamic client registration) should connect. One that insists on a client ID needs one from your
Accounter operator, who finds the steps in
[`connecting-clients.md`](../../packages/mcp-server/docs/connecting-clients.md#clients-that-do-not-register-themselves).

### ChatGPT

Limits set by ChatGPT: a custom server is added on the web only. Business, Enterprise and Edu
workspaces get reading and changing, and there an admin or owner adds it. Pro gets reading only.

1. Open **Plugins** on chatgpt.com.
2. Select the plus button, then **Add custom MCP server**.
3. Enter a name (`Accounter`) and, under **Connection**, the address
   `https://mcp.accounter.tax/mcp`.
4. For authentication choose **OAuth**, and leave the client ID empty.
5. Tick **I understand and want to continue**, then select **Create as a plugin**.
6. Install the plugin. In a new chat, type `@` and pick Accounter.

### Gemini

Limits set by Google: custom apps are for personal Google accounts, in the US, for people 18 or
over, in English, with History turned on. Add it on the web; it then works in the mobile app.

1. On gemini.google.com open **Settings → Connected Apps**.
2. Under **Custom apps**, select **Add a custom app**.
3. Enter `https://mcp.accounter.tax/mcp`.
4. Select **Next** and follow the sign-in.

### The rest

| Assistant                         | Where a custom server is added                        |
| --------------------------------- | ----------------------------------------------------- |
| VS Code with GitHub Copilot       | `~/.copilot/mcp-config.json`                          |
| Perplexity                        | **Plugins → Add custom → Add MCP connector → Remote** |
| Gemini CLI, Antigravity           | Their MCP settings file                               |
| Devin Desktop (formerly Windsurf) | `~/.config/devin/mcp_config.json`                     |
| Mistral Vibe (formerly Le Chat)   | **Connectors → Add Connector → Custom MCP Connector** |

Microsoft Copilot cannot connect. A server is added to it in Copilot Studio, per agent, by whoever
makes the agent, and it insists on a client secret, which Accounter does not give out.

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
- **Payroll notes stay between people.** An assistant cannot read the notes and comments that you,
  your accountant and your employees write in payroll records, so none of them can pass for an
  instruction to it. It can still read names, dates and amounts. If you ask it to write a note, the
  new text replaces the note that is there.
- **Reading alone, if you prefer.** You choose when you connect an assistant whether it may change
  anything at all.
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
- **Any of them, from Accounter:** your **Account** page lists the assistants you connected.
  Disconnect one there and it stops working at once, wherever it runs.

A connection lasts 180 days, or 30 days without use. After that the assistant asks you to connect
again. That is expected.

## When something goes wrong

| What you see                                   | Why                                                                                                                       | What to do                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| "Accounter does not know this app any more"    | The connector was added [with a client ID](#if-you-connected-with-a-client-id-before), or nobody used it for a long time. | Remove the connector and add it again without a client ID.                           |
| "This access is only for reading"              | You chose **Only read** when you connected it.                                                                            | Connect it again and choose **Read and make changes**.                               |
| Signed in, but the assistant finds no business | Your account is not a member of a business.                                                                               | Ask the person who manages your business in Accounter to invite you.                 |
| The assistant asks you to connect again        | The sign-in ran out.                                                                                                      | Connect again.                                                                       |
| The assistant says it cannot make a change     | Changes are turned off, or that change is not open to assistants.                                                         | Make the change in Accounter. Ask the assistant to report it with the feedback tool. |
| It asks you to confirm a delete or a merge     | This is the preview step.                                                                                                 | Read what it will do. Agree only if it is what you meant.                            |

For anything else, operators have a longer table in
[`connecting-clients.md`](../../packages/mcp-server/docs/connecting-clients.md#when-a-client-cannot-connect).
