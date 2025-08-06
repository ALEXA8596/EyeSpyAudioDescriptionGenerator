const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');

const inputFilePath = path.join(__dirname, 'AZNew.csv');
const outputFilePath = path.join(__dirname, 'AZNew.json');

const parseCSVToJSON = () => {
    const results = [];

    fs.createReadStream(inputFilePath)
        .pipe(csv())
        .on('data', (row) => {
            const parsedData = {
                ...row,
                name: row.listing_title || null,
                location: `${row.city || ''}, ${row.state || ''}`.trim().replace(/^,|,$/g, '') || null,
                // description: row.description || null,
                url: row.website || null,
                // email: row.email || null,
                // phone: row.phone || null,
                tags: row.listing_tags || null,
            };
            results.push(parsedData);
        })
        .on('end', () => {
            fs.writeFile(outputFilePath, JSON.stringify(results, null, 2), (err) => {
                if (err) {
                    console.error('Error writing JSON file:', err);
                } else {
                    console.log('JSON file successfully created:', outputFilePath);
                }
            });
        })
        .on('error', (err) => {
            console.error('Error reading CSV file:', err);
        });
};

parseCSVToJSON();