# Client portal and sign-in (Firebase)
Client uploads in the portal -> `Tools/nano-helper` on the PC makes the captions -> admin opens the job in Ayah Studio (Clients), edits, `Send to client` -> client approves or asks for a change.

| Part | Where |
|---|---|
| Who may do what | `firestore.rules`, `storage.rules`; tests: `npm test` (Java 21+, firebase-tools) |
| Shared code | `web/src/cloud`: `config` (project), `firebase` (sign-in), `jobs` (client), `desk` (admin) |
| Portal | `web/portal` (English + Arabic: `words.ts`); `node web/tools/portal.mjs dev` -> http://localhost:8792 |
| Admin in Ayah Studio | `web/src/ui/desk.ts`, `account.ts`; on this computer only with `?cloud` in the address |
| Captions | `Tools/nano-helper/Start.bat` |
| Publishing | `node firebase/publish.mjs` = build + checks only; `--live` = publish (ask the user first) |

Try it without the internet: `npm run emulators` here, then the portal and http://localhost:8790/?cloud.

## Setting it up once
1. console.firebase.google.com: new project. Build > Authentication: Email/Password and Google on. Build > Firestore: create (production mode). Upgrade to Blaze, set a budget alert. Build > Storage: create in us-central1, us-east1 or us-west1 (the free allowance).
2. Project settings > Your apps > Web: the values go into `web/src/cloud/config.ts` (not secret). Hosting: add a second site `<project>-portal`.
3. Project settings > Service accounts > Generate new private key -> save as `%LOCALAPPDATA%\AyahStudio\nano-helper\key.json`. SECRET: never in this folder, never in a chat.
4. `node firebase/publish.mjs --live`, sign in to Ayah Studio once, then `Tools\nano-helper\Start.bat --setup <your email>` (admin + file access for the sites).
