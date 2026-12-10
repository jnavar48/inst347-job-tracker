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

// Roughly the part of the resume under a "Skills" heading (empty string if none)
function getSkillsSection(text) {
  const m = /(^|\n)[ \t]*(technical |core |key )?skills[^\n]*\n/i.exec(text || "");
  if (!m) return "";
  return text.slice(m.index + m[0].length).slice(0, 800);
}

// Split long text into pieces under the Language service's per-document limit
function chunkText(text, size = 4500) {
  const chunks = [];
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
  return chunks;
}

module.exports = { SKILLS, findSkillsInText, getSkillsSection, chunkText, containsSkill };
