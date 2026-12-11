# Job Crawler & Application Tracker

**INST347 Final Project, Group 5:** Vivian Dang, Seun Adebanjo, Jeffrey Navarro, Steven Arentz, Charlie Ritz

A cloud web app that helps students and career changers find jobs and keep track of every application in one place. A scheduled crawler pulls real postings from approved company job boards, the user signs in, uploads a resume so AI can pull out their skills, saves jobs to a personal board and moves each one through **Saved → Applied → Interviewing → Offer / Rejected**. Every move is logged with a date.

**Live app:** https://project-job-listing-app-fad2ctbze9ekh0ga.centralus-01.azurewebsites.net
(sign in with GitHub)

## Architecture

```
Browser (laptop or phone)
   │  GitHub sign-in (App Service Authentication)
   ▼
Web App  (Azure App Service, Node.js)        frontend/
   │  /config -> API_BASE setting
   ▼
Function App  (Azure Functions, Flex Consumption, Node.js)   api/
   ├──► Azure Cosmos DB      jobs, board cards, documents, user skills
   ├──► Azure Blob Storage   uploaded resumes, raw crawled postings
   └──► Azure AI Language    key phrase extraction for resume skills (+1 service)

crawlTimer (every 6 hours) ──► Greenhouse public job board APIs ──► Blob (raw) + Cosmos (parsed)

GitHub Actions: every push to main deploys frontend/ to the Web App and api/ to the Function App
```

## Azure services

| Service | Resource | What it does |
| --- | --- | --- |
| App Service (Web App) | `project-job-listing-app` | Serves the website (`frontend/server.js`) and handles GitHub sign-in |
| Azure Functions | `project-func-app` | The API and the scheduled crawler |
| Azure Cosmos DB | `cosmos-db-347-project` | Stores job postings, board cards with their status history, uploaded-document records and user skills |
| Storage account | `defaultresourcegroua2a1` | Private blob containers `resumes` and `raw-postings`; also the Function App's own storage |
| Azure AI Language | `azure-language-347` | Finds key phrases in resumes to build the skills profile |
| Application Insights | `project-func-app` | Logs and monitoring for the Function App |

## API (Function App)

| Endpoint | What it does |
| --- | --- |
| `GET /api/jobs?q=&limit=` | Newest crawled jobs, with optional search on title, company and location |
| `GET /api/applications` | The signed-in user's board cards |
| `POST /api/applications` | Save a job to the board (`{ postingId }`) |
| `PATCH /api/applications/{id}` | Change a card's status or notes; each status change is added to its history |
| `DELETE /api/applications/{id}` | Remove a card |
| `POST /api/upload` | Upload a resume (form-data `file`) to the private `resumes` container |
| `POST /api/profile` | Read the user's newest resume, extract skills with Azure AI Language, save them |
| `POST /api/crawlNow` | Run the crawler by hand |
| `crawlTimer` (timer) | Runs the crawler every 6 hours |

Every request from the website sends the signed-in user's ID in an `x-user-id` header, and the board's data is partitioned by user, so each person only sees their own cards.

## Data

**Cosmos DB**
- `counterdb / jobpostings`: one document per job. The `id` is a SHA-256 hash of title + company + location, so the same job is only stored once (de-duplication).
- `counterdb / applications`: board cards, partition key `/userId`. Each card holds its `status`, `notes` and a `history` list of `{ from, to, at }` for every move.
- `jobtracker / documents`: one record per uploaded file (partition key `/userId`), pointing to the file in Blob Storage.
- `jobtracker / users`: each user's extracted skills.

**Blob Storage** (private containers)
- `resumes/{userId}/{file}`: uploaded resumes, opened through 1-hour read-only links
- `raw-postings/{source}/{company}/{time}.json`: the untouched feed response from every crawl

## Job sources

Only sources whose terms allow it are crawled; see `docs/source-reviews.md`. The crawler uses the public Greenhouse job board API for GitLab, Asana and Cloudflare.

## Configuration

Settings live in Azure, never in code. Names only, no values:

| Where | Setting | Purpose |
| --- | --- | --- |
| Web App | `API_BASE` | The Function App address ending in `/api` |
| Function App | `CosmosDBConnection` | Cosmos DB connection string |
| Function App | `AzureWebJobsStorage` | Storage account used for blobs (or `STORAGE_CONNECTION` if set) |
| Function App | `LANGUAGE_ENDPOINT`, `LANGUAGE_KEY` | Azure AI Language |
| Function App | CORS | Allows the Web App's address |
| Web App | Authentication | GitHub identity provider, sign-in required |

## Repository layout

```
frontend/         website: index, jobs, board, upload pages, api.js helper, server.js
api/src/functions Azure Functions (jobs, applications, upload, profile, crawlJobs, ...)
api/src/db.js     shared Cosmos DB helper
api/src/skills.js skill matching used by /api/profile
docs/             source review and project notes
.github/workflows GitHub Actions deploy pipelines for the Web App and Function App
```

## Run it locally (optional)

- **Website:** `cd frontend`, set `API_BASE`, then `npm start` (http://localhost:8080). Sign-in only works on Azure, so locally you are a test user.
- **API:** install Azure Functions Core Tools, copy `api/local.settings.example.json` to `api/local.settings.json` and fill in the settings above (never commit it), then `cd api`, `npm install`, `npm start`.

## Limitations

- The API trusts the `x-user-id` header from the website; a production version would verify the sign-in token on the server.
- Three job sources for now; more can be added once their terms are reviewed.
- Skill extraction reads PDF and TXT resumes.
- Email digests, resume tailoring and cover letters were planned but cut to finish the core tracker.

## Team

| Name | Role |
| --- | --- |
| Vivian Dang | Project manager, database |
| Seun Adebanjo | Backend, cloud infrastructure, cost tracking |
| Jeffrey Navarro | Backend: crawler, AI skills, data sources |
| Steven Arentz | Frontend (board, sign-in), cloud infrastructure, demo coordination |
| Charlie Ritz | Frontend pages and styling, documentation |
