// ============================================================
// /api/applications - the tracker board's cards
//
//   GET    /api/applications        -> the signed-in user's cards
//   POST   /api/applications        -> save a job to the board  { postingId } or { title, company, ... }
//   PATCH  /api/applications/{id}   -> change status and/or notes  { status, notes }
//   DELETE /api/applications/{id}   -> remove a card from the board
//
// Who the user is comes from the x-user-id header that the website's
// api.js sends (the GitHub user ID from the Web App's login).
//
// Storage: Cosmos DB, database "counterdb", container "applications",
// partition key /userId so each user's cards live together and one user
// can never read another user's cards. Every status change is kept in
// the card's "history" list with the old status, new status and time.
// ============================================================

const { app } = require("@azure/functions");
const { CosmosClient } = require("@azure/cosmos");
const { getPostingsContainer } = require("../db");

const DATABASE_NAME = "counterdb"; // same database as the rest of the API
const CONTAINER_NAME = "applications";
const STATUSES = ["Saved", "Applied", "Interviewing", "Offer", "Rejected"];

let applicationsPromise = null;
function getApplicationsContainer() {
  if (!applicationsPromise) {
    applicationsPromise = (async () => {
      const connectionString = process.env.CosmosDBConnection;
      if (!connectionString) {
        throw new Error("CosmosDBConnection app setting is not set.");
      }
      const client = new CosmosClient(connectionString);
      const { database } = await client.databases.createIfNotExists({ id: DATABASE_NAME });
      const { container } = await database.containers.createIfNotExists({
        id: CONTAINER_NAME,
        partitionKey: { paths: ["/userId"] },
      });
      return container;
    })().catch((e) => {
      applicationsPromise = null;
      throw e;
    });
  }
  return applicationsPromise;
}

// The shape the board (board.js) expects for each card.
function toCard(doc) {
  return {
    app_id: doc.id,
    posting_id: doc.postingId || null,
    title: doc.title,
    company: doc.company,
    location: doc.location || "",
    source_url: doc.sourceUrl || "",
    status: doc.status,
    notes: doc.notes || "",
    created_at: doc.createdAt,
    updated_at: doc.updatedAt,
    history: doc.history || [],
  };
}

function getUserId(request) {
  const id = (request.headers.get("x-user-id") || "").trim();
  return id || null;
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

async function readBody(request) {
  try {
    return (await request.json()) || {};
  } catch {
    return {};
  }
}

// ---------- GET and POST /api/applications ----------
app.http("applications", {
  methods: ["GET", "POST"],
  authLevel: "anonymous",
  route: "applications",
  handler: async (request, context) => {
    const userId = getUserId(request);
    if (!userId) {
      return { status: 401, jsonBody: { error: "Missing x-user-id header. Please sign in." } };
    }

    try {
      const container = await getApplicationsContainer();

      // List the user's cards, most recently changed first
      if (request.method === "GET") {
        const { resources } = await container.items
          .query(
            {
              query: "SELECT * FROM c WHERE c.userId = @userId ORDER BY c.updatedAt DESC",
              parameters: [{ name: "@userId", value: userId }],
            },
            { partitionKey: userId }
          )
          .fetchAll();
        return { status: 200, jsonBody: resources.map(toCard) };
      }

      // POST: save a job to the board
      const body = await readBody(request);
      const postingId = body.postingId || body.posting_id || null;
      let job = {
        title: body.title,
        company: body.company,
        location: body.location,
        sourceUrl: body.sourceUrl || body.source_url,
      };

      if (postingId) {
        // Don't save the same job twice: return the existing card instead
        const { resources: existing } = await container.items
          .query(
            {
              query: "SELECT * FROM c WHERE c.userId = @userId AND c.postingId = @postingId",
              parameters: [
                { name: "@userId", value: userId },
                { name: "@postingId", value: postingId },
              ],
            },
            { partitionKey: userId }
          )
          .fetchAll();
        if (existing.length > 0) {
          return { status: 200, jsonBody: toCard(existing[0]) };
        }

        // Copy the job's details from the postings the crawler saved
        try {
          const postings = await getPostingsContainer();
          const { resource } = await postings.item(postingId, postingId).read();
          if (resource) {
            job = {
              title: resource.title,
              company: resource.company,
              location: resource.location,
              sourceUrl: resource.sourceUrl,
            };
          }
        } catch (e) {
          context.warn("Could not read posting " + postingId + ": " + e.message);
        }
      }

      if (!job.title || !job.company) {
        return {
          status: 400,
          jsonBody: { error: "Send a postingId of a crawled job, or a title and company." },
        };
      }

      const now = new Date().toISOString();
      const doc = {
        id: newId(),
        userId,
        postingId,
        title: String(job.title),
        company: String(job.company),
        location: job.location ? String(job.location) : "",
        sourceUrl: job.sourceUrl ? String(job.sourceUrl) : "",
        status: "Saved",
        notes: body.notes ? String(body.notes) : "",
        createdAt: now,
        updatedAt: now,
        history: [{ from: null, to: "Saved", at: now }],
      };
      const { resource } = await container.items.create(doc);
      return { status: 201, jsonBody: toCard(resource) };
    } catch (e) {
      context.error("applications failed: " + e.message);
      return { status: 500, jsonBody: { error: e.message } };
    }
  },
});

// ---------- PATCH and DELETE /api/applications/{id} ----------
app.http("applicationById", {
  methods: ["PATCH", "DELETE"],
  authLevel: "anonymous",
  route: "applications/{id}",
  handler: async (request, context) => {
    const userId = getUserId(request);
    if (!userId) {
      return { status: 401, jsonBody: { error: "Missing x-user-id header. Please sign in." } };
    }
    const id = request.params.id;

    try {
      const container = await getApplicationsContainer();

      // Reading with the user's partition key means a user can only
      // ever find their own cards.
      let doc;
      try {
        ({ resource: doc } = await container.item(id, userId).read());
      } catch (e) {
        if (e.code !== 404) throw e;
      }
      if (!doc) {
        return { status: 404, jsonBody: { error: "Card not found." } };
      }

      if (request.method === "DELETE") {
        await container.item(id, userId).delete();
        return { status: 204 };
      }

      const body = await readBody(request);
      const now = new Date().toISOString();

      if (body.status !== undefined) {
        if (!STATUSES.includes(body.status)) {
          return {
            status: 400,
            jsonBody: { error: "status must be one of: " + STATUSES.join(", ") },
          };
        }
        if (body.status !== doc.status) {
          doc.history = doc.history || [];
          doc.history.push({ from: doc.status, to: body.status, at: now });
          doc.status = body.status;
        }
      }
      if (body.notes !== undefined) {
        doc.notes = String(body.notes);
      }
      doc.updatedAt = now;

      const { resource } = await container.item(id, userId).replace(doc);
      return { status: 200, jsonBody: toCard(resource) };
    } catch (e) {
      context.error("applicationById failed: " + e.message);
      return { status: 500, jsonBody: { error: e.message } };
    }
  },
});
