// ============================================================
// POST /api/profile
//   header x-user-id  -> whose resume to read (same id the upload used)
//   1. finds the user's newest file in the private "resumes" blob container
//   2. pulls out the text (PDF via pdf-parse, or .txt)
//   3. sends the text to Azure AI Language for key phrases
//   4. keeps only real skills (our skills list + key phrases from the Skills section)
//   5. saves them in the Cosmos "users" container (skipped if Cosmos isn't set up)
//   -> returns { userId, skills: [...], saved: true/false }
//
// App settings: LANGUAGE_ENDPOINT, LANGUAGE_KEY,
//               STORAGE_CONNECTION (or AzureWebJobsStorage), CosmosDBConnection (for saving)
// ============================================================

const { app } = require("@azure/functions");
const { BlobServiceClient } = require("@azure/storage-blob");
const { CosmosClient } = require("@azure/cosmos");
const pdfParse = require("pdf-parse/lib/pdf-parse.js"); // direct path avoids pdf-parse's debug-mode bug
const {
  findSkillsInText,
  getSkillItems,
  NOT_SKILLS,
  chunkText,
} = require("../skills");

function safeName(name) {
  const cleaned = String(name || "file")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.slice(-100) || "file";
}

// Newest uploaded file for this user
async function getLatestResume(userId) {
  const conn =
    process.env.STORAGE_CONNECTION || process.env.AzureWebJobsStorage;
  const container =
    BlobServiceClient.fromConnectionString(conn).getContainerClient("resumes");
  let newest = null;
  for await (const blob of container.listBlobsFlat({ prefix: `${userId}/` })) {
    if (
      !newest ||
      blob.properties.lastModified > newest.properties.lastModified
    )
      newest = blob;
  }
  if (!newest) return null;
  const buffer = await container.getBlobClient(newest.name).downloadToBuffer();
  return { name: newest.name, buffer };
}

async function extractText({ name, buffer }) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return (await pdfParse(buffer)).text;
  if (lower.endsWith(".txt")) return buffer.toString("utf8");
  throw new Error(
    "Only PDF and TXT resumes are supported for skill extraction right now.",
  );
}

// Azure AI Language: key phrase extraction (plain REST call, no extra package)
async function getKeyPhrases(text) {
  const endpoint = (process.env.LANGUAGE_ENDPOINT || "").replace(/\/+$/, "");
  const key = process.env.LANGUAGE_KEY;
  if (!endpoint || !key)
    throw new Error(
      "LANGUAGE_ENDPOINT or LANGUAGE_KEY app setting is missing.",
    );

  const documents = chunkText(text)
    .slice(0, 10)
    .map((t, i) => ({ id: String(i + 1), language: "en", text: t }));
  const res = await fetch(
    `${endpoint}/language/:analyze-text?api-version=2023-04-01`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Ocp-Apim-Subscription-Key": key,
      },
      body: JSON.stringify({
        kind: "KeyPhraseExtraction",
        analysisInput: { documents },
      }),
    },
  );
  if (!res.ok)
    throw new Error(`Language service ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.results.documents.flatMap((d) => d.keyPhrases);
}

let usersPromise = null;
function getUsers() {
  if (!usersPromise) {
    usersPromise = (async () => {
      const client = new CosmosClient(process.env.CosmosDBConnection);
      const { database } = await client.databases.createIfNotExists({
        id: "jobtracker",
      });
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

app.http("profile", {
  methods: ["GET", "POST"],
  authLevel: "anonymous",
  handler: async (request, context) => {
    try {
      const userId = safeName(request.headers.get("x-user-id") || "demo");
      // Retrieve the user's previously saved profile
      if (request.method === "GET") {
        const users = await getUsers();

        const { resource: profile } = await users.item(userId, userId).read();

        return {
          status: 200,
          jsonBody: {
            skills: profile?.skills || [],
            resumeBlob: profile?.resumeBlob || null,
            updatedAt: profile?.updatedAt || null,
          },
        };
      }
      const resume = await getLatestResume(userId);
      if (!resume)
        return {
          status: 404,
          jsonBody: { error: "No resume found. Upload one first." },
        };

      const text = await extractText(resume);
      if (!text || text.trim().length < 20) {
        return {
          status: 422,
          jsonBody: {
            error:
              "Couldn't read any text from the resume (is it a scanned image?).",
          },
        };
      }

      // 1) skills from our list found directly in the text
      const found = new Set(findSkillsInText(text));

      // 2) AI key phrases: keep ones that match our list, or sit in the resume's Skills section
      try {
        const phrases = await getKeyPhrases(text);
        const listed = new Set(getSkillItems(text)); // items the person actually wrote under "Skills"
        for (const p of phrases) {
          const phrase = p.trim().toLowerCase();
          findSkillsInText(phrase).forEach((s) => found.add(s)); // phrase contains a known skill
          if (listed.has(phrase) && !NOT_SKILLS.has(phrase)) found.add(phrase); // AI agrees with their skills list
        }
      } catch (e) {
        context.warn(
          "Language service failed, using skills list only: " + e.message,
        );
      }

      const skills = [...found].sort();

      // 3) save to the user's row (only if Cosmos is configured)
      let saved = false;
      if (process.env.CosmosDBConnection) {
        try {
          const users = await getUsers();
          await users.items.upsert({
            id: userId,
            skills,
            resumeBlob: resume.name,
            updatedAt: new Date().toISOString(),
          });
          saved = true;
        } catch (e) {
          context.error("Saving skills failed: " + e.message);
        }
      }

      return { status: 200, jsonBody: { userId, skills, saved } };
    } catch (e) {
      context.error("profile failed: " + e.message);
      return { status: 500, jsonBody: { error: e.message } };
    }
  },
});
