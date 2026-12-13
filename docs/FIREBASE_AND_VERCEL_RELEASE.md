# Firebase Rules and Vercel Release

Use this checklist whenever the app's Firestore schema changes.

## Publish Firestore rules manually

1. Open Firebase Console and select project `gen-lang-client-0392641044`.
2. Open **Firestore Database** and select database `ai-studio-poskoangkutannat-8767d381-c76f-48a5-a410-9c0857f6e293` (verify the database ID shown in the database picker).
3. Open **Rules**.
4. In this repository, open the complete [`firestore.rules`](../firestore.rules) file. Copy the entire file from `rules_version = '2';` through the final closing brace. Do not paste only the new collection blocks.
5. Replace the entire Rules editor content in Firebase Console with that file.
6. Review the preview and click **Publish**. Wait for Firebase to confirm publication.
7. In **Firestore Database → Data**, check the signed-in operator's exact `users/{uid}` document. Its `role` must be the string `adm` for posko configuration and Renop writes.
8. Reload the app and save one test configuration. Confirm the success toast, then refresh and verify the same profile and every date row load again.

The active Firestore database must be the same database ID configured by `firebase-applet-config.json`. If the role and rules look correct but saving is still denied, check the browser console for the rejected path and compare the active rules with the complete local file.

## Deploy the frontend to Vercel

Vercel deploys the Vite web application only. It does **not** publish Firestore rules.

After the rules have been published and the test save/refresh succeeds:

1. Run `npm run lint` and `npm run build` locally.
2. Deploy the project root `/Volumes/DATA/lrtsumselop` to the intended Vercel project using its configured Git or Vercel workflow.
3. Verify the deployed app can sign in, list posko configs, and save/read one admin configuration.
4. If deployment rolls back, the Firestore rules remain at their separately published Firebase version; review both release states independently.

## New collections used by multi-posko configuration

- `posko_configs/{poskoId}` stores annual profile, dates, H1 anchor, and phases.
- `posko_plans/{poskoId}` stores the plan header.
- `posko_plans/{poskoId}/days/{YYYY-MM-DD}` stores one dated Renop and capacity row.

Existing `history`, `daily`, and legacy `plans` records are retained. Do not delete them as part of this release.
