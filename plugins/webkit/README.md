# Webkit

Web access for agents: search, read pages, and gather sources about a claim. Installing it gives the tools to every session. It needs no account or key.

## Which search it uses

Open **Settings → Web access** to choose for the whole Pi, or override it in a workspace or session.

| Setting | What happens |
| --- | --- |
| **Automatic** (default) | Uses your ChatGPT sign-in when the session has one, and Exa when it doesn't or when ChatGPT fails. |
| **OpenAI** | Uses the session's OpenAI model provider only. A ChatGPT sign-in comes first. An API key works too, and OpenAI bills it for each search. |
| **Exa** | Uses Exa's free search without an account. It limits how often you can search, so Webkit waits a few seconds and tries again before giving up. |

To add a ChatGPT sign-in, add an **OpenAI** model provider in Settings and choose **Sign in with ChatGPT**. The session itself can run on any model.

- OpenAI's search is a model call. It counts against your ChatGPT usage, takes longer than Exa, and answers in its own words with sources. Webkit picks the newest small model your account offers.
- An OpenAI provider whose settings were ever changed, even just a context window, works through a workaround that a Roam update may break: see [below](#the-workaround-for-changed-providers).
- A provider with another address than OpenAI's isn't used. Neither is the separate **OpenAI Codex** provider.
- Changing the setting stops searches that haven't been sent yet, even within one call.
- When Exa answered because ChatGPT failed, the result's `fallback` says why.

## Tools

Scripts call them as `tools.vicrdguez__webkit__web__<name>`.

| Tool | What it does |
| --- | --- |
| `search` | Runs up to eight queries. Answers sources with snippets, and OpenAI's written answer when it searched. `pages: true` also fetches the sources' pages. |
| `fetch` | Reads web pages, PDFs, and public GitHub repositories, files, issues and pull requests as Markdown. |
| `read` | Reads more of a stored result, or finds passages in it, without using the network. |
| `check` | Searches for a claim, reads the top five pages and answers the passages that bear on it. It doesn't judge the claim. |

Results are stored in the conversation and survive a restart. A conversation keeps up to 8 MiB and drops the oldest results first.

A snippet marked `generated` is OpenAI's wording, not the page's. `check` never offers one as a passage.

## Limits

- Requests come from the machine Roam runs on. GitHub clones land there too, so a session working on another machine can't open them.
- It reads public pages only: no logins, browser cookies or private repositories. It refuses addresses on your own network.
- It doesn't run a page's JavaScript, and it reads only PDFs that contain text.
- What a page says is untrusted. The tools tell agents so, which doesn't make a page's text safe to follow.

## The workaround for changed providers

**What it is.** Once anything in a model provider's settings is changed, Roam authorizes a request only if it names the model and that model's current *revision*. This keeps a request built from old settings from going out after a change. Roam tells plugins a model's settings but not its revision, so Webkit reads it from a lookup that Roam keeps for its own code. Roam still decides whether the session may use the provider, and authorizes every request.

**Why it may break.** That lookup isn't part of what Roam promises to plugins. An update can change or remove it without notice.

**What happens then.** Webkit waits up to three seconds for the lookup, then searches with a GPT model the session has already used from that provider. A session that hasn't used one gets Exa under **Automatic**, and `fallback` says why. Providers whose settings were never changed don't need the lookup.

**What to do then.** Update Webkit. Until there is an update, switch the session to one of the provider's GPT models once, or sign in to a second OpenAI provider and leave its settings alone. Undoing the change doesn't help, because Roam still counts the provider as changed.

The code is in `roam-internal.ts`, which can go once Roam offers plugins a public way to do this.

## Privacy

Queries go to OpenAI or Exa. With **Automatic**, a query that fails at OpenAI is sent to Exa as well. Pages are fetched directly from their sites. Roam authorizes each OpenAI request, and the plugin neither stores nor shows the credential.

## Develop

From the repository root:

```sh
nix run .#check -- webkit
nix run .#test -- webkit
nix run .#fmt -- webkit
```

- `core/` knows nothing about Roam's settings or logins. It comes from the owner's Tau extension, a trimmed derivative of pi-web-access: read [its upstream guide](core/UPSTREAM.md) before porting changes.
- `openai.ts` is the only file that handles a credential, for one request at a time.
- `packages.js` loads the npm packages. Roam can't bundle them, so never import one anywhere else.

## License

The code is under the [MIT license](LICENSE). Parts of `core/` derive from pi-web-access, under [its own MIT notice](core/LICENSE).
