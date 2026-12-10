import { useState } from "react";
import Modal from "./Modal";
import { useToast } from "../context/ToastContext";
import { downloadTemplate, readPhotoZip, readSheet, text } from "../utils/excel";

/*
 * Excel bulk upload: React version of partials/bulk_upload_modal.html + static/js/bulk_upload.js.
 *
 *   noun, templateFile, columns, optionalColumns, formatHint, sampleRows
 *   validate(rows)   -> { valid: [{ excelRow, label, payload }], errors: [{ row, label, message }] }
 *
 * Two upload modes, like bulk_upload.js:
 *   submit(payload)                 row by row (invigilators, exams, ...): valid rows go up, bad rows are skipped
 *   requiresZip + submitBatch(valid, zipFile)
 *                                   candidates: Excel + photo ZIP in ONE request. Strict: every row must be
 *                                   valid, every candidate needs a photo and every photo a candidate.
 *
 *   onComplete()     -> called after something was saved (reload the page data)
 *   ready / onNotReady: optional extra check before uploading
 *   readColumns / raw: columns that must exist in the file, and whether cells are read as raw values
 *   children: rendered as an extra first step
 */
const EMPTY_DROP_TEXT = "Click to choose or drop an Excel file (.xlsx, .xls)";
const EMPTY_ZIP_TEXT = "Choose or drop a ZIP file";

// Photo <-> candidate checks (validateZipMatches in bulk_upload.js)
function zipProblems(valid, zip) {
    if (!zip.file) return [{ label: "ZIP file", message: "Please upload the candidate photos ZIP file." }];

    const errors = [...zip.errors];
    const numbers = new Set();

    valid.forEach(item => {
        const register = text(item.payload.register_number);
        if (!register) return;
        const key = register.toLowerCase();
        if (numbers.has(key)) {
            errors.push({ label: register, message: "Duplicate candidate register number in Excel." });
            return;
        }
        numbers.add(key);
        if (!zip.photos.has(key)) errors.push({ label: register, message: "Candidate photo is missing from the ZIP file." });
    });

    zip.photos.forEach((photo, key) => {
        if (!numbers.has(key)) errors.push({ label: photo.filename, message: "No matching candidate register number found in Excel." });
    });
    return errors;
}

function Dropzone({ icon, label, accept, hasFile, disabled, onFile }) {
    const [dragging, setDragging] = useState(false);
    const drag = on => e => { e.preventDefault(); setDragging(on); };
    return (
        <label className={`bulk-dropzone${hasFile ? " has-file" : ""}${dragging ? " dragging" : ""}`}
            onDragEnter={drag(true)} onDragOver={drag(true)} onDragLeave={drag(false)}
            onDrop={e => { drag(false)(e); onFile(e.dataTransfer.files[0]); }}>
            <i className={`bi ${icon}`} />
            <span>{label}</span>
            <input type="file" accept={accept} hidden disabled={disabled}
                onChange={e => { onFile(e.target.files[0]); e.target.value = ""; }} />
        </label>
    );
}

const NO_ZIP = { file: null, photos: new Map(), errors: [] };

