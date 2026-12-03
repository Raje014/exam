// const CANDIDATE_API = "/api/candidates/";
// const EXAM_API = "/api/exams/";
// const SLOT_API = "/api/exam-slots/";
// const VENUE_API = "/api/venues/";

// const $ = id => document.getElementById(id);

// let candidates = [];
// let exams = [];
// let slots = [];
// let venues = [];
// let allSlots = [];

// const candidateModal = new bootstrap.Modal($("candidateModal"));
// const bulkModal = new bootstrap.Modal($("bulkUploadModal"));


// // ------------------------------
// // Common helpers
// // ------------------------------

// function getCookie(name) {
//     const cookie = document.cookie
//         .split("; ")
//         .find(row => row.startsWith(name + "="));

//     return cookie ? decodeURIComponent(cookie.split("=")[1]) : "";
// }

// function escapeHTML(value) {
//     const div = document.createElement("div");
//     div.textContent = value ?? "";
//     return div.innerHTML;
// }

// function getId(value) {
//     if (value && typeof value === "object") {
//         return String(value.id ?? "");
//     }

//     return String(value ?? "");
// }

// function getList(data) {
//     if (Array.isArray(data)) return data;
//     if (Array.isArray(data.results)) return data.results;
//     return [];
// }

// function getErrorMessage(data) {
//     if (typeof data === "string") return data;

//     if (Array.isArray(data)) {
//         return data.map(getErrorMessage).join(" ");
//     }

//     if (data && typeof data === "object") {
//         return Object.entries(data)
//             .map(([key, value]) => {
//                 const message = Array.isArray(value)
//                     ? value.map(getErrorMessage).join(", ")
//                     : typeof value === "object"
//                         ? getErrorMessage(value)
//                         : value;

//                 return `${key}: ${message}`;
//             })
//             .join(" | ");
//     }

//     return "Something went wrong.";
// }

// async function apiRequest(url, options = {}) {
//     const headers = {
//         ...options.headers
//     };

//     if (options.method && options.method !== "GET") {
//         headers["X-CSRFToken"] = getCookie("csrftoken");
//     }

//     const response = await fetch(url, {
//         credentials: "same-origin",
//         ...options,
//         headers
//     });

//     const responseText = await response.text();

//     let data = {};

//     if (responseText) {
//         try {
//             data = JSON.parse(responseText);
//         } catch {
//             data = { detail: responseText };
//         }
//     }

//     if (!response.ok) {
//         throw new Error(getErrorMessage(data));
//     }

//     return data;
// }

// function showMessage(message, type = "error") {
//     const container = $("candidateToastContainer");

//     const toast = document.createElement("div");
//     toast.className = `candidate-toast ${type}`;

//     const icon = type === "success"
//         ? "bi-check-circle-fill"
//         : "bi-exclamation-circle-fill";

//     const title = type === "success"
//         ? "Success"
//         : "Something went wrong";

//     const content = document.createElement("div");
//     content.className = "candidate-toast-content";

//     const heading = document.createElement("strong");
//     heading.textContent = title;

//     const description = document.createElement("p");
//     description.textContent = message;

//     content.append(heading, description);

//     const iconElement = document.createElement("i");
//     iconElement.className = `bi ${icon} candidate-toast-icon`;

//     const closeButton = document.createElement("button");
//     closeButton.type = "button";
//     closeButton.className = "candidate-toast-close";
//     closeButton.innerHTML = "&times;";
//     closeButton.setAttribute("aria-label", "Close notification");

//     const removeToast = () => {
//         toast.remove();
//     };

//     closeButton.addEventListener("click", removeToast);

//     toast.append(iconElement, content, closeButton);
//     container.appendChild(toast);

//     setTimeout(removeToast, 4500);
// }

// function clearMessage() {
//     $("candidateToastContainer").innerHTML = "";
// }

// function getExamName(id) {
//     return exams.find(item => String(item.id) === getId(id))?.exam_name || "-";
// }

// function getVenueName(id) {
//     return venues.find(item => String(item.id) === getId(id))?.venue_name || "-";
// }

// function formatTime(time) {
//     if (!time) return "-";

//     const [hours, minutes] = time.split(":");
//     const date = new Date();

//     date.setHours(Number(hours), Number(minutes), 0);

//     return date.toLocaleTimeString("en-IN", {
//         hour: "2-digit",
//         minute: "2-digit",
//         hour12: true
//     });
// }

// function getSlotDetails(id) {
//     const slot = allSlots.find(
//         item => String(item.id) === getId(id)
//     );

//     if (!slot) {
//         return { date: "-", timing: "-" };
//     }

//     return {
//         date: slot.date || "-",
//         timing: `${slot.slot_name} (${formatTime(slot.start_time)} - ${formatTime(slot.end_time)})`
//     };
// }


// // ------------------------------
// // Load dropdown data
// // ------------------------------

// async function loadMasterData() {
//     const [examData, venueData] = await Promise.all([
//         apiRequest(EXAM_API),
//         apiRequest(VENUE_API)
//     ]);

//     exams = getList(examData);
//     venues = getList(venueData);

//     const slotResponses = await Promise.all(
//         exams.map(exam =>
//             apiRequest(`${SLOT_API}?exam_id=${exam.id}`)
//         )
//     );

//     allSlots = slotResponses.flatMap(getList);

//     populateExamDropdowns();
//     populateVenueDropdowns();

//     $("totalExams").textContent = exams.length;
//     $("totalVenues").textContent = venues.length;
// }

// function populateExamDropdowns() {
//     const dropdowns = [
//         {
//             element: $("examFilter"),
//             label: "All Exams"
//         },
//         {
//             element: $("candidateExam"),
//             label: "Select Exam"
//         }
//     ];

//     dropdowns.forEach(({ element, label }) => {
//         element.innerHTML = `<option value="">${label}</option>`;

//         exams.forEach(exam => {
//             element.add(new Option(exam.exam_name, exam.id));
//         });
//     });
// }

// function populateVenueDropdowns() {
//     const dropdowns = [
//         {
//             element: $("venueFilter"),
//             label: "All Venues"
//         },
//         {
//             element: $("candidateVenue"),
//             label: "Select Venue"
//         }
//     ];

//     dropdowns.forEach(({ element, label }) => {
//         element.innerHTML = `<option value="">${label}</option>`;

//         venues.forEach(venue => {
//             element.add(new Option(venue.venue_name, venue.id));
//         });
//     });
// }

