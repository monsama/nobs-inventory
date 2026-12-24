<img src="public/logo.svg" alt="" width="56" align="left">

# NOBS Inventory
<br clear="left">

Inventory for PCs, servers, storage, phones, network gear, PLCs, patch panels and racks, with their relations. A small Node/Express API stores everything in one SQLite file. The page is `public/index.html` with its modules in `public/js/`. It shows nothing until you sign in, and saves everything on the server.

## Releases

Each version is a tag (`v0.2.0`) with a downloadable archive and checksum on the GitHub releases page, and a Docker image `ghcr.io/monsama/nobs-inventory:<version>`. The install pulls that image; it builds from source only if the pull fails.

To release, raise the version in a pull request (`npm run bump 0.9.7`) and merge it: a merge to main that changes `VERSION` starts the **release** workflow, which tags the version and publishes it. It skips the unit tests when the pull request's CI already passed on the same files. `scripts/release.sh 0.9.7` does the same from a local main, and the workflow can still be run by hand (Actions → release → Run workflow). A version that is already tagged is refused.

## Set up

On a Linux server with Docker and the Compose plugin:

    git clone https://github.com/monsama/nobs-inventory && cd nobs-inventory
    sudo NI_HOST=inventory.example.ch ./deploy-nobs.sh

The script creates `.env` (settings) and `secrets/` (admin password, LDAP service password, Lansweeper token), starts the app, waits until it is healthy, and starts the shared proxy. It shows the first admin password once. Change it after the first sign-in (Settings → Users).

Requirements: Docker Engine with the Compose plugin, ports 80 and 443 reachable, and a DNS name (internal or public) pointing at the server.

### The shared proxy

HTTPS comes from one Caddy for the whole server, in `proxy/`: its own Compose project (`nobs-proxy`), so other services (a wiki, say) can run next to the inventory behind the same ports 80 and 443. Each service has a file in `proxy/sites/`; the inventory's, `inventory.caddy`, is written from `NI_HOST` by `deploy-nobs.sh` and `update.sh`. The services reach each other on the Docker network `nobs-proxy`.

Without the proxy the app packs a large inventory with gzip itself (several times smaller on the wire; a 5000-device inventory goes from about 12 MB to well under 1 MB); behind the proxy it is sent packed as it is. Answers that read every device (the whole inventory, the Software tab's index, the licences' use) are made once per change and kept in memory, so many open pages asking after a change cost the server one read. The installed software, most of what is left, is not loaded with the list: a device's page reads its own (`/api/software/<id>`), the Software tab reads an index of packages and versions from the server (`/api/software/packages`), not every device's full list (`/api/software` stays for other tools), and the Overview's licence counts come from the server (`/api/licence-use`). Until a device's software is read its panel says it is loading, and a save never touches the stored software. As a safety net the server refuses a save that would remove two or more installed packages at once: it keeps the stored ones, writes it to the log and the page reloads that device.

The live updates (`/api/events`, a stream of Server-Sent Events) go through the proxy as they come: the inventory's site has `flush_interval -1`, and the shared `headers` snippet does not compress `/api/events` or any request for an event stream. Health shows whether the page's live channel is connected; without it the page checks for changes by itself.

An install from before 0.9.26 had its own Caddy in the inventory's Compose file. `update.sh` moves it over: the certificate goes to `proxy/certificates/`, the site is written, the old Caddy is removed and the shared one started (a few seconds without HTTPS). The old `Caddyfile` and `certificates/` are kept in `backup/before-shared-proxy-*`. If the update fails, everything is switched back.

With another proxy already in front, leave it out: `sudo ./deploy-nobs.sh --no-proxy` (writes `NI_PROXY=none` to `.env`). That proxy then joins the network `nobs-proxy` and forwards to `nobs-inventory:8080`.

To add a service, put it on the network and give it a site file, e.g. `proxy/sites/wiki.caddy`:

    https://wiki.example.ch {
    	import tls_and_headers
    	reverse_proxy dokuwiki:8080
    }

then `docker restart nobs-proxy`. In the service's own Compose file:

    services:
      dokuwiki:
        container_name: dokuwiki
        networks: [nobs-proxy]
    networks:
      nobs-proxy:
        external: true

Certificates: each site can have a certificate of its own, so the inventory and a wiki can be renewed apart. A site without one, and a name no site answers to, gets the default certificate (`proxy/certificates/nobs.crt`), which the install creates self-signed, so the site works at once with a browser warning. Install a site's certificate as one PEM file with the key, the certificate and the CA in it (what an AD CS request script writes; a `.pfx` works too, the script asks for its password):

    sudo ./scripts/install-cert.sh inventory /root/cert/inventory.pem
    sudo ./scripts/install-cert.sh dokuwiki /root/cert/wiki.pem        # the site by its file in proxy/sites, or by a name: wiki.example.ch
    sudo ./scripts/install-cert.sh --info                              # every site, its certificate and how long it is valid

The script checks that the key belongs to the certificate, that it is valid and carries every name of the site (it warns otherwise and asks), keeps the old files in `proxy/certificates/old-*`, points the site's file at the new certificate (`proxy/certificates/sites/<site>.crt` and `.key`), checks the proxy's configuration with it and restarts the proxy. If the proxy refuses it, everything is put back. `--remove <site>` goes back to the default certificate; `default <bundle.pem>` replaces the default one (or the older form `<cert.pem> <key.pem> [chain.pem]`).

Settings → System → Health shows the certificate people get (names, issuer, valid until), read from the proxy; from 30 days before it ends, or when it is for another name, the Overview lists it under Needs attention.


Secrets live in `secrets/` and are mounted into the app container as files. They are never in `.env`, and `docker inspect` does not show them. Add the LDAP service password or the Lansweeper token by writing the value into the matching file in `secrets/`, then `docker compose restart app`.

## Operations

