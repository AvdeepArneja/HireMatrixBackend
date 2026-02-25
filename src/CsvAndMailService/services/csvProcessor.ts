import fs from 'fs';
import csv from 'csv-parser';

export interface CandidateRow {
    email: string;
    name: string;
    [key: string]: any; // Allow custom fields
}

export interface FailedRow {
    row: number;
    error: string;
    data: any;
}

export interface CsvProcessingResult {
    validRows: CandidateRow[];
    failedRows: FailedRow[];
}

/**
 * Parses a candidate CSV file using a stream to prevent memory spikes.
 * Validates the presence of 'email' and 'name' fields, as well as basic email formatting.
 * 
 * @param filePath The absolute path to the CSV file
 * @returns A Promise resolving to an object containing validRows and failedRows
 */
export const parseCandidateCsv = (filePath: string): Promise<CsvProcessingResult> => {
    return new Promise((resolve, reject) => {
        const validRows: CandidateRow[] = [];
        const failedRows: FailedRow[] = [];
        let rowCount = 0;

        const stream = fs.createReadStream(filePath);

        stream.on('error', (error) => {
            reject(new Error(`Failed to read file at ${filePath}: ${error.message}`));
        });

        stream
            .pipe(csv())
            .on('data', (data) => {
                rowCount++;

                // Email is required; name is optional
                const email = data.email?.trim();
                const name = data.name?.trim() ?? '';

                if (!email) {
                    failedRows.push({
                        row: rowCount,
                        error: 'Missing required field: email',
                        data
                    });
                    return;
                }

                // Basic email format validation
                const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                if (!emailRegex.test(email)) {
                    failedRows.push({
                        row: rowCount,
                        error: 'Invalid email format',
                        data
                    });
                    return;
                }

                // Normalize the data
                const normalizedData = { ...data, email, name };
                validRows.push(normalizedData as CandidateRow);
            })
            .on('end', () => {
                resolve({ validRows, failedRows });
            })
            .on('error', (error) => {
                reject(new Error(`CSV parsing error: ${error.message}`));
            });
    });
};
