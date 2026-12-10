const { app } = require("@azure/functions");
const crypto = require("crypto");
const { BlobServiceClient } = require("@azure/storage-blob");
const { getPostingsContainer } = require("../db");

// Only sources approved in docs/source-review.md
const SOURCES = [
  { type: "greenhouse", company: "gitlab" },
  { type: "greenhouse", company: "asana" },
  { type: "greenhouse", company: "cloudflare" },
];

async function fetchGreenhouse(company) {
  const res = await fetch(
    `https://boards-api.greenhouse.io/v1/boards/${company}/jobs?content=true`,
    { headers: { "User-Agent": "INST347-student-project" } }
  );
  if (!res.ok) throw new Error(`Greenhouse ${company}: ${res.status}`);
  const data = await res.json();
  return {
    raw: data,
    jobs: data.jobs.map((j) => ({
      title: j.title,
      company,
      location: j.location?.name || "",
      sourceUrl: j.absolute_url,
      description: j.content || "",
      postedAt: j.updated_at || null,
      source: "greenhouse",
    })),
  };
}

async function fetchLever(company) {
  const res = await fetch(`https://api.lever.co/v0/postings/${company}?mode=json`, {
    headers: { "User-Agent": "INST347-student-project" },
  });
  if (!res.ok) throw new Error(`Lever ${company}: ${res.status}`);
  const data = await res.json();
  return {
    raw: data,
    jobs: data.map((j) => ({
      title: j.text,
      company,
      location: j.categories?.location || "",
      sourceUrl: j.hostedUrl,
      description: j.descriptionPlain || "",
      postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      source: "lever",
    })),
  };
}

// Same job -> same hash -> only saved once
function dedupeHash(p) {
  const norm = (s) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();
  return crypto
    .createHash("sha256")
    .update([norm(p.title), norm(p.company), norm(p.location)].join("|"))
    .digest("hex");
}

// Saves the untouched feed response as a backup file in Blob Storage
async function saveRaw(source, company, rawData) {
  const service = BlobServiceClient.fromConnectionString(process.env.AzureWebJobsStorage);
  const container = service.getContainerClient("raw-postings");
  await container.createIfNotExists();
  const name = `${source}/${company}/${new Date().toISOString()}.json`;
  const body = JSON.stringify(rawData);
  await container.getBlockBlobClient(name).upload(body, Buffer.byteLength(body), {
    blobHTTPHeaders: { blobContentType: "application/json" },
  });
  return name;
}

async function crawlAll(context) {
  const container = await getPostingsContainer();
  let added = 0, duplicates = 0, errors = 0;

  for (const src of SOURCES) {
    try {
      const { raw, jobs } = src.type === "greenhouse"
        ? await fetchGreenhouse(src.company)
        : await fetchLever(src.company);

      const rawBlob = await saveRaw(src.type, src.company, raw);

      for (const job of jobs) {
        const id = dedupeHash(job);
        try {
          await container.items.create({ id, ...job, rawBlob, crawledAt: new Date().toISOString() });
          added++;
        } catch (e) {
          if (e.code === 409) duplicates++;
          else throw e;
        }
      }
    } catch (e) {
      errors++;
      context.error(`Source ${src.type}/${src.company} failed: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { added, duplicates, errors };
}

// Runs automatically every 6 hours
app.timer("crawlTimer", {
  schedule: "0 0 */6 * * *",
  handler: async (timer, context) => {
    context.log("Crawl result:", JSON.stringify(await crawlAll(context)));
  },
});

// Run it by hand (great for testing and the demo)
app.http("crawlNow", {
  methods: ["POST"],
  authLevel: "anonymous",
  handler: async (request, context) => {
    try {
      return { status: 200, jsonBody: await crawlAll(context) };
    } catch (e) {
      return { status: 500, jsonBody: { error: e.message } };
    }
  },
});

// Lets the frontend list jobs
app.http("getJobs", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async () => {
    const container = await getPostingsContainer();
    const { resources } = await container.items
      .query("SELECT c.id, c.title, c.company, c.location, c.sourceUrl, c.postedAt FROM c")
      .fetchAll();
    return { status: 200, jsonBody: resources };
  },
});
