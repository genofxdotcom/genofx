// CSV Import/Export Service for JSON Database

const { parse } = require('json2csv');
const csvParser = require('csv-parser');
const { Readable } = require('stream');

/**
 * Convert JSON records to CSV
 */
const jsonToCSV = async (records, fields = null) => {
    try {
        if (!records || records.length === 0) {
            return '';
        }

        const opts = fields ? { fields } : {};
        const csv = parse(records, opts);
        return csv;
    } catch (error) {
        throw new Error(`Failed to convert to CSV: ${error.message}`);
    }
};

/**
 * Convert CSV to JSON records
 */
const csvToJSON = async (csvString) => {
    return new Promise((resolve, reject) => {
        const results = [];
        const stream = Readable.from([csvString]);

        stream
            .pipe(csvParser())
            .on('data', (data) => results.push(data))
            .on('end', () => resolve(results))
            .on('error', (error) => reject(error));
    });
};

/**
 * Parse uploaded file based on type
 */
const parseUploadedFile = async (fileBuffer, fileType) => {
    const content = fileBuffer.toString('utf-8');

    switch (fileType) {
        case 'json':
            try {
                const data = JSON.parse(content);
                return Array.isArray(data) ? data : [data];
            } catch (error) {
                throw new Error('Invalid JSON format');
            }

        case 'csv':
            return await csvToJSON(content);

        case 'ndjson':
            try {
                const lines = content.trim().split('\n');
                return lines.map(line => JSON.parse(line));
            } catch (error) {
                throw new Error('Invalid NDJSON format');
            }

        default:
            throw new Error(`Unsupported file type: ${fileType}`);
    }
};

/**
 * Validate records before import
 */
const validateRecords = (records, schema = null) => {
    const errors = [];

    records.forEach((record, index) => {
        // Check if record is an object
        if (typeof record !== 'object' || record === null) {
            errors.push(`Row ${index + 1}: Invalid record format`);
            return;
        }

        // Schema validation (if provided)
        if (schema) {
            Object.entries(schema).forEach(([field, config]) => {
                if (config.required && !(field in record)) {
                    errors.push(`Row ${index + 1}: Missing required field '${field}'`);
                }

                if (config.type && record[field] !== undefined) {
                    const actualType = typeof record[field];
                    if (actualType !== config.type) {
                        errors.push(`Row ${index + 1}: Field '${field}' should be ${config.type}, got ${actualType}`);
                    }
                }
            });
        }
    });

    return {
        valid: errors.length === 0,
        errors,
        recordCount: records.length
    };
};

/**
 * Auto-generate IDs for records
 */
const autoGenerateIds = (records, startId = 1) => {
    let currentId = startId;

    return records.map(record => {
        if (!record.id) {
            record.id = currentId++;
        }
        return record;
    });
};

/**
 * Detect file type from filename or content
 */
const detectFileType = (filename, content = null) => {
    const ext = filename.split('.').pop().toLowerCase();

    if (ext === 'csv') return 'csv';
    if (ext === 'ndjson' || ext === 'jsonl') return 'ndjson';
    if (ext === 'json') return 'json';

    // Try to detect from content
    if (content) {
        const firstChar = content.trim()[0];
        if (firstChar === '[' || firstChar === '{') return 'json';
        if (content.includes(',') && content.includes('\n')) return 'csv';
    }

    return 'json'; // Default
};

module.exports = {
    jsonToCSV,
    csvToJSON,
    parseUploadedFile,
    validateRecords,
    autoGenerateIds,
    detectFileType
};
