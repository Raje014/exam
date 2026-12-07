// Turns a server error message ("field: message | other: message", from getErrorMessage in
// services/api.js) into { field: message } for the given API field names,
// like Crud.mapServerErrors() in static/js/crud_common.js.
export function fieldErrors(message, fields) {
    const result = {};
    fields.forEach(field => {
        const match = String(message).match(new RegExp(`(?:^|\\|\\s*)${field}:\\s*([^|]+)`, "i"));
        if (match) result[field] = match[1].trim();
    });
    return result;
}
