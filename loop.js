const fs = require("fs");
const path = require("path");
const {
  getAnchorHrefs,
  getPriorityLinks,
  makeTwoPersonPodcastScript,
  createTwoPersonPodcastAudio,
} = require("./index.js");

const DATA_PATH = path.join(__dirname, "AZNew.json");
const OUTPUT_DIR = path.join(__dirname, "audioData");

// Rate limiting configuration
const BATCH_SIZE = 5;
const DELAY_BETWEEN_BATCHES = 1000; // 1 second delay between batches

function sanitizeFileName(name) {
  // if the name ends with a trailing space or period, remove it
  if (name.endsWith(" ") || name.endsWith(".")) {
    name = name.slice(0, -1);
  }
  return name.replace(/[\\/:*?"<>|]/g, "_");
}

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
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    const html = await response.text();
    const filePath = path.join(folder, `${name}.html`);
    await saveHtml(filePath, html);
    return html;
  } catch (e) {
    console.error(`Failed to fetch HTML for ${url}:`, e.message);
    return "";
  }
}

async function processOrganization(org, index) {
  if (!org.url || !org.name) {
    console.log(`Skipping organization ${index}: Missing name or URL`);
    return;
  }

  console.log(`Processing ${index}: ${org.name}`);

  const orgFolder = path.join(
    OUTPUT_DIR,
    sanitizeFileName(org.name)
  );
  await ensureDir(orgFolder);

  try {
    // Save main page HTML
    console.log(`  Fetching main page: ${org.url}`);
    const mainHtml = await fetchAndSaveHtml(org.url, orgFolder, "main");

    // Get anchor hrefs
    console.log(`  Getting anchor hrefs...`);
    const hrefs = await getAnchorHrefs(org.url);
    await saveText(path.join(orgFolder, "anchor_hrefs.txt"), hrefs.join("\n"));

    // Get priority links
    console.log(`  Getting priority links...`);
    let priorityLinks = [];
    try {
      priorityLinks = await getPriorityLinks(org.url, hrefs);
      await saveText(
        path.join(orgFolder, "priority_links.txt"),
        priorityLinks.join("\n")
      );
    } catch (e) {
      console.error(
        `  Failed to get priority links for ${org.url}:`,
        e.message
      );
    }

    // Save HTML for each priority link
    for (let i = 0; i < priorityLinks.length && i < 5; i++) {
      const link = priorityLinks[i];
      console.log(`  Fetching priority link ${i + 1}: ${link}`);
      await fetchAndSaveHtml(link, orgFolder, `priority_${i + 1}`);
    }

    // Generate podcast script
    console.log(`  Generating podcast script...`);
    const tags = org.tags ? org.tags.split(",").map((t) => t.trim()) : [];

    const script = await makeTwoPersonPodcastScript({
      name: org.name,
      location: org.location || "",
      description: org.description || "",
      url: org.url,
      email: org.email || "",
      phone: org.phone || "",
      tags,
    });

    await saveText(path.join(orgFolder, "podcast_script.txt"), script);

    // Generate audio (optional - commented out to avoid long processing times)
    console.log(`  Generating podcast audio...`);
    const audioPath = path.join(orgFolder, "podcast.mp3"); // Ensure .mp3 extension
    await createTwoPersonPodcastAudio(org.name, script, audioPath);

    console.log(`  ✓ Completed processing: ${org.name}`);
  } catch (e) {
    console.error(`  ✗ Error processing ${org.name}:`, e.message);
  }
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processBatch(organizations, startIndex) {
  const batch = organizations.slice(startIndex, startIndex + BATCH_SIZE);
  console.log(
    `\n--- Processing batch ${
      Math.floor(startIndex / BATCH_SIZE) + 1
    } (organizations ${startIndex + 1}-${startIndex + batch.length}) ---`
  );

  // Process organizations in parallel within the batch
  const promises = batch.map((org, batchIndex) =>
    processOrganization(org, startIndex + batchIndex + 1)
  );

  await Promise.all(promises);

  console.log(
    `--- Completed batch ${Math.floor(startIndex / BATCH_SIZE) + 1} ---`
  );
}

async function main() {
  console.log("Starting podcast generation loop...");

  await ensureDir(OUTPUT_DIR);

  // Load and filter data
  const db = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));

  // Filter out entries without a website, name, or invalid URLs
  const validOrgs = db.filter(
    (org) =>
      org.url && org.name && org.url.startsWith("http") && org.url.trim() !== ""
  );

  console.log(`Found ${validOrgs.length} valid organizations to process`);

  if (validOrgs.length === 0) {
    console.log("No valid organizations found to process.");
    return;
  }

  // Process in batches
  for (let i = 0; i < validOrgs.length; i += BATCH_SIZE) {
    await processBatch(validOrgs, i);

    // Add delay between batches (except for the last batch)
    if (i + BATCH_SIZE < validOrgs.length) {
      console.log(
        `\nWaiting ${DELAY_BETWEEN_BATCHES / 1000} seconds before next batch...`
      );
      await sleep(DELAY_BETWEEN_BATCHES);
    }
  }

  console.log("\n🎉 All organizations processed successfully!");
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = {
  processOrganization,
  processBatch,
  main,
};