// async function loadSlots(examId, targetId, selectedSlot = "") {
//     const select = $(targetId);
//     const isFilter = targetId === "slotFilter";

//     select.innerHTML = `
//         <option value="">${isFilter ? "All Slots" : "Select Slot"}</option>
//     `;

//     select.disabled = true;
//     slots = [];

//     if (!examId) return;

//     const data = await apiRequest(
//         `${SLOT_API}?exam_id=${encodeURIComponent(examId)}`
//     );

//     const examSlots = getList(data);

//     if (targetId === "slotFilter") {
//         slots = examSlots;
//     } else {
//         slots = [
//             ...slots,
//             ...examSlots.filter(item =>
//                 !slots.some(existing => String(existing.id) === String(item.id))
//             )
//         ];
//     }

//     examSlots.forEach(slot => {
//         const label = `${slot.date} - ${slot.slot_name}`;
//         select.add(new Option(label, slot.id));
//     });

//     select.disabled = false;

//     if (selectedSlot) {
//         select.value = String(selectedSlot);
//     }
// }


// // ------------------------------
// // Candidate listing
// // ------------------------------

// async function loadCandidates() {
//     clearMessage();

//     $("candidateTableBody").innerHTML = `
//         <tr>
//             <td colspan="8" class="candidate-empty">
//                 Loading candidates...
//             </td>
//         </tr>
//     `;

//     try {
//         const params = new URLSearchParams();

//         const examId = $("examFilter").value;
//         const slotId = $("slotFilter").value;
//         const venueId = $("venueFilter").value;

//         if (examId) params.set("exam_id", examId);
//         if (slotId) params.set("slot_id", slotId);
//         if (venueId) params.set("venue_id", venueId);

//         const query = params.toString();

//         const data = await apiRequest(
//             CANDIDATE_API + (query ? `?${query}` : "")
//         );

//         candidates = getList(data);

//         $("totalCandidates").textContent = candidates.length;

//         renderCandidates();

//     } catch (error) {
//         $("candidateTableBody").innerHTML = `
//             <tr>
//                 <td colspan="8" class="candidate-empty">
//                     ${escapeHTML(error.message)}
//                 </td>
//             </tr>
//         `;

//         showMessage(error.message);
//     }
// }

// function renderCandidates() {
//     const search = $("candidateSearch").value.toLowerCase().trim();

//     const filtered = candidates.filter(candidate => {
//         const searchableText = [
//             candidate.name,
//             candidate.register_number,
//             candidate.post,
//             getExamName(candidate.exam),
//             getVenueName(candidate.venue)
//         ].join(" ").toLowerCase();

//         return searchableText.includes(search);
//     });

//     $("candidateCount").textContent = `${filtered.length} candidates`;
//     $("searchCount").textContent = `${filtered.length} records`;

//     const tbody = $("candidateTableBody");
//     tbody.innerHTML = "";

//     if (!filtered.length) {
//         tbody.innerHTML = `
//             <tr>
//                 <td colspan="8" class="candidate-empty">
//                     <i class="bi bi-people fs-4 d-block mb-2"></i>
//                     No candidates found.
//                 </td>
//             </tr>
//         `;
//         return;
//     }

//     filtered.forEach((candidate, index) => {
//         const photo = candidate.photo
//             ? `<img class="candidate-avatar"
//                     src="${escapeHTML(candidate.photo)}"
//                     alt="Candidate photo">`
//             : `<div class="candidate-avatar d-flex align-items-center justify-content-center">
//                     <i class="bi bi-person text-secondary"></i>
//                </div>`;

//         const row = document.createElement("tr");

//         row.innerHTML = `
//             <td>${index + 1}</td>

//             <td>
//                 <div class="candidate-person">
//                     ${photo}
//                     <strong>${escapeHTML(candidate.name || "-")}</strong>
//                 </div>
//             </td>

//             <td class="candidate-register">
//                 ${escapeHTML(candidate.register_number || "-")}
//             </td>

//             <td>${escapeHTML(getExamName(candidate.exam))}</td>

//             <td>${escapeHTML(candidate.post || "-")}</td>

//             <td>${escapeHTML(getVenueName(candidate.venue))}</td>

//             <td>
//                 <div>${escapeHTML(getSlotDetails(candidate.slot).date)}</div>
//                 <small class="text-muted">
//                     ${escapeHTML(getSlotDetails(candidate.slot).timing)}
//                 </small>
//             </td>

//             <td class="text-end">
//                 <button type="button"
//                         class="candidate-action edit"
//                         title="Edit"
//                         data-action="edit"
//                         data-id="${candidate.id}">
//                     <i class="bi bi-pencil"></i>
//                 </button>

//                 <button type="button"
//                         class="candidate-action delete"
//                         title="Delete"
//                         data-action="delete"
//                         data-id="${candidate.id}">
//                     <i class="bi bi-trash"></i>
//                 </button>
//             </td>
//         `;

//         tbody.appendChild(row);
//     });
// }


// // ------------------------------
// // Add / Edit candidate
// // ------------------------------

// function clearFormErrors() {
//     document.querySelectorAll(".candidate-field-error").forEach(element => {
//         element.textContent = "";
//     });
// }

// function resetCandidateForm() {
//     $("candidateForm").reset();

//     $("candidateId").value = "";
//     $("candidateModalTitle").textContent = "New Candidate";

//     $("saveCandidateBtn").innerHTML = `
//         <i class="bi bi-check-lg"></i> Save Candidate
//     `;

//     $("candidateSlot").innerHTML = `
//         <option value="">Select Exam First</option>
//     `;

//     $("candidateSlot").disabled = true;
//     $("currentPhoto").innerHTML = "";

//     clearFormErrors();
// }

// function openAddModal() {
//     resetCandidateForm();
//     candidateModal.show();
// }

// async function openEditModal(id) {
//     const candidate = candidates.find(
//         item => String(item.id) === String(id)
//     );

//     if (!candidate) return;

//     resetCandidateForm();

//     $("candidateId").value = candidate.id;
//     $("candidateModalTitle").textContent = "Edit Candidate";

//     $("saveCandidateBtn").innerHTML = `
//         <i class="bi bi-check-lg"></i> Update Candidate
//     `;

//     $("candidateExam").value = getId(candidate.exam);
//     $("candidateRegister").value = candidate.register_number || "";
//     $("candidateName").value = candidate.name || "";
//     $("candidatePost").value = candidate.post || "";
//     $("candidateVenue").value = getId(candidate.venue);
//     $("candidateAge").value = candidate.age || "";
//     $("candidateGender").value = candidate.gender || "";

