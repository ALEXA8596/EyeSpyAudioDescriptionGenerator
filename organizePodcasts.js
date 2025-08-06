const fs = require("fs");
const path = require("path");

const AUDIO_DATA_DIR = path.join(__dirname, "audioData");
const PODCASTS_DIR = path.join(__dirname, "podcasts");

function sanitizeFileName(name) {
  // Remove trailing spaces or periods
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

async function copyFile(source, destination) {
  try {
    await fs.promises.copyFile(source, destination);
    console.log(`  ✓ Copied: ${path.basename(destination)}`);
  } catch (error) {
    console.error(`  ✗ Failed to copy ${source} to ${destination}:`, error.message);
  }
}

async function organizePodcasts() {
  console.log("Starting podcast organization...");
  
  // Ensure the podcasts directory exists
  await ensureDir(PODCASTS_DIR);
  
  // Check if audioData directory exists
  if (!fs.existsSync(AUDIO_DATA_DIR)) {
    console.error(`Audio data directory not found: ${AUDIO_DATA_DIR}`);
    return;
  }
  
  // Read all organization folders in audioData
  const orgFolders = fs.readdirSync(AUDIO_DATA_DIR, { withFileTypes: true })
    .filter(dirent => dirent.isDirectory())
    .map(dirent => dirent.name);
  
  console.log(`Found ${orgFolders.length} organization folders`);
  
  let podcastCount = 0;
  let errorCount = 0;
  
  for (const orgName of orgFolders) {
    const orgFolderPath = path.join(AUDIO_DATA_DIR, orgName);
    const podcastFilePath = path.join(orgFolderPath, "podcast.mp3");
    
    console.log(`Processing: ${orgName}`);
    
    // Check if podcast.mp3 exists in the organization folder
    if (fs.existsSync(podcastFilePath)) {
      const sanitizedName = sanitizeFileName(orgName);
      const newFileName = `${sanitizedName}.mp3`;
      const destinationPath = path.join(PODCASTS_DIR, newFileName);
      
      // Copy the file to the podcasts directory with the new name
      await copyFile(podcastFilePath, destinationPath);
      podcastCount++;
    } else {
      console.log(`  ⚠ No podcast.mp3 found in ${orgName}`);
      errorCount++;
    }
  }
  
  console.log(`\n📊 Summary:`);
  console.log(`  - Organizations processed: ${orgFolders.length}`);
  console.log(`  - Podcasts copied: ${podcastCount}`);
  console.log(`  - Organizations without podcasts: ${errorCount}`);
  console.log(`  - Podcasts saved to: ${PODCASTS_DIR}`);
  
  if (podcastCount > 0) {
    console.log(`\n🎉 Successfully organized ${podcastCount} podcast files!`);
  } else {
    console.log(`\n⚠ No podcast files were found to organize.`);
  }
}

// Additional function to list all available podcasts
async function listPodcasts() {
  if (!fs.existsSync(PODCASTS_DIR)) {
    console.log("Podcasts directory doesn't exist yet.");
    return;
  }
  
  const podcastFiles = fs.readdirSync(PODCASTS_DIR)
    .filter(file => file.endsWith('.mp3'))
    .sort();
  
  console.log(`\nAvailable podcasts (${podcastFiles.length}):`);
  podcastFiles.forEach((file, index) => {
    console.log(`  ${index + 1}. ${file}`);
  });
}

// Function to get organizations without podcasts
async function getOrganizationsWithoutPodcasts() {
  if (!fs.existsSync(AUDIO_DATA_DIR)) {
    console.error(`Audio data directory not found: ${AUDIO_DATA_DIR}`);
    return [];
  }
  
  // Read all organization folders in audioData
  const orgFolders = fs.readdirSync(AUDIO_DATA_DIR, { withFileTypes: true })
    .filter(dirent => dirent.isDirectory())
    .map(dirent => dirent.name);
  
  const organizationsWithoutPodcasts = [];
  
  for (const orgName of orgFolders) {
    const orgFolderPath = path.join(AUDIO_DATA_DIR, orgName);
    const podcastFilePath = path.join(orgFolderPath, "podcast.mp3");
    
    // Check if podcast.mp3 does NOT exist in the organization folder
    if (!fs.existsSync(podcastFilePath)) {
      organizationsWithoutPodcasts.push(orgName);
    }
  }
  
  console.log(`\n📋 Organizations without podcasts (${organizationsWithoutPodcasts.length} of ${orgFolders.length}):`);
  if (organizationsWithoutPodcasts.length > 0) {
    organizationsWithoutPodcasts.forEach((orgName, index) => {
      console.log(`  ${index + 1}. ${orgName}`);
    });
  } else {
    console.log("  🎉 All organizations have podcasts!");
  }
  
  return organizationsWithoutPodcasts;
}

// Function to clean up duplicate or unwanted files
async function cleanupPodcasts() {
  if (!fs.existsSync(PODCASTS_DIR)) {
    console.log("Podcasts directory doesn't exist yet.");
    return;
  }
  
  const files = fs.readdirSync(PODCASTS_DIR);
  const duplicates = [];
  const seen = new Set();
  
  files.forEach(file => {
    const baseName = file.toLowerCase();
    if (seen.has(baseName)) {
      duplicates.push(file);
    } else {
      seen.add(baseName);
    }
  });
  
  if (duplicates.length > 0) {
    console.log(`Found ${duplicates.length} potential duplicates:`);
    duplicates.forEach(duplicate => {
      console.log(`  - ${duplicate}`);
    });
  } else {
    console.log("No duplicates found.");
  }
}

if (require.main === module) {
  organizePodcasts().catch(console.error).then(getOrganizationsWithoutPodcasts());
}

module.exports = {
  organizePodcasts,
  listPodcasts,
  cleanupPodcasts,
  getOrganizationsWithoutPodcasts
};
