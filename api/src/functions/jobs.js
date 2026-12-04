const { app } = require("@azure/functions");
const { getPostingsContainer } = require("../db");

// GET /api/jobs                      -> newest 50 jobs
// GET /api/jobs?q=engineer           -> newest jobs matching "engineer"
// GET /api/jobs?q=intern&limit=20    -> same, but only 20
app.http("jobs", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "jobs",
  handler: async (request, context) => {
    try {
      const q = (request.query.get("q") || "").trim();
      const requested = parseInt(request.query.get("limit"), 10);
      const limit = Math.min(Math.max(requested || 50, 1), 200);  // between 1 and 200

      const fields = "c.id, c.title, c.company, c.location, c.sourceUrl, c.postedAt, c.source";
      let query;

      if (q) {
        // Search word: look in title, company and location (ignores upper/lower case)
        query = {
          query:
            `SELECT ${fields} FROM c ` +
            `WHERE CONTAINS(c.title, @q, true) ` +
            `OR CONTAINS(c.company, @q, true) ` +
            `OR CONTAINS(c.location, @q, true) ` +
            `ORDER BY c.postedAt DESC OFFSET 0 LIMIT @limit`,
          parameters: [
            { name: "@q", value: q },
            { name: "@limit", value: limit },
          ],
        };
      } else {
        query = {
          query: `SELECT ${fields} FROM c ORDER BY c.postedAt DESC OFFSET 0 LIMIT @limit`,
          parameters: [{ name: "@limit", value: limit }],
        };
      }

      const container = await getPostingsContainer();
      const { resources } = await container.items.query(query).fetchAll();

      return { status: 200, jsonBody: { count: resources.length, jobs: resources } };
    } catch (e) {
      context.error("jobs failed: " + e.message);
      return { status: 500, jsonBody: { error: e.message } };
    }
  },
});