//     try {
//         await loadSlots(
//             $("candidateExam").value,
//             "candidateSlot",
//             getId(candidate.slot)
//         );

//         if (candidate.photo) {
//             $("currentPhoto").innerHTML = `
//                 <span>Current photo:</span>
//                 <img src="${escapeHTML(candidate.photo)}" alt="Current photo">
//             `;
//         }

//         candidateModal.show();

//     } catch (error) {
//         showMessage(error.message);
//     }
// }

// function displayFormErrors(errorMessage) {
//     clearFormErrors();

//     const mappings = {
//         exam: "candidateExamError",
//         slot: "candidateSlotError",
//         venue: "candidateVenueError",
//         register_number: "candidateRegisterError",
//         name: "candidateNameError",
//         age: "candidateAgeError",
//         gender: "candidateGenderError",
//         post: "candidatePostError"
//     };

//     let mapped = false;

//     Object.entries(mappings).forEach(([field, elementId]) => {
//         const regex = new RegExp(
//             `${field}:\\s*([^|]+)`,
//             "i"
//         );

//         const match = errorMessage.match(regex);

//         if (match) {
//             $(elementId).textContent = match[1].trim();
//             mapped = true;
//         }
//     });

//     if (!mapped) {
//         showMessage(errorMessage);
//     }
// }

// async function saveCandidate(event) {
//     event.preventDefault();

//     clearFormErrors();
//     clearMessage();

//     const id = $("candidateId").value;

//     const formData = new FormData();

//     formData.append("exam", $("candidateExam").value);
//     formData.append("slot", $("candidateSlot").value);
//     formData.append("venue", $("candidateVenue").value);
//     formData.append("register_number", $("candidateRegister").value.trim());
//     formData.append("name", $("candidateName").value.trim());
//     formData.append("age", $("candidateAge").value);
//     formData.append("gender", $("candidateGender").value.trim());
//     formData.append("post", $("candidatePost").value.trim());

//     const photo = $("candidatePhoto").files[0];

//     if (photo) {
//         formData.append("photo", photo);
//     }

//     const url = id
//         ? `${CANDIDATE_API}${id}/`
//         : CANDIDATE_API;

//     const method = id ? "PATCH" : "POST";

//     const button = $("saveCandidateBtn");

//     button.disabled = true;
//     button.textContent = "Saving...";

//     try {
//         await apiRequest(url, {
//             method,
//             body: formData
//         });

//         candidateModal.hide();

//         await loadCandidates();

//         showMessage(
//             id
//                 ? "Candidate updated successfully."
//                 : "Candidate added successfully.",
//             "success"
//         );

//     } catch (error) {
//         displayFormErrors(error.message);

//     } finally {
//         button.disabled = false;

//         button.innerHTML = id
//             ? `<i class="bi bi-check-lg"></i> Update Candidate`
//             : `<i class="bi bi-check-lg"></i> Save Candidate`;
//     }
// }


// // ------------------------------
// // Delete candidate
// // ------------------------------

// // async function deleteCandidate(id) {
// //     const candidate = candidates.find(
// //         item => String(item.id) === String(id)
// //     );

// //     if (!candidate) return;

// //     const confirmed = confirm(
// //         `Are you sure you want to delete ${candidate.name}?`
// //     );

// //     if (!confirmed) return;

// //     try {
// //         await apiRequest(`${CANDIDATE_API}${id}/`, {
// //             method: "DELETE"
// //         });

// //         await loadCandidates();

// //         showMessage("Candidate deleted successfully.", "success");

// //     } catch (error) {
// //         showMessage(error.message);
// //     }
// // }

// // Open confirmation popup
// function deleteCandidate(id) {
//     const candidate = candidates.find(
//         item => String(item.id) === String(id)
//     );

//     if (!candidate) return;

//     pendingDeleteCandidateId = id;

//     $("deleteCandidateName").textContent = candidate.name;

//     $("confirmDeleteCandidateBtn").disabled = false;
//     $("confirmDeleteCandidateBtn").innerHTML =
//         `<i class="bi bi-trash3"></i> Delete Candidate`;

//     deleteCandidateModal.show();
// }


// // Confirm and delete candidate
// async function confirmDeleteCandidate() {
//     if (!pendingDeleteCandidateId) return;

//     const id = pendingDeleteCandidateId;
//     const button = $("confirmDeleteCandidateBtn");

//     button.disabled = true;
//     button.textContent = "Deleting...";

//     try {
//         await apiRequest(`${CANDIDATE_API}${id}/`, {
//             method: "DELETE"
//         });

//         deleteCandidateModal.hide();
//         pendingDeleteCandidateId = null;

//         await loadCandidates();

//         showMessage("Candidate deleted successfully.", "success");

//     } catch (error) {
//         showMessage(error.message, "error");

//     } finally {
//         button.disabled = false;
//         button.innerHTML =
//             `<i class="bi bi-trash3"></i> Delete Candidate`;
//     }
// }

// // ------------------------------
// // CSV parser
// // Supports quoted values and commas inside quoted values.
// // ------------------------------

// function parseCSV(text) {
//     const rows = [];
//     let row = [];
//     let value = "";
//     let insideQuotes = false;

//     for (let i = 0; i < text.length; i++) {
//         const char = text[i];
//         const nextChar = text[i + 1];

//         if (char === '"' && insideQuotes && nextChar === '"') {
//             value += '"';
//             i++;
//         } else if (char === '"') {
//             insideQuotes = !insideQuotes;
//         } else if (char === "," && !insideQuotes) {
//             row.push(value.trim());
//             value = "";
//         } else if ((char === "\n" || char === "\r") && !insideQuotes) {
//             if (char === "\r" && nextChar === "\n") i++;

//             row.push(value.trim());

//             if (row.some(cell => cell !== "")) {
//                 rows.push(row);
//             }

//             row = [];
//             value = "";
//         } else {
//             value += char;
//         }
//     }

//     row.push(value.trim());

//     if (row.some(cell => cell !== "")) {
//         rows.push(row);
//     }

//     if (insideQuotes) {
//         throw new Error("CSV contains an unclosed quotation mark.");
//     }

//     if (rows.length < 2) {
//         throw new Error("CSV file does not contain candidate records.");
//     }

//     const headers = rows[0].map(header =>
//         header.replace(/^\uFEFF/, "").trim().toLowerCase()
//     );

