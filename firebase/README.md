# Client portal and sign-in (no card needed)
Client uploads in the portal -> `Tools/nano-helper` on the PC makes the captions -> admin opens the job in Ayah Studio (Clients), edits, `Send to client` -> client approves or asks for a change.
Logins, jobs, websites: Firebase free plan (Spark). Files: Backblaze B2 (first 10 GB free). User 2026-12-26: NO card anywhere, so no Firebase Storage, no Cloud Functions.

| Part | Where |
|---|---|
| Who may do what | `firestore.rules`; tests: `npm test` (Java 21+, firebase-tools) |
| Shared code | `web/src/cloud`: `config` (project), `firebase` (sign-in), `jobs` (client), `upload` (files in parts), `desk` (admin) |
| Portal | `web/portal` (English + Arabic: `words.ts`); `node web/tools/portal.mjs dev` -> http://localhost:8792 |
| Admin in Ayah Studio | `web/src/ui/desk.ts`, `account.ts`; on this computer only with `?cloud` in the address |
| Captions, links, deleting | `Tools/nano-helper/Start.bat` (`helper.py`, `files.py`, `near.py`; `python -B test_near.py`) |
| Publishing | `node firebase/publish.mjs` = build + checks only; `--live` = publish (ask the user first) |

How a file travels: page writes `uploads/{id}` = asked -> helper answers with a signed link per 10 MB part = open -> page sends the parts straight to Backblaze = done -> helper checks the size, joins them = stored, and moves the job on. So the helper (PC) must run while a client uploads and while the admin sends; otherwise the page waits and goes on later. Links last 6 days, the helper renews them. Limits: 500 MB, 5 minutes, 9.5 GB in all (then new uploads are refused). Deleted: original 3 days, finished video 30 days after approval; B2 keeps old versions, so `Files.wipe` deletes every version. Captions and template pictures are in Firestore.

Free limits (read 2026-12-26): Firebase Hosting 10 GB stored, 360 MB/day sent (their other page says 10 GB/month), over it = sites off until next month; Firestore 1 GiB, 50K reads + 20K writes a day; 50K users a month. B2: 10 GB stored, downloads up to 3x the average stored a month; what happens to an account without a card after that is not stated. First real job: 48 s = 60 MB in + 33 MB out.

The editor on the helper's PC opens the client's file from there, not from Backblaze (`near.py`, port 8768, only for the editor's site, password per job in `private/links.near`; `web/src/cloud/near.ts` takes Backblaze when anything fails). The copy goes within 6 hours of the approval. Chrome may ask once whether the site may reach this computer.

Try it without the internet: `npm run emulators` here + a local S3 server (`moto_server -p 9000`, its address in `storage.json`) + the helper with `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-ayah NANO_HELPER_HOME=<test folder>`, then the portal and http://127.0.0.1:8790/?cloud. Stopping the emulator can leave its java process on port 8080.

## Setting it up once
1. DONE 2026-12-26 (project `ayahstudio`, Firestore eur3, sites `ayahstudio` + `ayahstudio-portal`). **Firebase** (console.firebase.google.com): new project, stay on the free Spark plan. Authentication: Email/Password and Google on. Firestore: create, production mode. Hosting: Get started, then add a second site `<project>-portal`. Authentication > Settings > Authorised domains: add `<project>-portal.web.app` (else Google sign-in fails in the portal).
2. DONE. Project settings > Your apps > Web: the values go into `web/src/cloud/config.ts` (not secret).
3. Project settings > Service accounts > Generate new private key -> save as `%LOCALAPPDATA%\AyahStudio\nano-helper\key.json`. SECRET: never in this folder, never in a chat.
4. Bucket DONE (`ayahstudio`, `s3.eu-central-003.backblazeb2.com`). **Backblaze** (backblaze.com, B2): new bucket, files Private, note its Endpoint. Application Keys > Add: access to ALL buckets (one bucket is not enough to let the websites in), Read and Write. The key shows once. NOT the Master key: the S3 interface refuses it. Sign-up form stays empty in Chrome with the ad blocker: use the app's browser.
5. `Tools\nano-helper\Start.bat --storage <endpoint> <bucket>`: paste keyID and key there. SECRET, as above.
6. The tool on this PC is signed in to another Google account: `npx firebase login:add` (user, in `firebase/`), then `node firebase/publish.mjs --live --account <owner's email>` (Claude, after a yes). Sign in to Ayah Studio once, then `Start.bat --setup <your email>`: makes you the admin, lets the sites use the bucket and tries an upload as a browser does.
