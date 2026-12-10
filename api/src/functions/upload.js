// ============================================================
// Job Tracker - Upload a resume or cover letter
// POST /api/upload  (form-data: file=<the file>, userId=<optional, defaults to "demo">)
//   -> saves it to the private "resumes" blob container as {userId}/{filename}
//   -> adds a row to the Cosmos "documents" container
//   -> returns { id, fileName, blobPath, link } where link works for 1 hour
//
// App settings used: STORAGE_CONNECTION if set, otherwise AzureWebJobsStorage (already on every Function App)
//                    CosmosDBConnection (already set for the counter starter)
// ============================================================

const { app } = require("@azure/functions");
const { BlobServiceClient, BlobSASPermissions } = require("@azure/storage-blob");
const { CosmosClient } = require("@azure/cosmos");
const crypto = require("crypto");

const CONTAINER = "resumes";
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED = [".pdf", ".doc", ".docx", ".txt"];

let documentsPromise = null;
function getDocuments() {
  if (!documentsPromise) {
    documentsPromise = (async () => {
      const client = new CosmosClient(process.env.CosmosDBConnection);
      const { database } = await client.databases.createIfNotExists({ id: "jobtracker" });
      const { container } = await database.containers.createIfNotExists({ id: "documents", partitionKey: { paths: ["/userId"] } });
      return container;
    })().catch((error) => {
      documentsPromise = null;
      throw error;
    });
  }
  return documentsPromise;
}

// Keep file names safe for blob paths: letters, numbers, dots, dashes, underscores only.
function safeName(name) {
  const cleaned = String(name || "file").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.slice(-100) || "file";
}

app.http("upload", {
  methods: ["POST"],
  authLevel: "anonymous",
  handler: async (request, context) => {
    try {
      const storageConnection = process.env.STORAGE_CONNECTION || process.env.AzureWebJobsStorage;
      if (!storageConnection) {
        return { status: 500, jsonBody: { error: "no storage connection setting found" } };
      }

      let form;
      try {
        form = await request.formData();
      } catch {
        return { status: 400, jsonBody: { error: "send the file as form-data with the field name 'file'" } };
      }
      const file = form.get("file");
      if (!file || typeof file === "string") {
        return { status: 400, jsonBody: { error: "no file found. use the field name 'file'" } };
      }

      const userId = safeName(form.get("userId") || request.headers.get("x-user-id") || "demo");
      const fileName = safeName(file.name);
      const ext = fileName.includes(".") ? fileName.slice(fileName.lastIndexOf(".")).toLowerCase() : "";
      if (!ALLOWED.includes(ext)) {
        return { status: 400, jsonBody: { error: `only ${ALLOWED.join(", ")} files are allowed` } };
      }

      const bytes = Buffer.from(await file.arrayBuffer());
      if (bytes.length === 0) return { status: 400, jsonBody: { error: "file is empty" } };
      if (bytes.length > MAX_BYTES) return { status: 413, jsonBody: { error: "file is over 5 MB" } };

      // 1. Save to Blob Storage (container stays private)
      const blobService = BlobServiceClient.fromConnectionString(storageConnection);
      const container = blobService.getContainerClient(CONTAINER);
      await container.createIfNotExists(); // private by default
      const blobPath = `${userId}/${fileName}`;
      const blob = container.getBlockBlobClient(blobPath);
      await blob.uploadData(bytes, { blobHTTPHeaders: { blobContentType: file.type || "application/octet-stream" } });

      // 2. Short-lived read-only link, since the container is private
      const link = await blob.generateSasUrl({
        permissions: BlobSASPermissions.parse("r"),
        expiresOn: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
      });

      // 3. Record it in the documents container
      const documents = await getDocuments();
      const doc = {
        id: crypto.randomUUID(),
        userId,
        fileName,
        blobPath,
        contentType: file.type || null,
        sizeBytes: bytes.length,
        uploadedAt: new Date().toISOString(),
      };
      await documents.items.create(doc);

      return { status: 201, jsonBody: { id: doc.id, fileName, blobPath, link } };
    } catch (error) {
      context.error("upload failed: " + error.message);
      return { status: 500, jsonBody: { error: error.message } };
    }
  },
});