//     const requiredHeaders = [
//         "exam_id",
//         "slot_id",
//         "venue_id",
//         "register_number",
//         "name",
//         "post"
//     ];

//     const missingHeaders = requiredHeaders.filter(
//         header => !headers.includes(header)
//     );

//     if (missingHeaders.length) {
//         throw new Error(
//             `Missing CSV columns: ${missingHeaders.join(", ")}`
//         );
//     }

//     return rows.slice(1).map((values, index) => {
//         const record = {};

//         headers.forEach((header, columnIndex) => {
//             record[header] = values[columnIndex] || "";
//         });

//         record.csvRowNumber = index + 2;

//         return record;
//     });
// }


// // ------------------------------
// // Download CSV template
// // ------------------------------

// $("downloadCsvTemplate").addEventListener("click", () => {
//     const csv = [
//         "exam_id,slot_id,venue_id,register_number,name,post",
//         "1,1,1,REG000001,Ravi Kumar,Assistant",
//         "1,1,1,REG000002,Arun Kumar,Assistant"
//     ].join("\n");

//     const blob = new Blob([csv], {
//         type: "text/csv;charset=utf-8;"
//     });

//     const url = URL.createObjectURL(blob);
//     const link = document.createElement("a");

//     link.href = url;
//     link.download = "candidate_upload_template.csv";
//     link.click();

//     URL.revokeObjectURL(url);
// });


// // ------------------------------
// // Bulk upload
// // ------------------------------

// async function uploadBulkCandidates() {
//     const file = $("bulkCandidateFile").files[0];

//     if (!file) {
//         showBulkResult("Please select a CSV file.", "danger");
//         return;
//     }

//     if (!file.name.toLowerCase().endsWith(".csv")) {
//         showBulkResult("Please select a valid CSV file.", "danger");
//         return;
//     }

//     const button = $("bulkUploadBtn");
//     const result = $("bulkUploadResult");

//     button.disabled = true;
//     button.textContent = "Uploading...";

//     result.style.display = "none";
//     $("bulkUploadProgress").style.display = "block";

//     $("bulkProgressBar").style.width = "0%";
//     $("bulkProgressText").textContent = "0%";

//     try {
//         const fileText = await file.text();
//         const rows = parseCSV(fileText);

//         let successCount = 0;
//         let failedCount = 0;

//         const errors = [];

//         for (let index = 0; index < rows.length; index++) {
//             const row = rows[index];

//             try {
//                 const requiredFields = [
//                     "exam_id",
//                     "slot_id",
//                     "venue_id",
//                     "register_number",
//                     "name"
//                 ];

//                 const missing = requiredFields.filter(
//                     field => !String(row[field] || "").trim()
//                 );

//                 if (missing.length) {
//                     throw new Error(
//                         `Missing values: ${missing.join(", ")}`
//                     );
//                 }

//                 const examId = Number(row.exam_id);
//                 const slotId = Number(row.slot_id);
//                 const venueId = Number(row.venue_id);

//                 if (
//                     !Number.isInteger(examId) ||
//                     !Number.isInteger(slotId) ||
//                     !Number.isInteger(venueId)
//                 ) {
//                     throw new Error(
//                         "Exam ID, Slot ID and Venue ID must be valid numbers."
//                     );
//                 }

//                 const payload = {
//                     exam: examId,
//                     slot: slotId,
//                     venue: venueId,
//                     register_number: row.register_number.trim(),
//                     name: row.name.trim(),
//                     age: document.getElementById("candidateAge").value,
//                     gender: document.getElementById("candidateGender").value,
//                     post: (row.post || "").trim()
//                 };

//                 await apiRequest(CANDIDATE_API, {
//                     method: "POST",
//                     headers: {
//                         "Content-Type": "application/json"
//                     },
//                     body: JSON.stringify(payload)
//                 });

//                 successCount++;

//             } catch (error) {
//                 failedCount++;

//                 errors.push({
//                     row: row.csvRowNumber,
//                     message: error.message
//                 });
//             }

//             const percentage = Math.round(
//                 ((index + 1) / rows.length) * 100
//             );

//             $("bulkProgressBar").style.width = `${percentage}%`;
//             $("bulkProgressText").textContent = `${percentage}%`;
//         }

//         showBulkSummary(rows.length, successCount, failedCount, errors);

//         await loadCandidates();

//     } catch (error) {
//         showBulkResult(error.message, "danger");

//     } finally {
//         button.disabled = false;
//         button.innerHTML = `<i class="bi bi-upload"></i> Upload Candidates`;
//     }
// }

// function showBulkResult(message, type) {
//     const result = $("bulkUploadResult");

//     result.className = `mt-3 alert alert-${type}`;
//     result.textContent = message;
//     result.style.display = "block";
// }

// function showBulkSummary(total, success, failed, errors) {
//     const result = $("bulkUploadResult");

//     result.style.display = "block";
//     result.className = failed
//         ? "mt-3 alert alert-warning"
//         : "mt-3 alert alert-success";

//     result.innerHTML = `
//         <strong>Bulk upload completed</strong>

//         <div class="mt-2">Total records: ${total}</div>
//         <div class="text-success">Successful: ${success}</div>
//         <div class="text-danger">Failed: ${failed}</div>

//         ${
//             errors.length
//                 ? `
//                     <hr>
//                     <strong>Failed rows</strong>
//                     <ul class="mt-2 mb-0">
//                         ${errors.slice(0, 10).map(error => `
//                             <li>
//                                 Row ${error.row}: ${escapeHTML(error.message)}
//                             </li>
//                         `).join("")}
//                     </ul>
//                     ${
//                         errors.length > 10
//                             ? `<small>And ${errors.length - 10} more errors.</small>`
//                             : ""
//                     }
//                 `
//                 : ""
//         }
//     `;
// }


// // ------------------------------
// // Event listeners
// // ------------------------------

// $("addCandidateBtn").addEventListener("click", openAddModal);

// $("openBulkUploadBtn").addEventListener("click", () => {
//     $("bulkCandidateFile").value = "";
//     $("bulkUploadResult").style.display = "none";
//     $("bulkUploadProgress").style.display = "none";
//     bulkModal.show();
// });

// $("candidateForm").addEventListener("submit", saveCandidate);

// $("bulkUploadBtn").addEventListener("click", uploadBulkCandidates);

// $("candidateExam").addEventListener("change", async () => {
//     clearFormErrors();

