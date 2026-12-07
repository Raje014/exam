import { useMemo, useState } from "react";
import { sameId } from "../utils/format";

// State for a cascading Exam -> Date -> Slot filter. Changing a parent clears its children.
export default function useExamSlotFilter(exams, slots, initial = {}) {
    const [examId, setExamId] = useState(initial.examId || "");
    const [date, setDateValue] = useState(initial.date || "");
    const [slotId, setSlotId] = useState(initial.slotId || "");

    const exam = useMemo(() => exams.find(e => sameId(e.id, examId)), [exams, examId]);
    const examSlots = useMemo(() => slots.filter(s => sameId(s.exam, examId)), [slots, examId]);

    return {
        examId, date, slotId, exam, examSlots,
        setExam: id => { setExamId(id); setDateValue(""); setSlotId(""); },
        setDate: d => { setDateValue(d); setSlotId(""); },
        setSlot: setSlotId,
        reset: () => { setExamId(""); setDateValue(""); setSlotId(""); },
        // set all three at once (e.g. from a ?slot_id= link once the slots have loaded)
        apply: ({ examId: e = "", date: d = "", slotId: s = "" }) => { setExamId(e); setDateValue(d); setSlotId(s); },
        // true when the slot passes the current filter
        matchesSlot: slot => {
            if (examId && !sameId(slot?.exam, examId)) return false;
            if (date && slot?.date !== date) return false;
            if (slotId && !sameId(slot?.id, slotId)) return false;
            return true;
        }
    };
}
