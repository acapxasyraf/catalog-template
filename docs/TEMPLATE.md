# Running many stores from this template

Each store is its own copy of this repository with its own Cloudflare Worker, D1 database and R2
bucket. A store's name, logo, colours, contact details, currency and products live in its database
and bucket, not in the code. Every store therefore runs the same code, and template updates merge
cleanly.

```
template repo ──(weekly check)──▶ pull request in the store repo ──(you merge)──▶ deploy workflow
                                                                                   1. new database migrations
                                                                                   2. new Worker version
```

## 1. Create a store repository

Copy the template **with its history**. The sync needs shared history to merge updates. GitHub's
“Use this template” button starts a new history, so don't use it. A fork works if the store repo
can be public; for a private store repo, copy it like this:

```bash
git clone --bare https://github.com/<you>/<template>.git
cd <template>.git
git push --mirror https://github.com/<you>/<store-repo>.git   # create the empty private repo first
cd .. && rm -rf <template>.git
```

## 2. Create the store's Cloudflare resources

```bash
npx wrangler login
npx wrangler d1 create <store>-db          # note the database_id it prints
npx wrangler r2 bucket create <store>-media
```

Leave `wrangler.jsonc` as it is: it belongs to the template. The store's names and ids go in
GitHub (step 3) or in `store.config.json` on your computer (copy `store.config.example.json`;
the file is git-ignored).

## 3. Settings in the store repository on GitHub

Under **Settings → Secrets and variables → Actions**:

| Kind | Name | Value |
|---|---|---|
| Secret | `CLOUDFLARE_API_TOKEN` | API token from the Cloudflare dashboard (My Profile → API Tokens). Start from the “Edit Cloudflare Workers” template and make sure it includes **D1: Edit** and **Workers R2 Storage: Edit** |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | Your account id (Workers & Pages overview page) |
| Variable | `WORKER_NAME` | e.g. `kedai-batik`; the store opens at `https://kedai-batik.<subdomain>.workers.dev` |
| Variable | `D1_DATABASE_NAME` | e.g. `kedai-batik-db` |
| Variable | `D1_DATABASE_ID` | the id from step 2 |
| Variable | `R2_BUCKET` | e.g. `kedai-batik-media` |
| Variable (optional) | `CUSTOM_DOMAIN` | the store's own address, e.g. `kedai-batik.example.my`. The domain must be on Cloudflare in the same account, and the API token needs **Zone → Workers Routes: Edit** for it. The workers.dev address then redirects there |
| Variable | `TEMPLATE_REPO` | `<you>/<template>`, which turns on weekly update checks |
| Secret (optional) | `TEMPLATE_SYNC_TOKEN` | needed if the template repo is private, or when an update changes files in `.github/workflows` (GitHub does not let the built-in token change workflow files). Use a fine-grained token with Contents, Pull requests and Workflows (read and write) on the store repo, and Contents (read) on the template |

Push to `main` (or run **Actions → Deploy → Run workflow**) to deploy. Then save the setup token
once; secrets stay on the Worker across deploys:

```bash
npx wrangler secret put SETUP_TOKEN --name <WORKER_NAME>
```

Open `/admin` on the store, enter the token, and create the seller's account.

## 4. Receiving updates

- Every Monday, **Actions → Template updates** checks the template. If there is anything new, it
  opens a pull request named “Update from template”. The description lists the changes, any
  database migrations, and the new version number. You can also run it by hand from the Actions tab.
- Merging the pull request deploys it. The deploy applies only the migrations this store's database
  has not run yet, then publishes the new Worker. Products, settings and photos are untouched.
- The admin **Account** page shows the template version each store runs.
- If the store's code was changed in the same places as the update, the workflow opens an issue
  instead of a pull request. Merge by hand:

  ```bash
  git fetch https://github.com/<you>/<template>.git main
  git merge FETCH_HEAD      # fix conflicts, then commit and push
  ```

To check for updates locally: `npm run template:sync -- https://github.com/<you>/<template>.git`.

## Rules that keep updates safe

For changes to the template:

- **Never edit a migration that has been released.** Add a new numbered file in `migrations/`.
  Prefer additive changes (new tables, new nullable columns) so a store can deploy the new code
  even if its migration runs a few seconds later.
- New settings need a default in `DEFAULT_SETTINGS`. Stored settings are merged over the defaults,
  so existing stores pick the new setting up without a migration.
- Keep CSV columns and URLs (`/p/<slug>`, `?v=<id>`) stable; sellers' spreadsheets and links shared
  on WhatsApp depend on them.
- Bump `version` in `package.json` and add a `CHANGELOG.md` entry for each release.
- Run `node scripts/screenshots.cjs` against a freshly seeded local database before releasing.

For a store:

- Change branding and content in the admin, not in code.
- To give a store repository its own front page on GitHub, put it in `.github/README.md`. GitHub
  shows that file in place of the root `README.md`, and template updates never touch it.
- Code changes are possible, but every changed line can conflict with a later update. Keep them
  small, and if they would help other stores, make them in the template instead.

## Alternative: one deployment for every store

The template could instead serve all stores from one Worker, choosing the store by domain name and
keeping every store's data in a shared database. Updates would then reach every store at once, with
no per-store repositories or pull requests. The trade-offs: every query and upload must be scoped to
a store, one bad release affects every store at the same time, and all stores share the free-plan
limits. That is a larger change and is not built.

## Releases for the hub's hosted stores

Stores that the hub creates itself (self-serve sign-ups) are not separate repositories: the hub deploys
them from a **release**, one build of this template. `node scripts/release.mjs` writes it
(`dist/release.json`: the bundled Worker, everything in `public/` and every migration). Pushing a tag
such as `v1.9.2` runs `.github/workflows/release.yml`, which builds it and uploads it to the hub
(`HUB_URL` variable, `HUB_RELEASE_KEY` secret = the hub's `RELEASE_KEY`). The hub lists it under
**Releases** and rolls it out to its stores, demo first.
