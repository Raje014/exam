import { useState } from "react";
import Modal from "./Modal";
import { useToast } from "../context/ToastContext";
import { downloadTemplate, readSheet } from "../utils/excel";

/*
 * Excel bulk upload: React version of partials/bulk_upload_modal.html + static/js/bulk_upload.js.
 *
 *   noun, templateFile, columns, optionalColumns, formatHint, sampleRows
 *   validate(rows)   -> { valid: [{ excelRow, label, payload }], errors: [{ row, label, message }] }
 *   submit(payload)  -> Promise (one API call per valid row)
 *   onComplete()     -> called after at least one row was saved (reload the page data)
 *   ready / onNotReady: optional extra check before uploading (Candidates: exam/slot/venue chosen)
 *   readColumns / raw: columns that must exist in the file, and whether cells are read as raw values
 *   children: rendered as an extra first step
 */
const EMPTY_DROP_TEXT = "Click to choose or drop an Excel file (.xlsx, .xls)";

export default function BulkUploadModal({
    show, onClose, title, subtitle, noun, templateFile, columns, optionalColumns = [], formatHint, sampleRows = [],
    templateHeaders, templateSheet, readColumns, raw = true,
    validate, submit, onComplete, ready = true, onNotReady, children
}) {
    const toast = useToast();
    const [rows, setRows] = useState([]);
    const [fileName, setFileName] = useState(EMPTY_DROP_TEXT);
    const [fileError, setFileError] = useState("");
    const [dragging, setDragging] = useState(false);
    const [progress, setProgress] = useState(null);   // null or 0..100
    const [result, setResult] = useState(null);

    const uploading = progress !== null;
    const plural = n => `${n} ${noun}${n === 1 ? "" : "s"}`;
    const stepOffset = children ? 1 : 0;
    const check = rows.length ? validate(rows) : { valid: [], errors: [] };

    const resetFile = (message = EMPTY_DROP_TEXT) => {
        setRows([]);
        setFileName(message);
    };

    const close = () => {
        if (uploading) return;
        resetFile();
        setFileError("");
        setResult(null);
        onClose();
    };

    const handleFile = async file => {
        setFileError("");
        setResult(null);
        resetFile();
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

    const upload = async () => {
        if (!ready) {
            onNotReady?.();
            return;
        }
        const { valid, errors: skipped } = validate(rows);
        if (!valid.length) return;

        setProgress(0);
        setResult(null);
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
        resetFile("Click to choose or drop another Excel file");

        if (success) {
            toast(`${plural(success)} uploaded successfully.`, "success");
            await onComplete?.();
        }
    };

    const rowLabel = e => `Row ${e.row}${e.label ? ` (${e.label})` : ""}: ${e.message}`;

    return (
        <Modal show={show} onClose={close} size="lg" title={title} subtitle={subtitle}
            footer={(
                <>
                    <button type="button" className="btn btn-light" disabled={uploading} onClick={close}>Close</button>
                    <button type="button" className="btn btn-primary" disabled={!check.valid.length || uploading} onClick={upload}>
                        {uploading ? "Uploading..." : <><i className="bi bi-upload" /> Upload{check.valid.length ? ` ${plural(check.valid.length)}` : ""}</>}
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
                    <p>Every row is checked before anything is saved. Only valid rows are uploaded.</p>
                    <label className={`bulk-dropzone${rows.length ? " has-file" : ""}${dragging ? " dragging" : ""}`}
                        onDragEnter={e => { e.preventDefault(); setDragging(true); }}
                        onDragOver={e => { e.preventDefault(); setDragging(true); }}
                        onDragLeave={e => { e.preventDefault(); setDragging(false); }}
                        onDrop={e => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]); }}>
                        <i className="bi bi-file-earmark-spreadsheet" />
                        <span>{fileName}</span>
                        <input type="file" accept=".xlsx,.xls" hidden disabled={uploading}
                            onChange={e => { handleFile(e.target.files[0]); e.target.value = ""; }} />
                    </label>
                    <small className="crud-field-error">{fileError}</small>
                </div>
            </div>

            {rows.length > 0 && (
                <div className="bulk-preview">
                    <div className="bulk-preview-stats">
                        <div><span>Rows</span><strong>{rows.length}</strong></div>
                        <div className="ok"><span>Ready</span><strong>{check.valid.length}</strong></div>
                        <div className="bad"><span>With errors</span><strong>{check.errors.length}</strong></div>
                    </div>
                    {check.errors.length > 0 && (
                        <div className="bulk-error-list">
                            <ul>
                                {check.errors.slice(0, 50).map(e => <li key={e.row}>{rowLabel(e)}</li>)}
                                {check.errors.length > 50 && <li>…and {check.errors.length - 50} more</li>}
                            </ul>
                        </div>
                    )}
                </div>
            )}

            {uploading && (
                <div className="bulk-progress">
                    <div className="d-flex justify-content-between mb-2">
                        <small>Uploading…</small>
                        <small>{progress}%</small>
                    </div>
                    <div className="progress">
                        <div className="progress-bar" role="progressbar" style={{ width: `${progress}%` }} />
                    </div>
                </div>
            )}

            {result && (
                <div className={`bulk-result ${result.skipped || result.failed.length ? "warning" : "success"}`}>
                    <strong>{plural(result.success)} uploaded.</strong>
                    {result.skipped > 0 && <div>{result.skipped} row(s) skipped because of errors.</div>}
                    {result.failed.length > 0 && (
                        <>
                            <div>{result.failed.length} row(s) were rejected by the server:</div>
                            <ul>{result.failed.slice(0, 20).map(f => <li key={f.row}>{rowLabel(f)}</li>)}</ul>
                        </>
                    )}
                </div>
            )}
        </Modal>
    );
}