//     try {
//         await loadSlots(
//             $("candidateExam").value,
//             "candidateSlot"
//         );
//     } catch (error) {
//         showMessage(error.message);
//     }
// });

// $("examFilter").addEventListener("change", async () => {
//     $("slotFilter").innerHTML = `<option value="">All Slots</option>`;
//     $("slotFilter").disabled = true;

//     try {
//         await loadSlots(
//             $("examFilter").value,
//             "slotFilter"
//         );
//     } catch (error) {
//         showMessage(error.message);
//     }
// });

// $("applyFilters").addEventListener("click", loadCandidates);

// $("resetFilters").addEventListener("click", async () => {
//     $("examFilter").value = "";
//     $("slotFilter").innerHTML = `<option value="">All Slots</option>`;
//     $("slotFilter").disabled = true;
//     $("venueFilter").value = "";
//     $("candidateSearch").value = "";
//     document.getElementById("candidateAge").value = "";
//     document.getElementById("candidateGender").value = "";

//     await loadCandidates();
// });

// $("candidateSearch").addEventListener("input", renderCandidates);

// $("candidateTableBody").addEventListener("click", event => {
//     const button = event.target.closest("button[data-action]");

//     if (!button) return;

//     const { action, id } = button.dataset;

//     if (action === "edit") {
//         openEditModal(id);
//     }

//     if (action === "delete") {
//         deleteCandidate(id);
//     }
// });


// // ------------------------------
// // Initial page load
// // ------------------------------

// async function initCandidatesPage() {
//     try {
//         await loadMasterData();
//         await loadCandidates();

//     } catch (error) {
//         showMessage(error.message);
//     }
// }

// initCandidatesPage();


const CANDIDATE_API = "/api/candidates/";
const EXAM_API = "/api/exams/";
const SLOT_API = "/api/exam-slots/";
const VENUE_API = "/api/venues/";

const $ = id => document.getElementById(id);

let candidates = [];
let exams = [];
let venues = [];
let allSlots = [];
let pendingDeleteCandidateId = null;

const candidateModal = new bootstrap.Modal($("candidateModal"));
const bulkModal = new bootstrap.Modal($("bulkUploadModal"));
const deleteCandidateModal = new bootstrap.Modal($("deleteCandidateModal"));

// ------------------------------
// Common helpers
// ------------------------------

function getCookie(name) {
    const cookie = document.cookie
        .split("; ")
        .find(row => row.startsWith(`${name}=`));

    return cookie ? decodeURIComponent(cookie.split("=")[1]) : "";
}

function escapeHTML(value) {
    const div = document.createElement("div");
    div.textContent = value ?? "";
    return div.innerHTML;
}

function getId(value) {
    if (value && typeof value === "object") {
        return String(value.id ?? "");
    }
    return String(value ?? "");
}

function getList(data) {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.results)) return data.results;
    return [];
}

function getErrorMessage(data) {
    if (typeof data === "string") return data;

    if (Array.isArray(data)) {
        return data.map(getErrorMessage).join(" ");
    }

    if (data && typeof data === "object") {
        return Object.entries(data)
            .map(([key, value]) => {
                const message = typeof value === "object"
                    ? getErrorMessage(value)
                    : String(value);

                return `${key}: ${message}`;
            })
            .join(" | ");
    }

    return "Something went wrong.";
}

async function apiRequest(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = { ...options.headers };

    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
        headers["X-CSRFToken"] = getCookie("csrftoken");
    }

    const response = await fetch(url, {
        credentials: "same-origin",
        ...options,
        method,
        headers
    });

    const responseText = await response.text();
    let data = {};

    if (responseText) {
        try {
            data = JSON.parse(responseText);
        } catch {
            data = { detail: responseText };
        }
    }

    if (!response.ok) {
        throw new Error(getErrorMessage(data));
    }

    return data;
}

// ------------------------------
// Toast notifications
// ------------------------------

function showMessage(message, type = "error") {
    const container = $("candidateToastContainer");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `candidate-toast ${type}`;

    const icon = type === "success"
        ? "bi-check-circle-fill"
        : "bi-exclamation-circle-fill";

    const title = type === "success"
        ? "Success"
        : "Something went wrong";

    const content = document.createElement("div");
    content.className = "candidate-toast-content";

    const heading = document.createElement("strong");
    heading.textContent = title;

    const description = document.createElement("p");
    description.textContent = message;

    content.append(heading, description);

    const iconElement = document.createElement("i");
    iconElement.className = `bi ${icon} candidate-toast-icon`;

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "candidate-toast-close";
    closeButton.innerHTML = "&times;";
    closeButton.setAttribute("aria-label", "Close notification");

    const removeToast = () => toast.remove();

    closeButton.addEventListener("click", removeToast);

    toast.append(iconElement, content, closeButton);
    container.appendChild(toast);

    setTimeout(removeToast, 4500);
}

// Do not clear active toast notifications when refreshing the table.
function clearMessage() {}

// ------------------------------
// Display helpers
// ------------------------------

function getExamName(id) {
    return exams.find(item => String(item.id) === getId(id))?.exam_name || "-";
}

function getVenueName(id) {
    return venues.find(item => String(item.id) === getId(id))?.venue_name || "-";
}

function formatDate(value) {
    if (!value) return "-";

    const date = new Date(`${value}T00:00:00`);

    if (Number.isNaN(date.getTime())) return value;

    return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function formatTime(time) {
    if (!time) return "-";

    const [hours, minutes] = time.split(":");
    const date = new Date();

    date.setHours(Number(hours), Number(minutes), 0);

    return date.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    });
}

function getSlotDetails(id) {
    const slot = allSlots.find(item => String(item.id) === getId(id));

    if (!slot) {
        return {
            date: "-",
            session: "-",
            timing: "-"
        };
    }

    return {
        date: formatDate(slot.date),
        session: slot.slot_name || "-",
        timing: `${formatTime(slot.start_time)} - ${formatTime(slot.end_time)}`
    };
}

// ------------------------------
// Load master data
// ------------------------------

async function loadMasterData() {
    const [examData, venueData] = await Promise.all([
        apiRequest(EXAM_API),
        apiRequest(VENUE_API)
    ]);

    exams = getList(examData);
    venues = getList(venueData);

    const slotResponses = await Promise.all(
        exams.map(exam =>
            apiRequest(`${SLOT_API}?exam_id=${encodeURIComponent(exam.id)}`)
        )
    );

    allSlots = slotResponses.flatMap(getList);

    populateExamDropdowns();
    populateVenueDropdowns();

    $("totalExams").textContent = exams.length;
    $("totalVenues").textContent = venues.length;
}

