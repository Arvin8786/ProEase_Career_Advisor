# ProEase Career Advisor

## Development

Use Node.js 24 and install with `npm ci`. Run `npm run dev` to start the
Express backend and Vite frontend together on port 3000. `npm run lint`
checks TypeScript; `npm run build` builds the frontend and Node server.
`npm test` runs API routing and error-response regression checks.
Run `NODE_ENV=production npm start` to serve the full production application.

## GitHub Pages

The repository site is hosted at
`https://arvin8786.github.io/ProEase_Career_Advisor/`.
GitHub Pages must serve the compiled `dist` artifact, not the source
`index.html`, which references TypeScript that browsers cannot execute directly.

In the repository's **Settings → Pages → Build and deployment**, select
**GitHub Actions** as the source. The `Deploy GitHub Pages` workflow builds
and deploys on pushes to `main`, or can be run manually from the Actions tab.
`npm run build:pages` sets the asset base to `/ProEase_Career_Advisor/`.
To check that build locally:

```sh
npm run build:pages
npm run preview -- --base=/ProEase_Career_Advisor/
```

Open the repository subpath shown by Vite. Both scripts and fonts are bundled
in the generated site. Do not publish a full-stack build over a Pages build
without rebuilding for the intended target.

Pages hosts static files only: it does not run `server.ts` or its `/api`
routes. The welcome page can load there, but AI operations need the full-stack
deployment or a separately hosted backend. For a separate backend, set the
repository Actions variable `VITE_API_BASE_URL` to its public HTTPS origin
(for example `https://your-backend.example.com`) and rerun the Pages workflow.
The backend must support the `/api` routes in `server.ts` and permit the
frontend origin through CORS. With no backend configured, AI features display
an availability message; local document generation remains available. Never put
Gemini keys or Google service-account credentials in the Pages artifact or
in `VITE_` variables. Firebase Google sign-in additionally requires
`arvin8786.github.io` in Firebase Authentication's authorized domains; normal
user whitelist and Firestore permissions still apply.
