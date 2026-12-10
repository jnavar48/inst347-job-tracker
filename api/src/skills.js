// ============================================================
// Skills list + matching helpers (no Azure needed, easy to test)
// Add or remove skills here any time. Use lowercase.
// ============================================================

const SKILLS = [
  // languages
  "python", "java", "javascript", "typescript", "c++", "c#", "sql", "html", "css", "php",
  "ruby", "swift", "kotlin", "rust", "golang", "matlab", "bash", "powershell", "scala",
  // frontend / backend
  "react", "angular", "vue", "node.js", "express", "django", "flask", "spring", ".net",
  "next.js", "tailwind", "bootstrap", "jquery", "rest api", "graphql", "json", "ajax",
  // data / ai
  "pandas", "numpy", "scikit-learn", "tensorflow", "pytorch", "machine learning",
  "deep learning", "data analysis", "data visualization", "data science", "statistics",
  "tableau", "power bi", "excel", "looker", "nlp", "etl", "data modeling", "a/b testing",
  // cloud / devops
  "azure", "aws", "google cloud", "docker", "kubernetes", "terraform", "ci/cd",
  "github actions", "jenkins", "linux", "git", "github", "devops", "serverless",
  // databases
  "mysql", "postgresql", "mongodb", "cosmos db", "sql server", "sqlite", "redis", "firebase",
  // design / product
  "figma", "adobe xd", "photoshop", "illustrator", "ux design", "ui design", "user research",
  "wireframing", "prototyping", "usability testing", "product management", "agile", "scrum",
  "jira", "kanban",
  // business / general
  "project management", "communication", "leadership", "teamwork", "problem solving",
  "public speaking", "technical writing", "customer service", "marketing", "seo",
  "social media", "content creation", "sales", "accounting", "budgeting", "research",
  "microsoft office", "word", "powerpoint", "google workspace", "salesforce",
  // security / testing
  "cybersecurity", "penetration testing", "unit testing", "jest", "selenium", "qa testing",
];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Whole-term match so "java" does not match inside "javascript",
// and terms like c++, c#, node.js work.
function containsSkill(textLower, skill) {
  const re = new RegExp("(^|[^a-z0-9+#])" + escapeRegex(skill) + "($|[^a-z0-9+#])");
  return re.test(textLower);
}

// Which skills from the list appear in this text?
function findSkillsInText(text) {
  const lower = (text || "").toLowerCase();
  return SKILLS.filter((s) => containsSkill(lower, s));
}

// Words that show up as "key phrases" but are never skills
const NOT_SKILLS = new Set([
  "name", "email", "phone", "address", "summary", "objective", "experience", "education",
  "projects", "skills", "work", "team", "accuracy", "business flow", "coding", "responsibilities",
  "intern", "internship", "student", "university", "college", "gpa", "present", "current",
  "years", "year", "month", "months", "company", "role", "position", "details", "references",
  "linkedin", "portfolio", "resume", "city", "state", "country", "date", "title",
]);

const SECTION_HEADINGS = /^(work |professional |relevant )?(experience|education|projects?|certifications?|certificates|awards|honors|activities|leadership|interests|volunteer(ing)?( experience)?|summary|objective|profile|publications|references|employment)\b/i;

// The text under a "Skills" heading, stopping at the next section heading.
function getSkillsSection(text) {
  const lines = (text || "").split(/\r?\n/);
  const out = [];
  let inside = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!inside) {
      // heading line like "Skills", "Technical Skills", "Skills & Tools", "SKILLS:"
      if (/^(technical |core |key |relevant )?skills\b.{0,25}:?$/i.test(line)) inside = true;
      continue;
    }
    if (line.length < 40 && SECTION_HEADINGS.test(line)) break; // next section started
    out.push(line);
    if (out.length > 15) break;
  }
  return out.join("\n");
}

// Break the skills section into its individual items (split on commas, bullets, pipes, line breaks)
function getSkillItems(text) {
  return getSkillsSection(text)
    .split(/[,;|\n\u2022\u00b7\u25aa\u25cf]+|\s-\s/)
    .map((x) => x.replace(/^[\s\-*:]+|[\s:.]+$/g, "").toLowerCase())
    .filter((x) => x && x.length <= 30 && x.split(/\s+/).length <= 3 && !NOT_SKILLS.has(x));
}

// Split long text into pieces under the Language service's per-document limit
function chunkText(text, size = 4500) {
  const chunks = [];
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
  return chunks;
}

module.exports = { SKILLS, NOT_SKILLS, findSkillsInText, getSkillsSection, getSkillItems, chunkText, containsSkill };
