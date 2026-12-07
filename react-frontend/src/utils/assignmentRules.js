// Invigilator assignment clash rules (ported from static/js/assignment_rules.js).
import { sameId } from "./format";

const hhmm = t => String(t || "").slice(0, 5);

/*
 * Can the invigilator be mapped to (slotId, venueId)?
 * Returns null when free, otherwise { kind, assignment, message }:
 *   "exists"   – same invigilator+venue+slot already mapped (active)
 *   "inactive" – same combination exists but is inactive (will be re-activated)
 *   "busy"     – mapped to another venue for the same slot
 *   "overlap"  – mapped to an overlapping slot on the same date
 */
export function findConflict({ assignments, slots, venues, invigilatorId, slotId, venueId, excludeId = null }) {
    const slot = slots.find(s => sameId(s.id, slotId));
    if (!slot) return null;

    const mine = assignments.filter(a => sameId(a.invigilator, invigilatorId) && !sameId(a.id, excludeId));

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
        if (other && other.date === slot.date &&
            hhmm(slot.start_time) < hhmm(other.end_time) && hhmm(slot.end_time) > hhmm(other.start_time)) {
            return { kind: "overlap", assignment: a, message: `Overlaps ${other.slot_name} at ${venueName(a.venue)}` };
        }
    }
    return null;
}
