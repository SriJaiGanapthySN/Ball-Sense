# Deploying Ballsense to Firebase (Hosting + Cloud Run)

Everything runs in one Firebase project:

| Part | Where | Why |
| --- | --- | --- |
| Website (React build) | **Firebase Hosting** | Global CDN, free tier, `https://<project>.web.app` |
| API (FastAPI) | **Cloud Run** in the same project | Runs the Docker container, supports Hand Cricket and IPL Auction WebSockets |

After the one-time setup below, **every `git push` to `main`** runs `.github/workflows/deploy.yml`:

1. **Test**: Python tests, frontend tests and a production build. Pull requests stop here.
2. **Deploy API**: builds the `Dockerfile` with Cloud Build and deploys it to Cloud Run, then checks `/api/status`, both daily puzzles and the Guess the Player search list.
3. **Deploy site**: builds the frontend pointed at the new API URL, publishes it to Firebase Hosting and checks that the site's `/api/games/` routes return puzzle data, not the app HTML.

A failing test stops the deploy, so a broken commit never reaches the live site.

---

## One-time setup (about 15 minutes)

You need a Google account, the [Google Cloud CLI](https://cloud.google.com/sdk/docs/install) (`gcloud`) and access to the
GitHub repository's settings.

### 1. Create the Firebase project and enable billing

1. Go to <https://console.firebase.google.com>, **Add project**, and note the **project ID** (for example `ballsense-123`).
2. In the project, **Upgrade** to the **Blaze (pay as you go)** plan. Cloud Run and Cloud Build require it; a small app like
   this normally stays inside the free tier. Set a budget alert (Google Cloud console, **Billing > Budgets & alerts**),
   for example at $5.
3. In the Firebase console, open **Hosting** and click **Get started** once (you can skip the CLI steps it shows).

### 2. Turn on the APIs and create the deploy account

Run these in PowerShell, replacing `ballsense-123` with your project ID:

```powershell
$PROJECT = "ballsense-123"
gcloud auth login
gcloud config set project $PROJECT

gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com `
  firebasehosting.googleapis.com iam.googleapis.com cloudresourcemanager.googleapis.com

gcloud iam service-accounts create github-deployer --display-name "GitHub Actions deployer"
$SA = "github-deployer@$PROJECT.iam.gserviceaccount.com"

foreach ($role in "roles/run.admin", "roles/iam.serviceAccountUser", "roles/cloudbuild.builds.editor",
                  "roles/artifactregistry.admin", "roles/storage.admin", "roles/serviceusage.serviceUsageConsumer",
                  "roles/firebasehosting.admin") {
  gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$SA" --role $role --condition=None
}

# Cloud Build builds the container as the project's default compute account; it needs the Cloud Run builder role.
$NUMBER = gcloud projects describe $PROJECT --format "value(projectNumber)"
gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$NUMBER-compute@developer.gserviceaccount.com" `
  --role roles/run.builder --condition=None

gcloud iam service-accounts keys create github-deployer-key.json --iam-account $SA
```

### 3. Add the key and settings to GitHub

In the repository: **Settings > Secrets and variables > Actions**.

| Type | Name | Value |
| --- | --- | --- |
| Secret | `GCP_SA_KEY` | The full contents of `github-deployer-key.json` |
| Variable | `FIREBASE_PROJECT_ID` | Your project ID, e.g. `ballsense-123` |
| Variable (optional) | `GCP_REGION` | Cloud Run region. Default `asia-south1` (Mumbai) |
| Variable (optional) | `CLOUD_RUN_SERVICE` | Service name. Default `ballsense-api` |
| Variable (optional) | `EXTRA_CORS_ORIGINS` | Extra site URLs allowed to call the API, comma-separated (e.g. a custom domain) |

Then **delete `github-deployer-key.json` from your computer**. It is a password for your project; never commit it.

### 4. Deploy

Push to `main` (or open the **Actions** tab and use **Run workflow**). The first run takes about 6-8 minutes because Cloud
Build builds the container from scratch. When it finishes:

- Site: `https://<project-id>.web.app`
- API: printed in the **Deploy API** job (`https://ballsense-api-....run.app`)

The API automatically allows requests from `https://<project-id>.web.app` and `https://<project-id>.firebaseapp.com`.

### Daily game routing

Cricket Fours and Guess the Player normally call the configured API directly. If that request cannot reach the API, returns 404, or returns a web page instead of JSON, the client tries the site's `/api/games/` route once. Firebase forwards this path to the Cloud Run revision pinned at site deployment. Keep this rewrite before the `**` app-shell rule. The site root and `index.html` revalidate on navigation; hashed assets remain cacheable. Puzzle dates and guesses are still checked by the server.

The workflow sets the rewrite's `serviceId` and `region` from the same variables as the API deployment. For a manual deployment with non-default settings, update those fields in `firebase.json` first. Deploy the API before Hosting, and publish the Hosting configuration as well as the frontend build.

### Game link previews

The site build generates static pages and 1200 x 630 PNGs for all Pavilion games, including scores, match outcomes and private invitations. Hosting must serve these files before the app rewrite. A link like `/guess/3/` has its own artwork and title before JavaScript runs. Challenge settings and room codes stay in the query string, not the artwork. The workflow sets `VITE_SITE_URL` to the public Firebase site so chat apps can fetch the preview images. For manual builds, set it to the public HTTPS origin before building. Local preview images use the default Vite preview address when unset.

---

## How the API is configured on Cloud Run

| Setting | Value | Reason |
| --- | --- | --- |
| Max instances | 1 | Multiplayer rooms and the live-score cache live in one process's memory |
| Min instances | 0 | Scales to zero when idle, so it costs nothing when unused |
| Memory / CPU | 1 GiB / 1 | The player and analytics data are loaded with pandas |
| Timeout | 3600 s | Lets multiplayer WebSockets stay connected for up to an hour |
| Session affinity | On | Keeps a player's reconnects on the same instance |

With min instances at 0, the first request after a quiet spell waits a few seconds while the container starts (far
quicker than Render's free tier waking up). To remove that wait, change `--min-instances 0` to `1` in the workflow; one
instance then runs all the time and is billed continuously.

Each deploy stores a new container image in Artifact Registry. To stay within the free storage, add a cleanup policy in
the Google Cloud console (**Artifact Registry > cloud-run-source-deploy > Cleanup policies**), for example "keep the 5
most recent versions".

## Deploying by hand (optional)

```powershell
gcloud run deploy ballsense-api --source . --region asia-south1 --allow-unauthenticated --max-instances 1 `
  --memory 1Gi --timeout 3600 --session-affinity --set-env-vars "^@^CORS_ORIGINS=https://$PROJECT.web.app,https://$PROJECT.firebaseapp.com"
$env:VITE_API_BASE = "$(gcloud run services describe ballsense-api --region asia-south1 --format 'value(status.url)')/api"
$env:VITE_SITE_URL = "https://$PROJECT.web.app"
npm --prefix frontend run build
npx firebase-tools deploy --only hosting --project $PROJECT
```

## Moving off Render

Once the Firebase site works, delete both Render services. Nothing in the code depends on Render any more.