| Task | Command |
| --- | --- |
| Update to the latest release | `sudo ./scripts/update.sh` (backs up first; rolls back automatically if unhealthy) |
| Update to a release | `sudo ./scripts/update.sh 0.3.0` |
| Current version | `cat VERSION` and `grep NI_IMAGE .env` |
| Back up | `sudo ./scripts/backup.sh` → `backup/nobs-inventory-<time>.tar.gz` (checksummed, kept 14 days). Without a passphrase it leaves `secrets/` and the sheet key out (keep a copy of `secrets/` elsewhere). Set `BACKUP_PASSPHRASE_FILE=/path/to/passphrase` in `.env` (a file kept elsewhere too) and it is encrypted (`.tar.gz.enc`) with the secrets in it; `restore.sh` reads the same file or asks for the passphrase. It also carries a check made from the passphrase: `restore.sh` opens nothing that was changed after it was made (older backups without it are opened only with `BACKUP_ALLOW_UNCHECKED=yes`). `BACKUP_INCLUDE_SECRETS=yes` keeps them in an unencrypted archive |
| Restore | `sudo ./scripts/restore.sh backup/<file>.tar.gz` (type RESTORE to confirm) |
| Daily backup | installed by `deploy-nobs.sh` at 03:15 (set `INSTALL_BACKUP_CRON=false` to skip) |
| Logs | `docker compose logs -f` (the app), `docker logs nobs-proxy` (the proxy) |

