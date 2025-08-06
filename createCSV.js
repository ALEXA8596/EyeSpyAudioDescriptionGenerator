const fs = require('fs');
const path = require('path');

// Import the sanitizeFileName function from index.js
function sanitizeFileName(name) {
    // if the name ends with a trailing space or period, remove it
    if (name.endsWith(" ") || name.endsWith(".")) {
        name = name.slice(0, -1);
    }
    return name.replace(/[\\/:*?"<>|]/g, "_");
}

// Function to check if podcast file exists and update JSON data
function updatePodcastFiles(jsonData, podcastsDir) {
    return jsonData.map(entry => {
        // Create potential podcast filename from organization name using sanitizeFileName
        const sanitizedName = sanitizeFileName(entry.name);
        const podcastFileName = `${sanitizedName}.mp3`;
        const podcastPath = path.join(podcastsDir, podcastFileName);
        
        // Check if podcast file exists
        const podcastExists = fs.existsSync(podcastPath);
        
        // Add podcastFile field to the entry
        return {
            ...entry,
            podcastFile: podcastExists ? podcastFileName : null
        };
    });
}

// Function to convert JSON data to CSV
function jsonToCSV(jsonData) {
    if (jsonData.length === 0) {
        return '';
    }
    
    // Get all unique keys from all objects
    const allKeys = new Set();
    jsonData.forEach(obj => {
        Object.keys(obj).forEach(key => allKeys.add(key));
    });
    
    const headers = Array.from(allKeys);
    
    // Create CSV header row
    const csvHeader = headers.map(header => `"${header}"`).join(',');
    
    // Create CSV data rows
    const csvRows = jsonData.map(obj => {
        return headers.map(header => {
            const value = obj[header];
            // Handle null/undefined values and escape quotes
            if (value === null || value === undefined) {
                return '""';
            }
            // Convert to string and escape quotes
            const stringValue = String(value).replace(/"/g, '""');
            return `"${stringValue}"`;
        }).join(',');
    });
    
    return [csvHeader, ...csvRows].join('\n');
}

// Main function
function main() {
    try {
        // Define file paths
        const jsonFilePath = path.join(__dirname, 'EyeSpyData.json');
        const podcastsDir = path.join(__dirname, 'podcasts');
        const csvOutputPath = path.join(__dirname, 'EyeSpyData.csv');
        const updatedJsonPath = path.join(__dirname, 'EyeSpyData_updated.json');
        
        // Check if JSON file exists
        if (!fs.existsSync(jsonFilePath)) {
            console.error('Error: EyeSpyData.json file not found');
            return;
        }
        
        // Check if podcasts directory exists
        if (!fs.existsSync(podcastsDir)) {
            console.error('Error: podcasts directory not found');
            return;
        }
        
        // Read and parse JSON data
        console.log('Reading EyeSpyData.json...');
        const jsonData = JSON.parse(fs.readFileSync(jsonFilePath, 'utf8'));
        console.log(`Found ${jsonData.length} entries in JSON file`);
        
        // Update JSON data with podcast file information
        console.log('Checking for existing podcast files...');
        const updatedData = updatePodcastFiles(jsonData, podcastsDir);
        
        // Count how many podcasts were found
        const podcastCount = updatedData.filter(entry => entry.podcastFile !== null).length;
        console.log(`Found ${podcastCount} existing podcast files out of ${updatedData.length} entries`);
        
        // Save updated JSON data
        console.log('Saving updated JSON data...');
        fs.writeFileSync(updatedJsonPath, JSON.stringify(updatedData, null, 2));
        console.log(`Updated JSON saved to: ${updatedJsonPath}`);
        
        // Convert to CSV
        console.log('Converting to CSV...');
        const csvContent = jsonToCSV(updatedData);
        
        // Save CSV file
        fs.writeFileSync(csvOutputPath, csvContent);
        console.log(`CSV file created successfully: ${csvOutputPath}`);
        
        // Display summary
        console.log('\n--- Summary ---');
        console.log(`Total entries: ${updatedData.length}`);
        console.log(`Entries with podcasts: ${podcastCount}`);
        console.log(`Entries without podcasts: ${updatedData.length - podcastCount}`);
        
        // Show some examples of entries with and without podcasts
        const withPodcasts = updatedData.filter(entry => entry.podcastFile !== null).slice(0, 5);
        const withoutPodcasts = updatedData.filter(entry => entry.podcastFile === null).slice(0, 5);
        
        if (withPodcasts.length > 0) {
            console.log('\nSample entries WITH podcasts:');
            withPodcasts.forEach(entry => {
                console.log(`  - ${entry.name} → ${entry.podcastFile}`);
            });
        }
        
        if (withoutPodcasts.length > 0) {
            console.log('\nSample entries WITHOUT podcasts:');
            withoutPodcasts.forEach(entry => {
                console.log(`  - ${entry.name}`);
            });
        }
        
    } catch (error) {
        console.error('Error:', error.message);
        process.exit(1);
    }
}

// Run the main function
if (require.main === module) {
    main();
}

module.exports = { updatePodcastFiles, jsonToCSV, main };