# Google Workspace Admin Toolkit

A simple menu for common Google Workspace admin jobs that are slow to do by hand:

| Menu | What it does | Needs |
|---|---|---|
| 1. Check my setup | Tests every key and permission and tells you exactly what to fix | Nothing |
| 2. Check email DNS | Checks MX, SPF, DKIM and DMARC of any domain and says what is wrong | Nothing (no login) |
| 3. List domains | Lists all domains in your Workspace with their verified status | Google key |
| 4. Add domains | Adds domains to Workspace, adds the verification TXT, MX, SPF and DMARC records in Cloudflare, then waits until Google verifies them | Google key + Cloudflare token |
| 5. Remove domains | Removes secondary domains and (optionally) their Google DNS records | Google key (+ Cloudflare token) |
| 6. Remove email aliases | Removes aliases from all users, or only aliases of one domain | Google key |

## Safety

- Every change is previewed first. Nothing changes until you say yes.
- Removing data asks you to type `yes`.
- It never deletes your other email records: existing MX records of another provider and SPF records that list other services are left alone and reported to you.
- Running it again is safe: finished steps are skipped.
- Every run saves a CSV report in the `reports` folder.
- It does not need your admin password. It uses a service account that you can switch off at any time.

---

## Setup (about 15 minutes, only once)

### 1. Install Node.js

Download the LTS version from <https://nodejs.org> and install it with the default options.

### 2. Create a Google Cloud project and turn on 2 APIs

1. Open <https://console.cloud.google.com> with your Workspace super admin account.
2. Top bar → project picker → New project → give it a name → Create.
3. Search for Admin SDK API → Enable.
4. Search for Google Site Verification API → Enable.

### 3. Create a service account key

1. Menu → IAM & Admin → Service accounts → Create service account. Any name, then Done (no roles needed).
2. Click the new service account → Keys → Add key → Create new key → JSON.
3. A file downloads. Move it into this folder and rename it to `service-account.json`.

> This file is a master key. Never email it, never upload it to GitHub, never share it.

### 4. Allow the service account in the Admin console (domain-wide delegation)

1. Open the service account details and copy its Client ID (a long number). The setup check (menu 1) also shows it.
2. Open <https://admin.google.com> → Security → Access and data control → API controls → Manage domain wide delegation → Add new.
3. Paste the Client ID, and paste these scopes in one line:

```
https://www.googleapis.com/auth/admin.directory.domain,https://www.googleapis.com/auth/admin.directory.user,https://www.googleapis.com/auth/siteverification
```

4. Authorize. It can take a few minutes to start working.

### 5. Create a Cloudflare API token (only for adding/removing domains)

1. <https://dash.cloudflare.com> → profile icon → My Profile → API Tokens → Create Token.
2. Use the template Edit zone DNS. Under *Zone Resources* choose All zones (or the zones you need).
3. Continue to summary → Create Token and copy it.

### 6. Fill in `.env`

Copy `.env.example`, rename the copy to `.env`, open it with Notepad, and fill in:

```
GOOGLE_ADMIN_EMAIL=admin@yourcompany.com
GOOGLE_KEY_FILE=service-account.json
CF_API_TOKEN=paste-your-cloudflare-token
```

---

## Run it

Windows: double-click `start.bat`. The first run installs what it needs.

Mac / Linux: open a terminal in this folder and run:

```
npm install
npm start
```

Start with 1. Check my setup. When everything shows ✓, you are ready.

When the menu asks for domains, type them separated by spaces, or press Enter to read them from a file (`domains.txt` for adding and checking, `domains-remove.txt` for removing). See `domains.sample.txt`.

---

## Command line (optional)

```
node src/cli.js doctor
node src/cli.js check example.com example.org
node src/cli.js domains list
node src/cli.js domains add --file domains.txt            # preview only
node src/cli.js domains add --file domains.txt --apply    # make the changes
node src/cli.js domains remove old-brand.com --dns --apply --yes
node src/cli.js aliases remove --domain old-brand.com --apply --yes
node src/cli.js aliases remove --users users.txt          # preview for listed users only
```

Without `--apply` nothing is changed.

---

## Troubleshooting

| Message | Fix |
|---|---|
| `unauthorized_client` | Step 4 is missing, the Client ID is wrong, or a scope is missing. Wait 5 minutes after saving. |
| `... API has not been used ... or it is disabled` | Step 2: turn on the API named in the message. |
| `Not Authorized to access this resource` | `GOOGLE_ADMIN_EMAIL` must be a super admin. |
| `invalid_grant` | Check `GOOGLE_ADMIN_EMAIL` and your computer's date and time. |
| `Not found in your Cloudflare account` | Add the domain to Cloudflare first, or check the token's zone access. |
| Domain stays *pending* | DNS can take up to an hour. Run Add domains again with the same list. |
| `Domain is in use` when removing | Remove or rename users, groups and aliases on that domain first (menu 6 can remove the aliases). |

## When you are done

For best security, you can delete the service account key in Google Cloud and the delegation entry in the Admin console, and delete the Cloudflare token. Create new ones next time.

## License

MIT
