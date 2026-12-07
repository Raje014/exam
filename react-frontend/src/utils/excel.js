/*
 * Excel reading / writing and cell parsers, ported from static/js/bulk_upload.js
 * (SheetJS 0.20.3, the same version the Django templates load from the SheetJS CDN).
 */

// SheetJS is loaded only when a bulk upload actually reads or writes a file (keeps the pages light).
let XLSX = null;
async function sheetJS() {
    if (!XLSX) XLSX = await import("xlsx");
    return XLSX;
}

const pad = n => String(n).padStart(2, "0");

export const text = value => String(value ?? "").trim();

function isRealDate(y, m, d) {
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

// "YYYY-MM-DD" or "" if the value can't be read as a date.
export function parseDate(value) {
    if (value === "" || value === null || value === undefined) return "";

    if (typeof value === "number" && XLSX) {   // Excel date serial (only produced by readSheet, so SheetJS is loaded)
        const parts = XLSX.SSF.parse_date_code(value);
        return parts ? `${parts.y}-${pad(parts.m)}-${pad(parts.d)}` : "";
    }
    if (value instanceof Date) return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;

    const str = String(value).trim();
    let match = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);          // 2027-01-10
    if (match) {
        const [, y, m, d] = match.map(Number);
        return isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : "";
    }
    match = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);              // 10-01-2027 (DD-MM-YYYY)
    if (match) {
        const [, d, m, y] = match.map(Number);
        return isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : "";
    }
    return "";
}

// "HH:MM" (24h) or "" if the value can't be read as a time.
export function parseTime(value) {
    if (value === "" || value === null || value === undefined) return "";

    if (typeof value === "number") {
        const minutes = Math.round((value % 1) * 1440) % 1440;
        return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    }
    if (value instanceof Date) return `${pad(value.getHours())}:${pad(value.getMinutes())}`;

    const match = String(value).trim().match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i);
    if (!match) return "";

    let hours = Number(match[1]);
    const minutes = Number(match[2]);
    const meridiem = match[3]?.toLowerCase().replace(/\./g, "");

    if (meridiem) {
        if (hours < 1 || hours > 12) return "";
        if (meridiem === "pm" && hours !== 12) hours += 12;
        if (meridiem === "am" && hours === 12) hours = 0;
    }
    if (hours > 23 || minutes > 59) return "";
    return `${pad(hours)}:${pad(minutes)}`;
}

// true/false, `fallback` for blank, or null when the text isn't recognised.
export function parseBool(value, fallback = true) {
    const str = text(value).toLowerCase();
    if (!str) return fallback;
    if (["yes", "y", "true", "1", "active"].includes(str)) return true;
    if (["no", "n", "false", "0", "inactive"].includes(str)) return false;
    return null;
}

/*
 * Reads the first worksheet into [{ excelRow, column: value }].
 * Headers are lower-cased with spaces turned into "_". Blank lines are skipped.
 * raw: true keeps numbers/dates as Excel values (for parseDate/parseTime); false gives text.
 */
export async function readSheet(file, requiredColumns, { raw = true } = {}) {
    const XLSX = await sheetJS();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = event => {
            try {
                const book = XLSX.read(event.target.result, { type: "array" });
                const sheet = book.Sheets[book.SheetNames[0]];
                if (!sheet) throw new Error("The Excel file has no worksheet.");

                const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw })
                    .map((row, index) => {
                        const record = { excelRow: index + 2 };
                        Object.entries(row).forEach(([key, value]) => {
                            const header = String(key).trim().toLowerCase().replace(/\s+/g, "_");
                            record[header] = raw ? (typeof value === "string" ? value.trim() : value) : text(value);
                        });
                        return record;
                    })
                    .filter(row => requiredColumns.some(column => text(row[column])));

                if (!rows.length) throw new Error("The Excel file has no data rows.");

                const missing = requiredColumns.filter(column => !(column in rows[0]));
                if (missing.length) throw new Error(`Missing column(s): ${missing.join(", ")}. Please use the template.`);
                resolve(rows);
            } catch (error) {
                reject(error);
            }
        };
        reader.onerror = () => reject(new Error("Unable to read the Excel file."));
        reader.readAsArrayBuffer(file);
    });
}

export async function downloadTemplate(fileName, headers, sampleRows = [], sheetName = "Data") {
    const XLSX = await sheetJS();
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
    sheet["!cols"] = headers.map(header => ({ wch: Math.max(14, header.length + 4) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, sheetName);
    XLSX.writeFile(book, fileName);
}
