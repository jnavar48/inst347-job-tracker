// ============================================================
// GET /api/matches  -> jobs ranked by how well they fit YOUR resume
//
// 1. reads the signed-in user's skills (saved by /api/profile in the
//    Cosmos "users" container)
// 2. scans the newest crawled jobs' descriptions for those skills
// 3. returns the jobs that match, best first, with:
//      matched: your skills this job asks for
//      missing: skills this job asks for that your resume doesn't show
//
// Query: ?limit=30 (1-100). Header: x-user-id (same id the upload used).
// ============================================================

const { app } = require("@azure/functions");
const { CosmosClient } = require("@azure/cosmos");
const { getPostingsContainer } = require("../db");
const { findSkillsInText, containsSkill } = require("../skills");

// General skills that show up in almost every posting: never listed as "missing"
const GENERAL = new Set([
  "project management", "communication", "leadership", "teamwork", "problem solving",
  "public speaking", "technical writing", "customer service", "marketing", "seo",
  "social media", "content creation", "sales", "accounting", "budgeting", "research",
  "microsoft office", "word", "powerpoint", "google workspace", "agile", "scrum",
]);

// Same rule as upload.js and profile.js, so the user id matches theirs
function safeName(name) {
  const cleaned = String(name || "file").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.slice(-100) || "file";
}

// Job descriptions arrive as HTML (sometimes escaped twice): turn them into plain text
function toPlainText(html) {
  let text = String(html || "");
  for (let i = 0; i < 2; i++) {
    text = text
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  }
  return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

let usersPromise = null;
function getUsers() {
  if (!usersPromise) {
    usersPromise = (async () => {
      const client = new CosmosClient(process.env.CosmosDBConnection);
      const { database } = await client.databases.createIfNotExists({ id: "jobtracker" });
      const { container } = await database.containers.createIfNotExists({
        id: "users",
        partitionKey: { paths: ["/id"] },
      });
      return container;
    })().catch((e) => {
      usersPromise = null;
      throw e;
    });
  }
  return usersPromise;
}

// Score one job against the user's skills (exported for testing)
function scoreJob(job, userSkills) {
  const text = (job.title || "") + " " + toPlainText(job.description);
  const lower = text.toLowerCase();
  const matched = userSkills.filter((s) => containsSkill(lower, s));
  const have = new Set(userSkills);
  const missing = findSkillsInText(text)
    .filter((s) => !have.has(s) && !GENERAL.has(s))
    .slice(0, 5);
  return { matched, missing };
}

app.http("matches", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "matches",
  handler: async (request, context) => {
    try {
      const userId = safeName(request.headers.get("x-user-id") || "demo");
      const requested = parseInt(request.query.get("limit"), 10);
      const limit = Math.min(Math.max(requested || 30, 1), 100);

      // 1. The user's saved skills
      let skills = [];
      try {
        const users = await getUsers();
        const { resource } = await users.item(userId, userId).read();
        skills = (resource && Array.isArray(resource.skills) ? resource.skills : [])
          .map((s) => String(s).trim().toLowerCase())
          .filter(Boolean);
      } catch (e) {
        if (e.code !== 404) throw e;
      }
      if (skills.length === 0) {
        return { status: 200, jsonBody: { hasProfile: false, skills: [], count: 0, jobs: [] } };
      }

      // 2. The newest crawled jobs, with their descriptions
      const postings = await getPostingsContainer();
      const { resources } = await postings.items
        .query({
          query:
            "SELECT c.id, c.title, c.company, c.location, c.sourceUrl, c.postedAt, c.description " +
            "FROM c ORDER BY c.postedAt DESC OFFSET 0 LIMIT 200",
        })
        .fetchAll();

      // 3. Score and rank: most matched skills first, then newest
      const ranked = resources
        .map((job) => {
          const { matched, missing } = scoreJob(job, skills);
          return {
            id: job.id,
            title: job.title,
            company: job.company,
            location: job.location,
            sourceUrl: job.sourceUrl,
            postedAt: job.postedAt,
            score: matched.length,
            matched,
            missing,
          };
        })
        .filter((j) => j.score > 0)
        .sort((a, b) => b.score - a.score || String(b.postedAt).localeCompare(String(a.postedAt)))
        .slice(0, limit);

      return { status: 200, jsonBody: { hasProfile: true, skills, count: ranked.length, jobs: ranked } };
    } catch (e) {
      context.error("matches failed: " + e.message);
      return { status: 500, jsonBody: { error: e.message } };
    }
  },
});

module.exports = { scoreJob, toPlainText };