Backups made by `backup.sh` contain the database, `.env`, the Compose file and the proxy (`proxy/`: its Caddyfile, every site file and the certificate). The secrets (`secrets/`, the sheet key, the passwords, tokens and keys in `.env` and the certificates' private keys) are in them only when they are encrypted (`BACKUP_PASSPHRASE_FILE`) or with `BACKUP_INCLUDE_SECRETS=yes`; otherwise keep a copy of them elsewhere, as a server rebuilt without it cannot open entry sheets, the Graph certificates' keys or the saved LDAP password. Copy the backups off the server and keep them private. The backups the app makes itself (Settings → Backups) never held the secrets and are unchanged. Restore replaces the inventory data; secrets (with `secrets/sheet_key`) are restored only with `RESTORE_SECRETS=yes`, and restore warns when the key on the server is not the backup's.

## Accounts and directory

- Local accounts: each user with a login gets a password under Settings → Users → Password. Passwords are stored as salted scrypt hashes.
- Connection security (Settings → Data sources → Active Directory): TLS with `ldaps://` (port 636), StartTLS on `ldap://` (port 389, encrypted before anything is sent), or none, which sends passwords readable and has to be chosen knowingly (as before with `NI_LDAP_ALLOW_PLAIN=1`). `NI_LDAP_STARTTLS=1` picks StartTLS for settings from the environment.
- A domain controller whose certificate still has a 1024-bit RSA key is refused ("key too weak"): renew it with a 2048-bit key. Until then, "Accept old certificates" in Settings lets the inventory connect (OpenSSL security level 1 instead of 2; the certificate is still checked against the CA and the name). Not recommended; switch it off once the certificate is renewed.
- When the certificate is the problem, Test connection says what the server presented: for whom, issued by which CA, until when, with which key, and what to do.
- A domain controller whose certificate your company's CA issued (AD Certificate Services) is trusted once that CA's certificate is added under CA certificate: export the root CA certificate as .cer (DER or Base-64). A server's own certificate is refused. `NI_LDAP_CA` (a file on the server) still works. Use the name the certificate is made for (`dc01.example.ch`), not an IP address.
- Groups: give `NI_LDAP_GROUP` and `NI_LDAP_ADMIN_GROUP` as the group's distinguished name (`CN=IT-Inventory,OU=Groups,DC=example,DC=ch`) to count people in groups nested inside it too; a plain name counts only direct membership. Plain `ldap://` addresses are refused unless `NI_LDAP_ALLOW_PLAIN=1`.
- An address saved in Settings uses a directory port (389, 636, 3268 or 3269); another one has to be allowed on the server with `NI_LDAP_PORTS`. A server that does not answer is reported the same way whatever the reason, so the connection test cannot be used to look around the network.
- Directory settings are edited in Settings → Data sources → Active Directory and saved in the inventory: server, sign-in name, search base, groups, service account. The service account password can be saved there too: it is kept encrypted with the server's secret key in a table of its own, never shown again, and not in the inventory, backups or logs. A password in the server environment (`NI_LDAP_SERVICE_PASSWORD` or `NI_LDAP_SERVICE_PASSWORD_FILE`) takes precedence. The `NI_LDAP_*` variables still work as a fallback when nothing is saved.
- Active Directory sign-in: set `NI_LDAP_URL`, `NI_LDAP_BIND`, `NI_LDAP_BASE`, `NI_LDAP_GROUP` and `NI_LDAP_ADMIN_GROUP`. People sign in with their directory password, which is never stored. Only members of `NI_LDAP_GROUP` may sign in; members of `NI_LDAP_ADMIN_GROUP` are admins, everyone else is a viewer.
- Sync schedule: each sync (Lansweeper API or report file, LDAP directory, Microsoft Graph) has its own interval and start time next to its Sync now button in Settings - off, every 1-12 hours, or daily. Defaults: Lansweeper and LDAP daily at 06:00, Microsoft Graph every 4 hours from 06:00. Syncs due at the same minute run in that order.
- Directory sync: set `NI_LDAP_SERVICE_DN` and `NI_LDAP_SERVICE_PASSWORD` for a read-only service account. The sync runs daily at 06:00 by default, or from Settings → Data sources → Active Directory. Users who left the directory are deactivated, not deleted, so their devices keep their owner.
- On and off: Active Directory and Entra & Intune each have a switch at the top of their page in Settings → Data sources, as Lansweeper has. Off, their syncs do not run (Sync now says so, the schedule skips them) and no device is added or changed from them; the data already there stays. Sign-in with AD accounts and with Microsoft is not affected: the switch is about the inventory sync only.
- Roles: admins change everything; viewers read and filter (everything, some sites, or only their own devices) but cannot save or import; No access names a person's devices without letting them in. A viewer or an editor can be limited to some sites (Settings → Users → Sees / Changes): the server then sends and accepts only those sites' devices. The server enforces all of this, not only the page.
- Recurring maintenance: any device can have tasks (test the UPS battery every 6 months, update firmware every year). Each has its next due date; Done… keeps the day, who and a note and moves the next date on by the interval. The Overview lists what is overdue or due within 30 days, the Table has a Next maintenance column, and the weekly e-mail names what is overdue or due within two weeks.
- Restore test: each Sunday at 03:30 the newest backup (the copy outside the server when that is on) is restored into memory, apart from the inventory, and counted. Health and Settings → System → Backups show the result; Test now runs it at once.
- Automatic backups: before syncs, pushes and imports (each sync once a day, before its first change) and once a day before the first change by hand. The newest 10 are kept (Settings → System → Backups) and, beside them, the first of each of the last 14 days, so a wrong change found days later still has a backup from before it.
- History: each device keeps its newest 200 lines. A Lansweeper address that changes on a device with its address from DHCP is not written to the history (it changes all the time). The page loads the inventory without the history and reads a device's history when its page opens. Health → Inventory size warns at 70% of the limits (100 MB for the inventory, 400 MB for the history), before saves are refused.
- Lansweeper push: no push for more than two days shows as late on Health and in the bell, more than seven as bad, which the weekly e-mail names too.
- Hangs: the app runs with an init process (`init: true` in Compose). When the server stops answering for 2 minutes (`NI_WATCHDOG_SECONDS`, 0 turns it off), or its database fails three health checks in a row, it ends itself and Docker starts it again (`restart: unless-stopped`); the log says why.
- Clear inventory (Settings → System → Backups): deletes the devices with their relations and history, after a backup. Optionally also the racks, the objects excluded from sync, the connections, and what the syncs bring back: the people from AD, Entra and Lansweeper (not admins, not you, not the user of a kept device), the rooms and sites nothing kept uses, and the models no kept device uses. The lists about the deleted devices (inventory checks, each sync's changes, unmatched devices) are emptied in any case. Factory reset goes further: everything but your own account, and the log.
- Sessions: a user can be signed in from up to five browsers at once. A sixth sign-in ends the oldest session. A session ends after 12 hours, or after 2 hours without use.

## Microsoft Graph (Entra and Intune)

Settings → Data sources → Entra & Intune reads each device's Entra join status, Intune enrolment and compliance, matched by serial number, else by name. It only reads. The join types are Entra joined, Hybrid joined (Graph's ServerAd) and Entra registered; a device with a computer account in AD (read by the LDAP sync) that Entra does not have shows as AD joined only.

When Entra lists one device more than once (an old record after a reinstall, or a hybrid-joined PC that is also Entra registered), the current record is used: one heard of in the last 30 days, then the one Intune manages, then joined before registered. The others are listed on the device and under the sidebar filter *Duplicates in Entra*, to be deleted in Entra. A record whose serial number or name fits two devices of the inventory is put on neither and listed under *Name or serial used twice*. A device Entra no longer has is marked as gone and counts as not in Entra. Set it up in four steps, all shown in the app:

**People from Entra** (optional, step 4 in Settings → Data sources → Entra & Intune; needs `User.Read.All`, Application, with admin consent): the sync also reads Entra's members (no guests).
- *Mark the people who are in Entra* (the default) notes on each person whose login is an Entra user's on-premises login or user principal name that Entra knows them. Settings → Users then shows, per person, LDAP, Entra, both or neither, and can show only one of these groups.
- *…and add the primary users of the devices* also adds the people Intune names as a device's primary user who are nobody here yet (source Entra), and gives them their devices. Their name, department and active state follow Entra.
- A person from LDAP or added by hand is never changed by Entra; one from Lansweeper only gets an empty name or department filled in. The LDAP sync and a directory sign-in take over a person Entra added, as one from Lansweeper.
- Without the permission the devices sync as before, and the sync says why people were not read.

**Secure Boot** (optional, in Settings → Data sources → Entra & Intune): the sync also reads whether Secure Boot is on, from Intune's health attestation of each Windows device it manages. Graph gives that only device by device, so the sync asks in batches of 20 (`$batch`) with the permission it already has (`DeviceManagementManagedDevices.Read.All`). The device shows Secure Boot on or off with the day it was reported, the sidebar has the filter *Secure Boot off*, and the Table a Secure Boot column. A device that has not reported it yet stays unknown.

A computer's or phone's page shows under **Directory** whether it has a computer account in Active Directory (from the LDAP sync, or hybrid joined), how it is in Microsoft Entra ID (formerly Azure AD: joined, hybrid or registered) and whether Intune manages it, coloured by compliance. The list itself shows only what needs a look (for example "Not compliant"). It is offered once Graph is set up or the LDAP sync has found computer accounts.

1. **Register an app in Entra**: Entra admin center → Applications → App registrations → New registration (single tenant, no redirect URI). Enter its Directory (tenant) ID and Application (client) ID in the app and click Save IDs.
2. **Permissions**: in the app registration, API permissions → Add a permission → Microsoft Graph → Application permissions: `Device.Read.All` and `DeviceManagementManagedDevices.Read.All`, then Grant admin consent.
3. **Certificate**: click Create a certificate. The server keeps it with its private key, encrypted with `secrets/sheet_key`; the key never leaves the server and is not in backups. Download the .cer (any time, from the list) and upload it to the app registration under Certificates & secrets → Certificates. Entra shows the same thumbprint as the list.
4. **Test connection**, then **Sync now**. The test names a certificate Entra does not know, a wrong ID, or a missing permission. The sync also runs by itself, every 4 hours from 06:00 by default.

To renew: create a new certificate, upload it, click Use this one, test, then remove the old one in the app and in Entra. `NI_GRAPH_TENANT`, `NI_GRAPH_CLIENT_ID`, `NI_GRAPH_CERT(_FILE)` and `NI_GRAPH_KEY(_FILE)` on the server still work and take precedence when all four are set.

## Finding your way

- **Tabs:** Overview, Devices (List and Table, switched above the list or with **V**), Floor plans, Network (Ports and IP addresses), Racks and Contracts & software (Contracts, Software and Contacts, switched the same way). Relationships open from a device: More → Relationships, centred on it.
- **Search:** the field at the top (Ctrl+K or /) finds devices, people, contacts, contracts and rooms. On every list (List, Table, Relations, Floor plans, Software, Contracts, Contacts) it also filters the list as you type, shown as a Filter chip over it; Esc closes the hits and keeps the filter, a second Esc clears it.
- **List:** every row has two lines: the name, and under it, quieter, the description (from AD or typed); a device without one shows its serial number there. Compact rows leave the second line out (it is in the name's tooltip). A row's status (In stock, Retired) and an ended warranty are small icons in fixed places, named in their tooltip. One row per device with the same columns for every type: Name (with the inventory number), User, Location, IP, Detail, a few chips and Last seen. Detail is the one column that depends on the type: the operating system on computers and phones, the model on the rest (Settings → Device types changes it). A monitor with no user or location of its own shows those of the device it is attached to (marked "via"); a virtual machine shows the host it runs on; shared devices show their responsible in grey. Chips say what needs a look (status, possible duplicate, warranty ended, Intune problem), at most two per row. Click a heading to sort by it (again to turn the order, a third time back); **Group by** type, location or user puts the devices in bands that fold. Hover a row for its tick: select several, or Ctrl / Shift + click. ↑ and ↓ move between rows. The choice is kept in this browser.
- **Every list works the same way** (List, Table, IP addresses, Printers, Software, Contracts, Contacts, Relations): the count comes first while a filter or search narrows the list (the whole inventory says nothing: the status bar has the number), then the list's filters, its actions on the right. In the List and the Table one **⋯** menu holds what is done with the list: Save view…, export (Excel, CSV; Excel or CSV from the List opens the Table, which has the columns) and printing, and in the Table also Import CSV…, Import patch list… and Report…. In the List a column with nothing in it on any row shown (IP, Detail, Last seen…) takes no room; when every device shown is at one site, the rows say the room only and the heading says the site (Room in Main). A search or filter that leaves nothing says "Nothing matches" with **Clear filters**, which also clears the list's own filters. Recent days read "today", "yesterday", "12 days ago", then the date; "since" dates stay dates. On a device's page, a panel you fold stays folded. The bar at the bottom stays quiet while everything is saved: it speaks up for saving, a change not saved, no connection or a device page with changes; the version is in Settings → About.
- **Device page:** the key facts on top (user, location, IP, last seen), then its parts as tabs: **Details**, **Relations** (with the path to the network), **Sources** (Lansweeper, AD, Entra & Intune) and **History** (timeline and changes). ← → move between the tabs; another device opens on Details.
- **Filters:** on a screen 1280 px or wider they sit beside the list; narrower, **Filters** in the top bar opens them over the list (on a wide screen the button is the icon only, with the number in force as a badge, so nothing moves when filters change). On a wide screen, drag the filters' edge to make them wider or narrower, or click the small tab in the middle of the edge to hide them; the strip left behind brings them back.
- **Long lists:** the List and the Table draw the first 500 devices; *Show all* draws the rest of that list. Another search or filter starts again with the first 500, so later changes stay quick.
- **Selected devices:** the bar with what can be done with them floats at the bottom of the list: open them, **Move to room…** (the rooms grouped by site, New room… for admins; kept from the next sync; one Undo), edit their fields, **Retire…** (all ticked, a reason, one Undo) or **Delete…** (for good, no Undo; a device Lansweeper still sends is offered *Retire and exclude* instead, as its next push would add it again). The Table's *Actions…* menu has the same.
- **Location lists** (device page, quick edit, New device, patch panels) show the rooms under their site; typing a room's first letters jumps to it. Admins find **New room…** at the end: site and name beside the list, no extra dialog.
- **Quick edit:** the pencil at the end of a row (on hover, in room of its own so it covers nothing) changes the description, the location or status, or hands the device out or takes it back, without opening it; each change is in its history with Undo. Retired opens the Retire dialog, In stock for a device someone has opens the take-back.
- **Settings** fills the window on a wide screen, its sections in a menu on the left; the address names the open page (for example `#settings/types`), so it can be linked or reloaded.
- **Software, Contracts and Contacts** have a search field of their own in the toolbar: every word typed must be found (accents and case ignored, so *muller* finds *Müller*), in any field: Software by package, version, licence, or a device that has it (name, inventory number, user, location), which opens the packages of that device; Contracts by name, number, kind, supplier, note, contacts or a device covered; Contacts by name, company, role, e-mail, phone (with or without spaces, +41 31 … also as 031 …), the devices they are responsible for or their contracts. The match is marked; Esc clears. It is the same search as the one at the top. **/** goes to it. A search there, with its filter (Only due, internal or external), can be kept under **Views** on the same toolbar (admins save and delete, everyone opens them); these views are not sent by mail. Admins tick several contracts, licences or contacts to delete them at once, change the supplier or end of several contracts (or the end and cost period of several licences), or move contacts to a company (they become its external contacts, and are no longer the internal responsible on devices); one **Undo** takes it back.
- **Where a field comes from** (Settings → Data sources, *Advanced: field by field*): **Change** opens the field's sources under its row, no dialog: each with its place (1 wins), *Updates* or *Only if empty*, arrows and a switch. A change applies at once with Undo and takes effect at each source's next sync; the line under the sources says what the field does now and how many devices get another value. *Back to the default* is there too.
- **Back and forward** (the browser's buttons, a mouse's side buttons, Alt + arrows) move between the views seen: the tab, the sidebar filters, the search. With a dialog open, Back closes it first; a dialog opened from Settings goes back to Settings, which stays visible (dimmed) behind it.
- **The address** names what is open: `?o=INV-0001` for a device, `?v=contracts` for a view, so a page can be copied, bookmarked or reloaded; Settings adds `#settings/<page>`.
- **New tabs:** Ctrl (⌘) + click, or the middle mouse button, on a device anywhere (its name in the List, a Table row, a device named in a port, a relation, a contract, the Overview), on a view in the tab bar or on a page of Settings opens it in a new browser tab, signed in. In the List, Ctrl + click elsewhere on a row still selects it; middle-click on a device's own tab at the top still closes it.
- **Type colours** say the kind of device: computers blue, servers violet, network teal, phones green, the rest neutral. The help under **?** (What the colours mean) and the Relations map's key show them by kind. A built-in type still in its old default colour takes the new one; any other colour picked in Settings stays.
- **Compact rows** (in the menu under your name) makes lists and tables tighter, kept in this browser.
- **Floor plans, Racks and Ports** follow the same pattern: the picker and its count first (areas and devices on the plan, rack units used as a short meter), the actions on the right. New plan is in the **Plan…** menu; an area's ⋯ and × show when the pointer is on its label. A rack's side panel stays in view beside it. On Ports the front panel comes first, then the picked port with its description, the port map and groups; **Port setup** (number of ports, naming) is last.
- **Filters:** a folded section says the filter it holds beside its name (*Types · PC*); which sections are folded, their order and whether More filters is open are kept in this browser. Types, locations and status on the left (the **Filters** button at the top left opens them; a double-click keeps them open beside the list, another double-click puts them away); warranty, Lansweeper checks, duplicates and Entra & Intune under More filters.
- **Gone from a source** (under More filters): devices a sync source had and no longer lists, from **Lansweeper**, **Active Directory** or **Entra & Intune** in particular, from **any** source, or from **every source it was in** (nothing lists it any more). Lansweeper: the push sends every active asset each day; each day counts the devices it brought, and once the next day starts it is judged: at least half as many as the last full day and it is a full day, far fewer (a query that failed, a filter set too tight) and it is set aside and said under Health. Settings → Data sources → Gone devices shows the size of the last 14 push days as small bars, a short day in amber, so a filter or query that brings fewer devices shows at once. A week of short days of about the same size is taken as the new size (devices really retired), and so is a week of short AD reads, so tracking never stays stuck; not when it is under a quarter of the old size, which is a broken query or search base and stays set aside under Health. A device not in the full pushes of two days is gone (a file uploaded by hand does not count). AD: a read that would take the mark from more than half of the devices that have it is set aside the same way. AD: its computer account is no longer there; the day it went is kept, with a line in its history, and the mark goes when it is back. Entra & Intune: the sync no longer finds it. The device page names its sources under the key facts, those gone marked, with when in the tooltip; the Table has a **Gone from** column that comes in with the filter. Retired devices are never listed. **Settings → Data sources → Gone devices** says per source how it finds them (for Lansweeper: since when, the last full push and its size, a push set aside), how many are gone, and lists them. The API gives `goneFrom` per device (`ls`, `ad`, `graph`), also in its CSV; the Table's Lifecycle columns include Last seen and Gone from. While the filter is on, admins get **Retire these N…** over the list: the reason is filled in (where they are gone from, changeable), each is taken out of its rack and its connections are given up, with a history line naming who, and one Undo. The Overview lists the devices **no source lists any more** under Needs attention, and the weekly e-mail names them.
- **A device page** shows its key fields and the ones that hold something; *Show all fields* lists the empty ones too. Links, maintenance, photos, software, responsibles and contracts a device does not have yet are offered on one *Add* line.
- **IP addresses** (Network → IP addresses): every address in use, also a second adapter's, with its device, whether it is static or dynamic (*IP assignment* on the device, settable in the list), its subnet and its problems: two devices on one address, a static address in a DHCP range, the gateway taken, an address outside its subnet. One subnet shows its free addresses too. Export as Excel, PDF, CSV or an A4 print view.
- **Printers on a computer** (from the Lansweeper push script): the printers set up on each Windows machine, only the real ones (by USB, on the network, shared by a print server; Print to PDF, XPS, OneNote and Fax are left out), each linked to its printer device by address or share. A USB printer not in the inventory yet is added as a printer attached to the computer with *Add as device*. A printer's page lists the computers that use it.
- **Table columns:** Columns → Basic, Network, Lifecycle or Costs, or each column under *Choose columns…*. Select rows for one *Actions…* menu (open, move, status, responsible).
- **Saved views:** *Save view…* (admins) keeps the filters, search, columns, column filters and sort under a name. Views are listed on the left for every user; one click brings a view back. Admins rename and delete them there.
- **CSV import** (Table → *Import CSV…*, admins): choose or paste a file (the delimiter is found), map each column to a field (guessed from its heading and remembered in the browser), then check each row: problems are listed, and a device already here (same serial number, else name, else MAC address) is skipped or has only its empty fields filled. One Undo takes the import back.
- **Settings:** Locations, Users, Device types, Network (VLANs, Subnets, Domains), Data sources (Fields, Lansweeper, Active Directory, Entra & Intune) and System (Health, Backups, E-mail, Log). Press **?** for the keyboard shortcuts.

## Overview, costs, contracts and licences

- **Overview** (first tab): one strip of figures (devices in use, in stock, the value and yearly costs where known), what needs attention (ended or ending warranties, contract notices due, over-used licences, and **Where are they?**: devices gone from every source, else not seen by any source for 90 days, else not scanned by Lansweeper for 3 months, each counted once under the strongest sign; the weekly e-mail lists the same devices). How long counts as not seen or not scanned (30 days to a year) is set under Settings → Data sources → Gone devices. *Where are they?* is also a filter under More filters → Last seen, so it can be kept as a saved view and sent by e-mail. From there, *Retire these* lists each device with a tick: those gone from every source ticked, the others left for you to confirm, yearly cost of running contracts and licences, the value of the devices in use, and, folded under Statistics, devices by type, site, status and operating system. Every line opens the list behind it.
- **Device costs**: each device has Price, Supplier and Invoice no. under Properties. The Table can show them (Columns menu) and the CSV export includes them, with the purchase and warranty dates.
- **Contracts** (the Contracts tab, with Software and Contacts beside it): maintenance, support, leases, subscriptions, licences and extended warranties, each with supplier, contract no., dates, cost (per year, per month or once) and the devices it covers. A contract that renews by itself runs on in terms (every month to every 3 years); its notice date is the notice period before the end of the current term. Notices due and contracts ending within 60 days are marked here and on the Overview. A device page lists the contracts that cover it and can add it to one. The currency (default CHF) is set in the Contracts toolbar.
- **Licences** (Contracts → Software): seats per software. A licence counts the devices, not retired, whose software name contains the licence's name, so “Microsoft 365 Apps” counts every language and version. Over-use is marked on the licence and on the package row.

## Contacts and responsibles

**Contracts → Contacts** holds the people who look after the devices: your own IT staff (internal) and the people at your IT partners (external: a service provider, a maker's support), each with role, e-mail, phone, mobile and a note (support hours, how to open a ticket). Internal people come first, then each partner company. E-mail and phone numbers are links, so they open the mail program or dial on a phone. An internal contact can be linked to one of the users.

Each device names one **internal** and one **external responsible**, on its page under Responsible, or for many devices at once in the table (select them, then Responsible…). The table has a Responsible column (under Columns), and Responsible can be the list's Detail column (Settings → Device types). A contact's "Responsible for n devices" opens those devices in the table. Deleting a contact takes it off its devices, with a line in their history. Contracts suggest the partner companies as suppliers. Contacts are in the backups.

## Cabling: patch panels, wall outlets and patch cords

Structured cabling runs switch port → patch cord → panel port → fixed cable → wall outlet → device, and is stored like this:

- **Wall outlets** are not devices: they belong to the ports of a patch panel, as `outlets: { P04: { name: '2.OG-R12-04', loc: 'Site / Room' } }`. A name is unique across all panels; the room is optional.
- **Patch cords** are relations of kind `patched`, from the panel and its port to a switch (or router, firewall) port: `{ from: panel, fromPort: 'P04', to: switch, port: 12, kind: 'patched' }`. A panel port has one cord, and a patched switch port counts as taken.
- **A device on an outlet** is connected to the panel port behind it, as before (`connected`, port `P04`).
- The panel's one `connected` link to a switch (its trunk, from before cords) still works: a port without a cord of its own goes that way.

The panel page lists its ports with outlet, cord and device; a dot shows the state (green: all there, amber: a device that leads nowhere or a cord without an outlet, grey ring: unused). Admins edit a port in its dialog, name outlets from a pattern (`2.OG-R12-{n}`), patch a range of ports in one go, or import a patch list (CSV with panel, port, outlet, room, switch, switch port); each has one Undo. A device is plugged into an outlet by its name (New device, or Relations). Its Path to the network shows the outlet and the panel port; the switch's Ports view shows "via PP-01 P04 → outlet → device". The search finds outlet names. Lansweeper's switch scans (SNMP) give the switch port a device is seen on alone: the push links it there ("Plugged into", with the port) and moves the link when the device moves. A connection made by hand stays, a port with several devices (an uplink, an access point, a phone with a PC behind it) is passed over, and a patched switch port counts as taken, so a device behind an outlet keeps its path through the panel. The device's Sources tab shows the port Lansweeper sees. A switch, router or firewall without a port count gets it from the same scans: its highest plain port number, the 10 Gbit/s ports at the end of the row as SFP+ (a count typed by hand stays).

## Links on devices

A device page has **Links**: its web interface, a share with its files, a remote console or documentation it hosts. Each link has a label and an address and opens in a new tab; Copy puts the address on the clipboard (useful for a share, which browsers often will not open). A device with an IP address offers its web interface (https:// or http:// with that address) in one click. Allowed are web pages (https, http), remote access (ssh, rdp, vnc, telnet), file transfer (ftp, sftp, smb) and Windows shares written as `\\server\share`; anything that could run in the page is refused, by the page and the server. The table has a Links column (under Columns), and Links can be the list's Detail column. Adding and removing a link is written in the device's history.

## New devices

A device Lansweeper, Active Directory or Entra and Intune finds is added to the inventory straight away, with the date it came. It shows **New** until you open it, and for an hour at most after you first see it (each person, in their own browser); **Added this week** on the left lists them for the week. Only the ones that need a decision wait in **Pending devices**: a possible duplicate (the same serial number or name as a device you have, or a docking station's second record), an address without a name or serial number, or one no source has seen for 90 days. Each says why it waits. When the question goes away (the device is seen again, or it waited from before new devices went straight in), the next sync adds it, as of the day it was found; the sync result says how many. The **Pending** tab says how many wait (the bell does not count them a second time); in Pending devices, the filter **Nothing unclear** and **Accept all** take in the clear ones, with Undo. The **Pending** tab at the right of the bar opens them; clicked again, or Esc, it goes back to the inventory. A source can be set to make every new device wait (Settings, its page, New devices).

## Locations from the sources

Settings → Locations shows **Sites and rooms** as a list with a detail beside it, as Device types: the sites with their rooms (and device counts) on the left, with a search that also finds a room by its names in the sources; on the right the site or room picked. A site has its name, its store room (taking a device back into stock proposes it) and the devices that have the site but no room. A room has its name and site (changing either renames it; its devices, plan areas, filter and saved views follow), its devices (*Show them*), a **Store room** switch, the floor plan areas that show it, and its **names in the sources** as chips: the AD, Lansweeper or office texts that mean this room (× removes one, devices keep their location; *Add a name from the sources* gives it one more). Its floor plan areas open the plan; **Draw on plan…** opens the site's plan to draw the room's area, with the room already picked. A room no longer needed is **merged into** another: its devices, names and plan areas go along, one Undo. An empty room can be deleted.


Settings → Locations lists what the sources call a device's location: AD's Location of a computer account, Lansweeper's building and location, and (if turned on) the office of a device's user. A text alone never becomes a location. Use one as a room, existing or new, or tick several and create them as rooms in a site at once (with Undo); the syncs then fill that room in on devices without a location. Above the list, **Location comes from** sets which sources fill the location and in what order, in place: each source has its number (1 wins), arrows to move it and a switch, with Undo. A source switched off fills nothing and its texts leave the list below. **User's office** (from AD or Entra) is the last fallback, with its own switch. Entra has no device location; only its users' offices. **Renamed in AD?** A text renamed in a source is never taken for a new room by itself: the devices keep their room. When devices in a room report a new text and the room's old text is reported by no device any more, a line above the list says so, with **Keep in** the room (the new text takes the old one's place) and, for a room named after the old text, **Keep and rename** it after the new one; one Undo each. With *Rooms from AD's location* on, the AD sync keeps such a device in its room instead of making a second one. **Rooms from AD's location** (off by default) makes each AD location text a room of the site you pick at every AD sync, for when AD's Location is kept by hand; Lansweeper's free text never does.

## Device types from Lansweeper

A device from Lansweeper gets its type in this order:
1. **Lansweeper type names** (Settings → Data sources → Lansweeper): an exact name, e.g. "DECT base" → VoIP phone.
2. **Type rules** (Settings → Data sources → Lansweeper): each rule looks at the Lansweeper type, the model, the name, the chassis, or all of the type, model and name, and names a type when any of its words is there. The first rule that matches decides. The app ships with rules for notebooks (chassis and model names), cameras and recorders, PLCs and drives, and switch models, and for Lansweeper's own type names. They can be changed, switched off, reordered or added to; **Back to the defaults** returns to the shipped list.
3. Windows' own role moves a computer between PC and server.

A virtual machine is a **Server** whose **Kind** is *Virtual machine*, not a type of its own. A synced server the rules call virtual (*Server (virtual)* as a rule's target or a Lansweeper type mapping: VMware Virtual Platform, Hyper-V's Virtual Machine, KVM, QEMU, VirtualBox, VMware Guest, the SimpliVity OmniStack controller) gets that Kind at start and after each sync, with a line in its history; one Windows calls a workstation stays a PC, marked virtual (a virtual desktop). A server no source can tell about (from Active Directory only, with no model) or entered by hand shows Kind *Not known* until a source or a person says. A Kind already set is kept. The List's Detail column says *Virtual · Windows Server 2022*, and the device page, the Table, search, plans and the map say *Server (virtual)*. Devices that had the old type Virtual machine (also from older backups, older pages and CSV files) become virtual servers, its own fields move to Server, and saved views filtered on it show the virtual machines. The push script links a virtual machine to the Hyper-V or VMware host whose scan lists it (*Runs on*), by its name; a guest that moves follows. Under Server the sidebar filters Virtual, Physical and Not known; Edit fields sets the Kind of many at once; the Table has Kind and Runs on columns; the Overview counts virtual and physical servers and lists those not known under data quality.

Rules apply to new devices. **Apply to existing devices…** shows which devices from Lansweeper would get another type, and changes only the ticked ones. A type set by hand on a device is never changed.

## Entry sheets

Settings → Users → Entry sheet makes a sheet for a person's first day: their devices (inventory number, type, name, model, serial number), their Windows sign-in name, a new initial password and lines to sign. It opens for printing at once and can be printed again or downloaded as a PDF later. Settings → Users → Company sets the company name and logo the sheets carry instead of NOBS Inventory (any image; it is kept as a PNG).

- The app does not change anything in Active Directory. Set the printed password on the person's AD account with "User must change password at next logon".
- The password is four groups of four letters and digits (about 90 bits), without characters that are easily misread, and meets the AD complexity rule.
- Kept sheets are encrypted (AES-256-GCM) with the key in `secrets/sheet_key` (`NI_SHEET_KEY_FILE`), which `deploy-nobs.sh` and `scripts/update.sh` create. Without it the app makes `sheet.key` in the data folder. The key is not in the database or in any backup: **keep a copy of `secrets/sheet_key` apart from the server**, or kept sheets cannot be opened after a move.
- The password is removed from a kept sheet once it is marked as Password changed, and at the latest after 14 days (checked daily at 06:00 and whenever sheets are listed). The rest of the sheet stays. A restore never brings back a removed password.
- Only admins can make, open and delete sheets. The log records who made or opened a sheet, never the password. A downloaded PDF holds the password while the kept sheet does.

## Lansweeper

- Direct API: set `NI_LS_TOKEN`. The sync runs daily at 06:00 by default, and from Settings → Data sources → Lansweeper. Before the first real sync, check the asset query against your Lansweeper schema:

      NI_LS_TOKEN=... npm run lansweeper:introspect -- AssetResources

  The query in `server/lansweeper.js` is written from public examples and has not been checked against a live tenant. Correct its field names there if introspection shows different ones.
- Push from the Lansweeper server (no API needed, works with a local install): in Settings → Data sources → Lansweeper, click **Create token** (admin), then **Download script**. Copy `Lansweeper-Push.ps1` to the Lansweeper server and run it there as the user that installed Lansweeper: `.\Lansweeper-Push.ps1`. The first run asks for the inventory's address and the token, checks both (it offers to trust a certificate Windows does not know), keeps them, and pushes. Then `-RegisterTask` for a daily run. `-Setup` asks again; `-DryRun` only shows the data. The token is shown once; **Revoke** stops the script. The server also accepts a token set in `secrets/feed_token` (`NI_FEED_TOKEN`), but that is not needed.
- Report file: upload a CSV under Settings → Data sources → Lansweeper, or set `NI_FEED_CSV=/feed/report.csv` with the report in `./feed`. Used when no token is set.
- Matching is by serial number, then name. Only the fields the policy allows are changed; what you set by hand stays.
- Besides the device, the push reads what this Lansweeper version has (a column it lacks is skipped and logged):
  - the network adapter's subnet mask, gateway, DNS servers and DHCP. A gateway other than its subnet's is marked on the device, and subnets the adapters are in that the inventory does not list are offered under Settings → Network → Subnets, to add with one click;
  - Lansweeper's IP locations. A device with no location gets the room whose name matches the IP location of its address (`Bern Lager` → `Bern / Lager`);
  - purchase date and warranty end. Warranties that end within 90 days, or have ended, are marked and can be filtered in the sidebar;
  - the Windows role (workstation, server, domain controller), which decides PC or server for a new device;
  - the department of the logged-on user, from the Active Directory users Lansweeper scans.
- The user Lansweeper reports on a device is a login (its `Username`). A person it names is added under Settings → Users with that login and, from the Active Directory users Lansweeper scans, the full name and department; devices show the full name. Persons from before 0.9.28, whose name was the login, get it as their login on the first start. When the LDAP sync or a directory sign-in brings the same login, the directory takes over that person (same record, so their devices stay assigned); a local account with that login is never taken over.

## API for other tools

Monitoring, a helpdesk or Excel Power Query read the inventory with a token an admin makes in Settings → Users → Access: `GET /api/v1/devices` (and `/devices/{code}`, `/contracts`, `/licences`, and `/people` for a token made with people), JSON or `?format=csv`, with `Authorization: Bearer nobs_…`. Read only. The OpenAPI 3.1 description is at `/api/openapi.json` (no token needed, it holds no data; the file is `server/openapi.json`), linked from the same page.

## Updating

`sudo ./scripts/update.sh` downloads the release (the archive and its checksum from GitHub), backs up, replaces the code files and starts the release image. It does not touch `.env`, `secrets/`, `certificates/`, `backup/` or the data volume. On a git clone it pulls `main` instead. The code from before the update is kept in `backup/code-before-update-*.tar.gz`.

The update script needs `curl`, `sha256sum` and `tar` on the host. An install from 0.2.4 cannot update with the script yet, because that version only works with git. Extract the 0.2.12 archive once over the install folder (`tar -xzf nobs-inventory-0.2.12.tar.gz -C /opt/nobs-inventory --strip-components=1`), then run `sudo ./scripts/update.sh 0.2.12`. From 0.2.5 on, the script alone is enough.

After installing the new code, the script hands over to the new version's own update script, which finishes the update (new secret files, starting the image) or switches back on a failure. Updates from an install of 0.9.11 or newer work this way.

**From 0.9.8 or older to 0.9.9 or newer:** the old script does not create `secrets/sheet_key`, so Compose does not start and the update switches back. Create the key once, then run the update:

    sudo sh -c 'umask 077; head -c 32 /dev/urandom | base64 > secrets/sheet_key'
    sudo chown 1000:1000 secrets/sheet_key && sudo chmod 400 secrets/sheet_key
    sudo ./scripts/update.sh

Keep a copy of `secrets/sheet_key` apart from the server: it encrypts the entry sheets and the Microsoft Graph keys.

## Backup

Use `sudo ./scripts/backup.sh` (see Operations): it copies the database with `VACUUM INTO`, which is consistent while the app runs. A plain file copy of `inventory.db` is not: the database runs in WAL mode, so recent changes may still be in `inventory.db-wal`. Otherwise stop the stack and copy the `nobs-inventory-data` volume.

The backups in Settings → System → Backups hold the inventory (devices, relations, history, types, locations, networks, plans with their pictures, contracts, licences, settings and the sealed entry sheets). They do not hold passwords, the push token, the Graph private keys, the saved LDAP password or the log: for a move to a new server, use `scripts/backup.sh` and restore with `RESTORE_SECRETS=yes`.

### A copy outside the server (optional)

The app can write one encrypted file of the inventory each night (02:30) to a share, so a copy survives the server:

1. Mount the share on the host (SMB or NFS), writable for user 1000, e.g. at `/mnt/backup-share/nobs`.
2. In `.env`: `NI_BACKUP_EXPORT_HOST=/mnt/backup-share/nobs` and `NI_BACKUP_EXPORT_DIR=/offsite`, then `docker compose up -d`.
3. In Settings → System → Backups: set the password (at least 12 characters), turn on *Copy each night*, and use *Copy now* once. Health shows when the last copy was made.

The files (`nobs-backup-YYYY-MM-DD-HHMM.nobsbak`) are AES-256-GCM encrypted with a key made from that password; the last 14 are kept (changeable). The password is kept encrypted on the server and is not in any backup: **keep it apart**, a copy cannot be read without it. Restore one in Settings → System → Backups → *Restore from file…*, or turn it back into a backup file on any computer: `node scripts/decrypt-backup.mjs nobs-backup-….nobsbak > backup.json`. Only the server decides the folder; the page cannot point it anywhere else.

Instead of a share, or as well, the same file can go to cloud storage, named in `.env`:

- Azure Blob Storage: `NI_BACKUP_EXPORT_AZURE_URL`, the container's URL with a SAS token that may create and write (`sp=cw`), e.g. `https://account.blob.core.windows.net/nobs-backups?sv=…&sig=…`.
- S3 (Amazon S3, MinIO, Wasabi …): `NI_BACKUP_EXPORT_S3_URL` (bucket URL, with an optional folder: `https://s3.eu-central-1.amazonaws.com/my-bucket/nobs`), `NI_BACKUP_EXPORT_S3_REGION`, `NI_BACKUP_EXPORT_S3_ACCESS_KEY` and `NI_BACKUP_EXPORT_S3_SECRET_KEY`. Give the key only the right to put objects in that bucket.

The app uploads and never deletes in the cloud: set a lifecycle rule there for how long the copies stay. The SAS URL and the secret key stay on the server: they are never shown or logged.

### Weekly e-mail (optional)

Once a week the admins can get a short list of what needs doing: warranties ending, contract notices due, people who left with devices out, devices waiting in Pending devices, the last backup and what Health marks bad. Set the mail server in Settings → System → E-mail → Mail server (server, security, sign-in, password, sender; the password is kept sealed on the server, never shown again, and dropped when the server or port changes), or in `.env` (`NI_SMTP_HOST`, `NI_SMTP_PORT`, and if needed `NI_SMTP_USER`, `NI_SMTP_PASSWORD`, `NI_SMTP_FROM`, `NI_PUBLIC_URL`), which then wins. Then in Settings → System → E-mail give the addresses, the day and hour, and use Preview and Send now once. **Preview this week's e-mail** works without a mail server too: it shows the e-mail as it would be sent.

## Development

    npm install
    npm test          # API, LDAP and feed tests
    NI_ADMIN_PASSWORD=dev-password-123 NI_DATA=./data npm start

Without a server, open `public/index.html` in a browser (or serve `public/` with any static server). The page then works from browser storage.
