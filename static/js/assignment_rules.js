/*
 * Shared invigilator-assignment helpers (labels + clash rules).
 * Used by invigilator.js (mapping tab) and invigilator_assignment.js.
 */
(function () {
    const { formatDate, formatTime, todayISO, slotDate, slotName } = window.Crud;

    function weekday(iso) {
        return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
    }

    // "04 Dec 2026 (Fri) · Forenoon (10:00 am – 12:30 pm)"
    function slotLabel(slot) {
        if (!slot) return "-";
        return `${formatDate(slotDate(slot))} (${weekday(slotDate(slot))}) · ${slotName(slot)} ` +
            `(${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`;
    }

    const sameId = (a, b) => String(a) === String(b);
    const hhmm = t => String(t || "").slice(0, 5);

    /*
     * Check whether invigilator can be mapped to (slotId, venueId).
     * Returns null when free, otherwise { kind, assignment, message }:
     *   kind "exists"   – same invigilator+venue+slot already mapped (active)
     *   kind "inactive" – same combination exists but is inactive (can be re-activated)
     *   kind "busy"     – mapped to another venue for the same slot
     *   kind "overlap"  – mapped to an overlapping slot on the same date
     */
    function findConflict({ assignments, slots, venues, invigilatorId, slotId, venueId, excludeId = null }) {
        const slot = slots.find(s => sameId(s.id, slotId));
        if (!slot) return null;

        const mine = assignments.filter(a =>
            sameId(a.invigilator, invigilatorId) && !sameId(a.id, excludeId));

        const exact = mine.find(a => sameId(a.slot, slotId) && sameId(a.venue, venueId));
        if (exact) {
            return exact.is_active
                ? { kind: "exists", assignment: exact, message: "Already mapped here" }
                : { kind: "inactive", assignment: exact, message: "Inactive mapping — will be re-activated" };
        }

        const venueName = id => venues.find(v => sameId(v.id, id))?.venue_name || "another venue";

        for (const a of mine.filter(item => item.is_active)) {
            if (sameId(a.slot, slotId)) {
                return { kind: "busy", assignment: a, message: `On duty at ${venueName(a.venue)} in this slot` };
            }
            const other = slots.find(s => sameId(s.id, a.slot));
            if (other && slotDate(other) === slotDate(slot) &&
                hhmm(slot.start_time) < hhmm(other.end_time) && hhmm(slot.end_time) > hhmm(other.start_time)) {
                return {
                    kind: "overlap",
                    assignment: a,
                    message: `Overlaps ${slotName(other)} at ${venueName(a.venue)}`
                };
            }
        }
        return null;
    }

    function isToday(slot) {
        return slot && slotDate(slot) === todayISO();
    }

    window.AssignRules = { slotLabel, weekday, findConflict, isToday, sameId };
})();