export default function BulkUploadModal({
    show, onClose, title, subtitle, noun, templateFile, columns, optionalColumns = [], formatHint, sampleRows = [],
    templateHeaders, templateSheet, readColumns, raw = true,
    validate, submit, requiresZip = false, submitBatch, onComplete, ready = true, onNotReady, children
}) {
    const toast = useToast();
    const [rows, setRows] = useState([]);
    const [fileName, setFileName] = useState(EMPTY_DROP_TEXT);
    const [fileError, setFileError] = useState("");
    const [zip, setZip] = useState(NO_ZIP);
    const [zipName, setZipName] = useState(EMPTY_ZIP_TEXT);
    const [zipError, setZipError] = useState("");
    const [progress, setProgress] = useState(null);   // null or 0..100
    const [result, setResult] = useState(null);

    const uploading = progress !== null;
    const plural = n => `${n} ${noun}${n === 1 ? "" : "s"}`;
    const stepOffset = children ? 1 : 0;

    const check = rows.length ? validate(rows) : { valid: [], errors: [] };
    const photoErrors = requiresZip && rows.length ? zipProblems(check.valid, zip) : [];
    const allErrors = [...check.errors, ...photoErrors];
    // Candidates are all-or-nothing; other uploads send whatever is valid.
    const canUpload = requiresZip
        ? rows.length > 0 && check.valid.length === rows.length && !allErrors.length && Boolean(zip.file)
        : check.valid.length > 0;

    const resetExcel = (message = EMPTY_DROP_TEXT) => {
        setRows([]);
        setFileName(message);
    };
    const resetZip = () => {
        setZip(NO_ZIP);
        setZipName(EMPTY_ZIP_TEXT);
        setZipError("");
    };

    const close = () => {
        if (uploading) return;
        resetExcel();
        resetZip();
        setFileError("");
        setResult(null);
        onClose();
    };

    const handleFile = async file => {
        setFileError("");
        setResult(null);
        resetExcel();
        if (!file) return;

        if (!/\.(xlsx|xls)$/i.test(file.name)) {
            setFileError("Please choose an Excel file (.xlsx or .xls).");
            return;
        }
        try {
            setRows(await readSheet(file, readColumns || columns, { raw }));
            setFileName(file.name);
        } catch (error) {
            setFileError(error.message);
        }
    };

    const handleZip = async file => {
        setResult(null);
        resetZip();
        if (!file) return;

        if (!/\.zip$/i.test(file.name)) {
            setZipError("Please choose a ZIP file.");
            return;
        }
        try {
            const { photos, errors } = await readPhotoZip(file);
            setZip({ file, photos, errors });
            setZipName(`${file.name} (${photos.size} photo${photos.size === 1 ? "" : "s"})`);
            if (errors.length) setZipError(`${errors.length} problem(s) found in the ZIP file. See the list below.`);
        } catch (error) {
            setZipError(error.message || "Unable to read the ZIP file.");
        }
    };

    // Candidates: one multipart request. On failure the Excel + ZIP stay selected so it can be retried.
    const uploadBatch = async valid => {
        setProgress(20);
        try {
            const response = await submitBatch(valid, zip.file);
            const saved = response?.total ?? valid.length;
            const photos = response?.photos_saved;
            const message = `${plural(saved)} uploaded${photos !== undefined ? `, ${photos} photo${photos === 1 ? "" : "s"} saved` : ""}.`;
            setResult({ success: saved, skipped: 0, failed: [], message });
            toast(message, "success");
            resetExcel("Click to choose or drop another Excel file");
            resetZip();
            await onComplete?.();
        } catch (error) {
            setResult({ success: 0, skipped: 0, failed: [{ message: error.message || "Upload failed." }], message: "Upload failed. Nothing was saved." });
            toast(error.message || "Bulk upload failed.");
        } finally {
            setProgress(null);
        }
    };

    // Everything else: one request per valid row.
    const uploadRows = async (valid, skipped) => {
        setProgress(0);
        let success = 0;
        const failed = [];

        for (let i = 0; i < valid.length; i++) {
            const item = valid[i];
            try {
                await submit(item.payload);
                success++;
            } catch (error) {
                failed.push({ row: item.excelRow, label: item.label, message: error.message });
            }
            setProgress(Math.round(((i + 1) / valid.length) * 100));
        }

        setProgress(null);
        setResult({ success, skipped: skipped.length, failed });
        // Clear the file so the same rows can't be uploaded twice.
        resetExcel("Click to choose or drop another Excel file");

        if (success) {
            toast(`${plural(success)} uploaded successfully.`, "success");
            await onComplete?.();
        }
    };

    const upload = async () => {
        if (!ready) {
            onNotReady?.();
            return;
        }
        if (!canUpload || uploading) return;
        setResult(null);
        const { valid, errors: skipped } = validate(rows);
        if (requiresZip) await uploadBatch(valid);
        else await uploadRows(valid, skipped);
    };

    const errorLabel = e => {
        const where = [e.row ? `Row ${e.row}` : "", e.label ? `(${e.label})` : ""].filter(Boolean).join(" ");
        return where ? `${where}: ${e.message}` : e.message;
    };

    return (
        <Modal show={show} onClose={close} size="lg" title={title} subtitle={subtitle}
            footer={(
                <>
                    <button type="button" className="btn btn-light" disabled={uploading} onClick={close}>Close</button>
                    <button type="button" className="btn btn-primary" disabled={!canUpload || uploading} onClick={upload}>
                        {uploading ? "Uploading..." : <><i className="bi bi-upload" /> Upload{canUpload ? ` ${plural(check.valid.length)}` : ""}</>}
                    </button>
                </>
            )}>
            {children && (
                <div className="bulk-step">
                    <div className="bulk-step-number">1</div>
                    <div className="bulk-step-body">{children}</div>
                </div>
            )}

            <div className="bulk-step">
                <div className="bulk-step-number">{1 + stepOffset}</div>
                <div className="bulk-step-body">
                    <strong>Download and fill in the template</strong>
                    <p>
                        Columns:{" "}
                        {columns.map(c => <code key={c}>{c}</code>).reduce((acc, el) => (acc.length ? [...acc, " ", el] : [el]), [])}
                        {optionalColumns.length > 0 && (
                            <> · optional: {optionalColumns.map(c => <code key={c} className="optional">{c}</code>)
                                .reduce((acc, el) => (acc.length ? [...acc, " ", el] : [el]), [])}</>
                        )}
                        {formatHint && <><br />{formatHint}</>}
                    </p>
                    <button type="button" className="btn btn-outline-primary btn-sm"
                        onClick={() => downloadTemplate(templateFile, templateHeaders || [...columns, ...optionalColumns], sampleRows, templateSheet)}>
                        <i className="bi bi-download" /> Download Template
                    </button>
                </div>
            </div>

            <div className="bulk-step">
                <div className="bulk-step-number">{2 + stepOffset}</div>
                <div className="bulk-step-body">
                    <strong>Upload the file</strong>
                    <p>
                        {requiresZip
                            ? "Every row and photo is checked first. Nothing is saved unless all of them are correct."
                            : "Every row is checked before anything is saved. Only valid rows are uploaded."}
                    </p>
                    <Dropzone icon="bi-file-earmark-spreadsheet" label={fileName} accept=".xlsx,.xls"
                        hasFile={rows.length > 0} disabled={uploading} onFile={handleFile} />
                    <small className="crud-field-error">{fileError}</small>

                    {requiresZip && (
                        <div className="mt-3">
                            <strong>Upload candidate photos (ZIP)</strong>
                            <p className="text-muted small mb-2">
                                Each photo filename must match the candidate's register number.
                                Supported formats: JPG, JPEG, PNG, WEBP. Maximum 5 MB per photo.
                            </p>
                            <Dropzone icon="bi-file-earmark-zip" label={zipName} accept=".zip"
                                hasFile={Boolean(zip.file)} disabled={uploading} onFile={handleZip} />
                            <small className="crud-field-error">{zipError}</small>
                        </div>
                    )}
                </div>
            </div>

            {rows.length > 0 && (
                <div className="bulk-preview">
                    <div className="bulk-preview-stats">
                        <div><span>Rows</span><strong>{rows.length}</strong></div>
                        <div className="ok"><span>Ready</span><strong>{check.valid.length}</strong></div>
                        <div className="bad"><span>With errors</span><strong>{allErrors.length}</strong></div>
                    </div>
                    {allErrors.length > 0 && (
                        <div className="bulk-error-list">
                            <ul>
                                {allErrors.slice(0, 50).map((e, i) => <li key={i}>{errorLabel(e)}</li>)}
                                {allErrors.length > 50 && <li>…and {allErrors.length - 50} more errors</li>}
                            </ul>
                        </div>
                    )}
                </div>
            )}

            {uploading && (
                <div className="bulk-progress">
                    <div className="d-flex justify-content-between mb-2">
                        <small>{requiresZip ? "Uploading candidates and photos…" : "Uploading…"}</small>
                        {!requiresZip && <small>{progress}%</small>}
                    </div>
                    <div className="progress">
                        <div className={`progress-bar${requiresZip ? " progress-bar-striped progress-bar-animated" : ""}`}
                            role="progressbar" style={{ width: `${requiresZip ? 100 : progress}%` }} />
                    </div>
                </div>
            )}

            {result && (
                <div className={`bulk-result ${result.skipped || result.failed.length ? "warning" : "success"}`}>
                    <strong>{result.message || `${plural(result.success)} uploaded.`}</strong>
                    {result.skipped > 0 && <div>{result.skipped} row(s) skipped because of errors.</div>}
                    {result.failed.length > 0 && (
                        <>
                            {!requiresZip && <div>{result.failed.length} row(s) were rejected by the server:</div>}
                            <ul>{result.failed.slice(0, 20).map((f, i) => <li key={i}>{errorLabel(f)}</li>)}</ul>
                        </>
                    )}
                </div>
            )}
        </Modal>
    );
}