function populateExamDropdowns() {
    const dropdowns = [
        { element: $("examFilter"), label: "All Exams" },
        { element: $("candidateExam"), label: "Select Exam" }
    ];

    dropdowns.forEach(({ element, label }) => {
        element.innerHTML = "";
        element.add(new Option(label, ""));

        exams.forEach(exam => {
            element.add(new Option(exam.exam_name, exam.id));
        });
    });
}

function populateVenueDropdowns() {
    const dropdowns = [
        { element: $("venueFilter"), label: "All Venues" },
        { element: $("candidateVenue"), label: "Select Venue" }
    ];

    dropdowns.forEach(({ element, label }) => {
        element.innerHTML = "";
        element.add(new Option(label, ""));

        venues.forEach(venue => {
            element.add(new Option(venue.venue_name, venue.id));
        });
    });
}

async function loadSlots(examId, targetId, selectedSlot = "") {
    const select = $(targetId);
    const isFilter = targetId === "slotFilter";

    select.innerHTML = "";
    select.add(new Option(
        isFilter ? "All Slots" : "Select Slot",
        ""
    ));

    select.disabled = true;

    if (!examId) return;

    const data = await apiRequest(
        `${SLOT_API}?exam_id=${encodeURIComponent(examId)}`
    );

    const examSlots = getList(data);

    examSlots.forEach(slot => {
        const label = `${formatDate(slot.date)} - ${slot.slot_name} (${formatTime(slot.start_time)} - ${formatTime(slot.end_time)})`;
        select.add(new Option(label, slot.id));
    });

    select.disabled = false;

    if (selectedSlot) {
        select.value = String(selectedSlot);
    }
}

// ------------------------------
// Candidate listing
// ------------------------------

async function loadCandidates() {
    $("candidateTableBody").innerHTML = `
        <tr>
            <td colspan="8" class="candidate-empty">Loading candidates...</td>
        </tr>
    `;

    try {
        const params = new URLSearchParams();

        const examId = $("examFilter").value;
        const slotId = $("slotFilter").value;
        const venueId = $("venueFilter").value;

        if (examId) params.set("exam_id", examId);
        if (slotId) params.set("slot_id", slotId);
        if (venueId) params.set("venue_id", venueId);

        const query = params.toString();

        const data = await apiRequest(
            CANDIDATE_API + (query ? `?${query}` : "")
        );

        candidates = getList(data);

        $("totalCandidates").textContent = candidates.length;

        renderCandidates();

    } catch (error) {
        $("candidateTableBody").innerHTML = `
            <tr>
                <td colspan="8" class="candidate-empty">
                    ${escapeHTML(error.message)}
                </td>
            </tr>
        `;

        showMessage(error.message);
    }
}

