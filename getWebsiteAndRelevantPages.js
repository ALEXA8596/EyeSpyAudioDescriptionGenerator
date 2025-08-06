const fs = require("fs");
const path = require("path");
const { getBodyText, getAnchorHrefs, getPriorityLinks, makePodcastScript } = require("./index.js");

const DATA_PATH = path.join(__dirname, "EyeSpyData.json");
const OUTPUT_DIR = path.join(__dirname, "data");

async function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function saveText(filePath, content) {
  await fs.promises.writeFile(filePath, content, "utf8");
}

async function saveHtml(filePath, content) {
  await fs.promises.writeFile(filePath, content, "utf8");
}

async function fetchAndSaveHtml(url, folder, name) {
  try {
    const response = await fetch(url);
    const html = await response.text();
    const filePath = path.join(folder, `${name}.html`);
    await saveHtml(filePath, html);
    return html;
  } catch (e) {
    console.error(`Failed to fetch HTML for ${url}:`, e);
    return "";
  }
}

async function processOrganization(org) {
  if (!org.url || !org.name) return;

  const orgFolder = path.join(OUTPUT_DIR, org.name.replace(/[\\/:*?"<>|]/g, "_"));
  await ensureDir(orgFolder);

  // Save main page HTML
  const mainHtml = await fetchAndSaveHtml(org.url, orgFolder, "main");

  // Get anchor hrefs
  const hrefs = await getAnchorHrefs(org.url);

  // Save anchor hrefs
  await saveText(path.join(orgFolder, "anchor_hrefs.txt"), hrefs.join("\n"));

  // Get priority links
  let priorityLinks = [];
  try {
    priorityLinks = await getPriorityLinks(org.url, hrefs);
    await saveText(path.join(orgFolder, "priority_links.txt"), priorityLinks.join("\n"));
  } catch (e) {
    console.error(`Failed to get priority links for ${org.url}:`, e);
  }

  // Save HTML for each priority link
  for (let i = 0; i < priorityLinks.length; i++) {
    const link = priorityLinks[i];
    await fetchAndSaveHtml(link, orgFolder, `priority_${i + 1}`);
  }

  // Prepare podcast script
  const tags = org.tags
    ? org.tags.split(",").map((t) => t.trim())
    : [];
  const script = await makePodcastScript({
    name: org.name,
    location: org.location || "",
    description: org.description || "",
    url: org.url,
    email: org.email || "",
    phone: org.phone || "",
    tags,
  });

  await saveText(path.join(orgFolder, "podcast_script.txt"), script);
}

async function main() {
  await ensureDir(OUTPUT_DIR);
  const db = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));

  // Filter out entries without a website or name
  const orgs = db.filter(
    (org) => org.url && org.name && org.url.startsWith("http")
  );

  // Process each organization sequentially (can be parallelized if needed)
  for (const org of orgs) {
    console.log(`Processing: ${org.name}`);
    try {
      await processOrganization(org);
      await new Promise((resolve) => setTimeout(resolve, 1000)); // Throttle requests
    } catch (e) {
      console.error(`Error processing ${org.name}:`, e);
    }
  }
}

if (require.main === module) {
  main();
}