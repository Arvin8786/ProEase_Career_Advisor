# ProEase application review

This review covers the checked-in code, local browser tests with synthetic
accounts, and production PWA builds. Live Firebase rules, production credentials,
payment operations, and live Gmail/AI access were not inspected or changed.
Findings below remain open unless explicitly described as fixed. Publishing
GitHub Pages does not deploy Firebase rules or the Express backend.

## Highest-priority issues

| Priority | Finding and evidence | Consequence | Recommended change |
| --- | --- | --- | --- |
| Critical | [`firestore.rules`](firestore.rules), `isValidUserProfile`, `/users/{userId}` create, and `isModerator`: profile creation checks UID/email/plan but does not constrain `role`, `isAdmin`, paid plan selection, or the email's equality to the authenticated email. Moderator privileges are then derived from that same user document. | A signed-in user without an existing profile can create privileged profile fields and gain moderator access if these rules are deployed. The UI whitelist is not a database authorization boundary. | Restrict self-creation to safe identity fields and server-approved trial defaults; validate authenticated email and access eligibility. Set privileges and subscription entitlements only through trusted administration. Test the rules in the Firestore emulator and deploy the corrected rules separately. |
| High | [`firestore.rules`](firestore.rules), `/admin_config/{configId}`, permits every signed-in account to read every field. [`AdminPanel.tsx`](src/components/admin/AdminPanel.tsx), `updateConfig`, stores `geminiApiKey` in `admin_config/global`. | A key stored there is readable beyond the Admin screen if the checked-in rules match production. Hiding a field in the UI does not protect it. | Separate public feature configuration from secrets. Move the key to a backend secret store or a properly restricted collection, remove the old field, and rotate a potentially exposed key. Fix the privilege escalation first. Do not include the key in a PWA, manifest, environment variable prefixed `VITE_`, or static asset. |
| High | [`server.ts`](server.ts), `verifyFirebaseToken`, calls `next()` as a guest when tokens are missing or invalid. `aiDeadmansSwitch` increments a counter without enforcing a threshold; the imported rate limiter is unused. | An externally hosted backend could serve paid AI requests to unauthenticated callers without effective request limits. Browser-only feature checks do not enforce quotas on the server. | Reject invalid/missing tokens with 401, check authorization and quotas server-side, and enforce per-user plus global limits before calling the provider. |
| High | [`documentRequests.ts`](src/lib/documentRequests.ts) sends complete `draftContent` to the browser. [`ProtectedDocumentViewer.tsx`](src/components/workspace/ProtectedDocumentViewer.tsx) applies UI restrictions. The `/document_requests` create rule checks only `userId`. | Screenshot/copy blocking cannot enforce payment for content already delivered. Client-selected price, payment status, and approval fields are not trustworthy payment evidence. | Create orders and enforce state transitions on the server; verify payments independently. Deliver only a reduced preview before approval and release the paid artifact after trusted authorization. |
| High | Approval in [`documentRequests.ts`](src/lib/documentRequests.ts), `approveAndGenerateOfficialDoc`, first writes a generated document, then updates the order. The generated-document create rule permits only the owning user, not an administrator approving another user's order, and excludes `tailored_resume` from valid types. | Admin approval for another user and tailored-resume persistence can fail under these rules. Separate writes can leave partial approval state or duplicate records on retry. | Perform approval, entitlement changes, and artifact creation atomically on a trusted backend, with idempotent order IDs and rules that match the supported document types. |

## Reliability and product behavior

| Priority | Finding and evidence | Consequence | Recommended change |
| --- | --- | --- | --- |
| High | [`uploadedDocsStorage.ts`](src/lib/uploadedDocsStorage.ts) deliberately persists an empty `fileData` to Firestore for files over 750,000 base64 characters and retains the bytes only in IndexedDB/local browser storage. | Larger documents are not backed up to the cloud, cannot be restored on a different device, and may be lost if browser data is removed. | Store binary files in authenticated object storage and keep metadata plus a storage reference in Firestore. Clearly distinguish local files from uploaded/cloud-backed files until migration is complete. |
| Medium | [`profileStorage.ts`](src/lib/profileStorage.ts), `updateLocalProfileField`, catches cloud sync errors and returns the local result without a retry queue. Initial merge favors nonempty cloud values. | A save confirmation may mean browser-only persistence; reopening on a stale cloud snapshot or using another device can lose or revert edits. | Track local-only/pending/failed sync states, retry queued updates, and reconcile using field versions or timestamps. The PWA caches the app shell, not a guaranteed offline database. |
| Medium | [`ScheduleMonitor.tsx`](src/components/workspace/ScheduleMonitor.tsx) checks reminders only while the app runs, opens a WhatsApp link, and immediately marks the message sent. | No reliable background delivery when the app is closed; pop-up blocking or the user not pressing Send can still leave a sent status. | Describe this as a reminder/open-in-WhatsApp workflow. For guaranteed delivery, use an authorized server scheduler and messaging provider with delivery receipts. |
| Medium | The frontend and backend are separate deployments. A key in Admin settings does not create a backend on GitHub Pages. [`server.ts`](server.ts), `getAiInstances`, already reads the Admin Gemini key and the `api_keys` collection; [`api.ts`](src/lib/api.ts) accepts `VITE_API_BASE_URL`. | AI cannot run on the Pages site until a reachable backend with appropriate Firebase service identity is deployed and connected. Provider/model availability remains unverified. | Secure the findings above first, host the Express service, configure the Pages repository variable `VITE_API_BASE_URL`, and rebuild. Use the existing key only on that service. No credential values were read or copied during this review. |

## Dependency review

The initial `npm audit` reported 50 affected dependency records: 2 critical,
22 high, 20 moderate and 6 low. These counts include build/development tools
and transitive packages; they do not prove every advisory is exploitable in the
published app. Compatible dependency updates reduced the audit to **26 remaining records:
0 critical, 6 high, 16 moderate and 4 low**. The remaining records require
explicit upgrades/replacements rather than a forced automatic change.

Notable direct dependencies needing explicit follow-up include PDF.js
(`pdfjs-dist`, malicious PDF handling advisory
[GHSA-hq66-cqwq-w95j](https://github.com/advisories/GHSA-hq66-cqwq-w95j)) and
SheetJS (`xlsx`, prototype pollution/ReDoS advisories
[GHSA-4r6h-8v6p-xvw6](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6),
[GHSA-5pgg-2g8v-p4x9](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9)).
A major upgrade or supported replacement needs document import/export tests;
blind force-upgrading dependencies is not a reliable fix.

## This update

- Installable PWA manifest, standard/maskable icons and Apple touch icon.
- Static app shell caching only; no API, authentication or user-document runtime cache.
- New deployments checked at launch, on return to the app, when coming online,
  and every minute while visible. Browser/OS scheduling and connectivity can delay checks.
- Clean sessions automatically activate and reload an update. Input, canvas, and
  editor interactions defer the reload until the user confirms; save work first.
- App updates preserve existing localStorage and IndexedDB. This is not a backup
  guarantee if the user clears browser data or the browser evicts storage.
- Modern sans-serif typography, indigo palette, simpler navigation, compact
  dashboard cards, and a responsive sign-in layout. Removed invented asset-count
  and outdated deployment-date labels from the dashboard.

## Release validation

The local PWA test used multiple production builds at the GitHub Pages subpath.
Chrome reported no installability errors. Tests verified offline shell startup,
automatic activation/reload, deferral for pending input, manual update confirmation,
localStorage/IndexedDB preservation, and the absence of cached API responses.
Live deployment and live account/provider behavior require separate verification.