function renderCandidates() {
    const search = $("candidateSearch").value.toLowerCase().trim();

    const filtered = candidates.filter(candidate => {
        const slot = getSlotDetails(candidate.slot);

        const searchableText = [
            candidate.name,
            candidate.register_number,
            candidate.post,
            candidate.age,
            candidate.gender,
            getExamName(candidate.exam),
            getVenueName(candidate.venue),
            slot.date,
            slot.session
        ].join(" ").toLowerCase();

        return searchableText.includes(search);
    });

    $("candidateCount").textContent = `${filtered.length} candidates`;
    $("searchCount").textContent = `${filtered.length} records`;

    const tbody = $("candidateTableBody");
    tbody.innerHTML = "";

    if (!filtered.length) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="candidate-empty">
                    <i class="bi bi-people fs-4 d-block mb-2"></i>
                    No candidates found.
                </td>
            </tr>
        `;
        return;
    }

    filtered.forEach((candidate, index) => {
        const photo = candidate.photo
            ? `<img class="candidate-avatar"
                    src="${escapeHTML(candidate.photo)}"
                    alt="Candidate photo">`
            : `<div class="candidate-avatar d-flex align-items-center justify-content-center">
                    <i class="bi bi-person text-secondary"></i>
               </div>`;

        const slot = getSlotDetails(candidate.slot);

        const row = document.createElement("tr");

        row.innerHTML = `
            <td>${index + 1}</td>
            <td>
                <div class="candidate-person">
                    ${photo}
                    <strong>${escapeHTML(candidate.name || "-")}</strong>
                </div>
            </td>
            <td class="candidate-register">
                ${escapeHTML(candidate.register_number || "-")}
            </td>
            <td>${escapeHTML(getExamName(candidate.exam))}</td>
            <td>${escapeHTML(candidate.post || "-")}</td>
            <td>${escapeHTML(getVenueName(candidate.venue))}</td>
            <td>
                <div>${escapeHTML(slot.date)}</div>
                <small class="text-muted">
                    ${escapeHTML(slot.session)} · ${escapeHTML(slot.timing)}
                </small>
            </td>
            <td class="text-end">
                <button type="button"
                        class="candidate-action edit"
                        title="Edit"
                        data-action="edit"
                        data-id="${candidate.id}">
                    <i class="bi bi-pencil"></i>
                </button>
                <button type="button"
                        class="candidate-action delete"
                        title="Delete"
                        data-action="delete"
                        data-id="${candidate.id}">
                    <i class="bi bi-trash"></i>
                </button>
            </td>
        `;

        tbody.appendChild(row);
    });
}

// ------------------------------
// Add / Edit candidate
// ------------------------------

function clearFormErrors() {
    document.querySelectorAll(".candidate-field-error").forEach(element => {
        element.textContent = "";
    });
}

function resetCandidateForm() {
    $("candidateForm").reset();

    $("candidateId").value = "";
    $("candidateModalTitle").textContent = "New Candidate";

    $("saveCandidateBtn").innerHTML =
        `<i class="bi bi-check-lg"></i> Save Candidate`;

    $("candidateSlot").innerHTML =
        `<option value="">Select Exam First</option>`;

    $("candidateSlot").disabled = true;
    $("currentPhoto").innerHTML = "";

    clearFormErrors();
}

function openAddModal() {
    resetCandidateForm();
    candidateModal.show();
}

async function openEditModal(id) {
    const candidate = candidates.find(
        item => String(item.id) === String(id)
    );

    if (!candidate) return;

    resetCandidateForm();

    $("candidateId").value = candidate.id;
    $("candidateModalTitle").textContent = "Edit Candidate";
    $("saveCandidateBtn").innerHTML =
        `<i class="bi bi-check-lg"></i> Update Candidate`;

    $("candidateExam").value = getId(candidate.exam);
    $("candidateRegister").value = candidate.register_number || "";
    $("candidateName").value = candidate.name || "";
    $("candidatePost").value = candidate.post || "";
    $("candidateVenue").value = getId(candidate.venue);
    $("candidateAge").value = candidate.age ?? "";
    $("candidateGender").value = candidate.gender || "";

    try {
        await loadSlots(
            $("candidateExam").value,
            "candidateSlot",
            getId(candidate.slot)
        );

        if (candidate.photo) {
            $("currentPhoto").innerHTML = `
                <span>Current photo:</span>
                <img src="${escapeHTML(candidate.photo)}" alt="Current photo">
            `;
        }

        candidateModal.show();

    } catch (error) {
        showMessage(error.message);
    }
}

function displayFormErrors(errorMessage) {
    clearFormErrors();

    const mappings = {
        exam: "candidateExamError",
        slot: "candidateSlotError",
        venue: "candidateVenueError",
        register_number: "candidateRegisterError",
        name: "candidateNameError",
        age: "candidateAgeError",
        gender: "candidateGenderError",
        post: "candidatePostError"
    };

    let mapped = false;

    Object.entries(mappings).forEach(([field, elementId]) => {
        const regex = new RegExp(`${field}:\\s*([^|]+)`, "i");
        const match = errorMessage.match(regex);

        if (match && $(elementId)) {
            $(elementId).textContent = match[1].trim();
            mapped = true;
        }
    });

    if (!mapped) showMessage(errorMessage);
}

async function saveCandidate(event) {
    event.preventDefault();

    clearFormErrors();

    const id = $("candidateId").value;
    const formData = new FormData();

    formData.append("exam", $("candidateExam").value);
    formData.append("slot", $("candidateSlot").value);
    formData.append("venue", $("candidateVenue").value);
    formData.append("register_number", $("candidateRegister").value.trim());
    formData.append("name", $("candidateName").value.trim());
    formData.append("age", $("candidateAge").value);
    formData.append("gender", $("candidateGender").value.trim());
    formData.append("post", $("candidatePost").value.trim());

    const photo = $("candidatePhoto").files[0];

    if (photo) {
        formData.append("photo", photo);
    }

    const button = $("saveCandidateBtn");
    const originalLabel = id ? "Update Candidate" : "Save Candidate";

    button.disabled = true;
    button.textContent = "Saving...";

    try {
        await apiRequest(
            id ? `${CANDIDATE_API}${id}/` : CANDIDATE_API,
            {
                method: id ? "PATCH" : "POST",
                body: formData
            }
        );

        candidateModal.hide();
        await loadCandidates();

        showMessage(
            id ? "Candidate updated successfully." : "Candidate added successfully.",
            "success"
        );

    } catch (error) {
        displayFormErrors(error.message);

    } finally {
        button.disabled = false;
        button.innerHTML = `<i class="bi bi-check-lg"></i> ${originalLabel}`;
    }
}

// ------------------------------
// Delete candidate
// ------------------------------

function deleteCandidate(id) {
    const candidate = candidates.find(
        item => String(item.id) === String(id)
    );

    if (!candidate) return;

    pendingDeleteCandidateId = id;

    $("deleteCandidateName").textContent =
        candidate.name || "this candidate";

    const button = $("confirmDeleteCandidateBtn");
    button.disabled = false;
    button.innerHTML = `<i class="bi bi-trash3"></i> Delete Candidate`;

    deleteCandidateModal.show();
}

async function confirmDeleteCandidate() {
    if (!pendingDeleteCandidateId) return;

    const id = pendingDeleteCandidateId;
    const button = $("confirmDeleteCandidateBtn");

    button.disabled = true;
    button.textContent = "Deleting...";

    try {
        await apiRequest(`${CANDIDATE_API}${id}/`, {
            method: "DELETE"
        });

        deleteCandidateModal.hide();
        pendingDeleteCandidateId = null;

        await loadCandidates();

        showMessage("Candidate deleted successfully.", "success");

    } catch (error) {
        showMessage(error.message);

    } finally {
        button.disabled = false;
        button.innerHTML = `<i class="bi bi-trash3"></i> Delete Candidate`;
    }
}

// Clear the pending ID when the user closes the confirmation modal.
$("deleteCandidateModal").addEventListener("hidden.bs.modal", () => {
    pendingDeleteCandidateId = null;
});

// ------------------------------
// Excel template download
// ------------------------------

function downloadExcelTemplate() {
    const rows = [
        [
            "exam_id",
            "slot_id",
            "venue_id",
            "register_number",
            "name",
            "age",
            "gender",
            "post"
        ],
        [1, 1, 1, "REG000001", "Ravi Kumar", 25, "Male", "Assistant"],
        [1, 1, 1, "REG000002", "Arun Kumar", 26, "Male", "Assistant"]
    ];

    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(workbook, worksheet, "Candidates");

    XLSX.writeFile(workbook, "candidate_upload_template.xlsx");
}

// ------------------------------
// Excel parser and validation
// ------------------------------

function parseExcel(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = event => {
            try {
                const workbook = XLSX.read(event.target.result, {
                    type: "array"
                });

                const sheetName = workbook.SheetNames[0];

                if (!sheetName) {
                    throw new Error("Excel file has no worksheet.");
                }

                const worksheet = workbook.Sheets[sheetName];

                const rawRows = XLSX.utils.sheet_to_json(worksheet, {
                    defval: "",
                    raw: false
                });

                if (!rawRows.length) {
                    throw new Error("Excel file has no candidate records.");
                }

                const rows = rawRows.map((raw, index) => {
                    const record = {};

                    Object.entries(raw).forEach(([key, value]) => {
                        record[String(key).trim().toLowerCase()] =
                            String(value ?? "").trim();
                    });

                    record.excelRowNumber = index + 2;
                    return record;
                });

                const requiredHeaders = [
                    "exam_id",
                    "slot_id",
                    "venue_id",
                    "register_number",
                    "name",
                    "age",
                    "gender",
                    "post"
                ];

                const headers = Object.keys(rows[0]);

                const missingHeaders = requiredHeaders.filter(
                    header => !headers.includes(header)
                );

                if (missingHeaders.length) {
                    throw new Error(
                        `Missing Excel columns: ${missingHeaders.join(", ")}`
                    );
                }

                resolve(rows);

            } catch (error) {
                reject(error);
            }
        };

        reader.onerror = () => reject(
            new Error("Unable to read the Excel file.")
        );

        reader.readAsArrayBuffer(file);
    });
}

// ------------------------------
// Bulk upload
// ------------------------------

async function uploadBulkCandidates() {
    const file = $("bulkCandidateFile").files[0];

    if (!file) {
        showBulkResult("Please select an Excel file.", "danger");
        return;
    }

    if (!/\.(xlsx|xls)$/i.test(file.name)) {
        showBulkResult("Please select a valid Excel file (.xlsx or .xls).", "danger");
        return;
    }

    const button = $("bulkUploadBtn");
    const result = $("bulkUploadResult");

    button.disabled = true;
    button.textContent = "Uploading...";

    result.style.display = "none";
    $("bulkUploadProgress").style.display = "block";
    $("bulkProgressBar").style.width = "0%";
    $("bulkProgressText").textContent = "0%";

    try {
        const rows = await parseExcel(file);

        let successCount = 0;
        let failedCount = 0;
        const errors = [];

        for (let index = 0; index < rows.length; index++) {
            const row = rows[index];

            try {
                const requiredFields = [
                    "exam_id",
                    "slot_id",
                    "venue_id",
                    "register_number",
                    "name",
                    "age",
                    "gender",
                    "post"
                ];

                const missing = requiredFields.filter(
                    field => !String(row[field] ?? "").trim()
                );

                if (missing.length) {
                    throw new Error(
                        `Missing values: ${missing.join(", ")}`
                    );
                }

                const examId = Number(row.exam_id);
                const slotId = Number(row.slot_id);
                const venueId = Number(row.venue_id);
                const age = Number(row.age);

                if (
                    !Number.isInteger(examId) ||
                    !Number.isInteger(slotId) ||
                    !Number.isInteger(venueId) ||
                    examId <= 0 ||
                    slotId <= 0 ||
                    venueId <= 0
                ) {
                    throw new Error(
                        "Exam ID, Slot ID and Venue ID must be valid positive numbers."
                    );
                }

                if (!Number.isInteger(age) || age < 1 || age > 100) {
                    throw new Error("Age must be a number between 1 and 100.");
                }

                const payload = {
                    exam: examId,
                    slot: slotId,
                    venue: venueId,
                    register_number: row.register_number.trim(),
                    name: row.name.trim(),
                    age,
                    gender: row.gender.trim(),
                    post: row.post.trim()
                };

                await apiRequest(CANDIDATE_API, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(payload)
                });

                successCount++;

            } catch (error) {
                failedCount++;

                errors.push({
                    row: row.excelRowNumber,
                    message: error.message
                });
            }

            const percentage = Math.round(
                ((index + 1) / rows.length) * 100
            );

            $("bulkProgressBar").style.width = `${percentage}%`;
            $("bulkProgressText").textContent = `${percentage}%`;
        }

        showBulkSummary(rows.length, successCount, failedCount, errors);

        await loadCandidates();

    } catch (error) {
        showBulkResult(error.message, "danger");

    } finally {
        button.disabled = false;
        button.innerHTML = `<i class="bi bi-upload"></i> Upload Candidates`;
    }
}

function showBulkResult(message, type) {
    const result = $("bulkUploadResult");

    result.className = `mt-3 alert alert-${type}`;
    result.textContent = message;
    result.style.display = "block";
}

function showBulkSummary(total, success, failed, errors) {
    const result = $("bulkUploadResult");

    result.style.display = "block";
    result.className = failed
        ? "mt-3 alert alert-warning"
        : "mt-3 alert alert-success";

    result.innerHTML = `
        <strong>Bulk upload completed</strong>
        <div class="mt-2">Total records: ${total}</div>
        <div class="text-success">Successful: ${success}</div>
        <div class="text-danger">Failed: ${failed}</div>
        ${
            errors.length
                ? `
                    <hr>
                    <strong>Failed rows</strong>
                    <ul class="mt-2 mb-0">
                        ${errors.slice(0, 10).map(error => `
                            <li>
                                Excel row ${error.row}: ${escapeHTML(error.message)}
                            </li>
                        `).join("")}
                    </ul>
                    ${
                        errors.length > 10
                            ? `<small>And ${errors.length - 10} more errors.</small>`
                            : ""
                    }
                `
                : ""
        }
    `;
}

// ------------------------------
// Event listeners
// ------------------------------

$("addCandidateBtn").addEventListener("click", openAddModal);

$("openBulkUploadBtn").addEventListener("click", () => {
    $("bulkCandidateFile").value = "";
    $("bulkUploadResult").style.display = "none";
    $("bulkUploadProgress").style.display = "none";
    bulkModal.show();
});

$("candidateForm").addEventListener("submit", saveCandidate);

$("bulkUploadBtn").addEventListener("click", uploadBulkCandidates);

$("downloadExcelTemplate").addEventListener("click", downloadExcelTemplate);

$("confirmDeleteCandidateBtn").addEventListener(
    "click",
    confirmDeleteCandidate
);

$("candidateExam").addEventListener("change", async () => {
    clearFormErrors();

    try {
        await loadSlots($("candidateExam").value, "candidateSlot");
    } catch (error) {
        showMessage(error.message);
    }
});

$("examFilter").addEventListener("change", async () => {
    $("slotFilter").innerHTML = `<option value="">All Slots</option>`;
    $("slotFilter").disabled = true;

    try {
        await loadSlots($("examFilter").value, "slotFilter");
    } catch (error) {
        showMessage(error.message);
    }
});

$("applyFilters").addEventListener("click", loadCandidates);

$("resetFilters").addEventListener("click", async () => {
    $("examFilter").value = "";
    $("slotFilter").innerHTML = `<option value="">All Slots</option>`;
    $("slotFilter").disabled = true;
    $("venueFilter").value = "";
    $("candidateSearch").value = "";

    await loadCandidates();
});

$("candidateSearch").addEventListener("input", renderCandidates);

$("candidateTableBody").addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const { action, id } = button.dataset;

    if (action === "edit") openEditModal(id);
    if (action === "delete") deleteCandidate(id);
});

// ------------------------------
// Initial page load
// ------------------------------

async function initCandidatesPage() {
    try {
        await loadMasterData();
        await loadCandidates();
    } catch (error) {
        showMessage(error.message);
    }
}

initCandidatesPage();
