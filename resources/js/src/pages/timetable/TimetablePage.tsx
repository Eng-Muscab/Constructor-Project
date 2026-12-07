import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { settle } from "../../lib/remote";
import Icon from "../../components/Icon";
import Modal from "../../components/Modal";
import PageHead from "../../components/PageHead";
import SearchSelect from "../../components/SearchSelect";
import DataTable from "../../components/DataTable";
import { ExportFormat } from "../../lib/spreadsheet";
import { ACADEMIC_YEAR, collectionApi, DAYS, PERIODS, planTimetable, Slot, SUBJECT_ROOMS, useCollection, useSubjects } from "../../lib/schoolData";
import { PATHS } from "../../lib/entityConfigs/groups";
import { findConflicts, Mode, slotWarnings, teachable } from "./helpers";
import { buildWorkload, workloadColumns } from "./workload";
import { exportAllClassTimetables, exportTimetableView } from "./exports";
import TimetableGrid from "./TimetableGrid";
import SlotEditorModal from "./SlotEditorModal";
import TimetableImportModal from "./TimetableImportModal";
import { SettingsTabs } from "../settings/settingsKit";
import { usePermission } from "../../hooks/usePermission";
import { useSelector } from "react-redux";
import type { IRootState } from "../../store";
import { toast } from "sonner";

const TABS: { id: Mode; label: string }[] = [
    { id: "class", label: "Class Timetable" }, { id: "teacher", label: "Teacher Timetable" },
    { id: "master", label: "Daily Master View" }, { id: "workload", label: "Teacher Workload" },
];

export default function Timetable() {
    const { pathname } = useLocation();
    return <TimetablePage key={pathname} pathname={pathname}/>;
}

function TimetablePage({ pathname }: { pathname: string }) {
    const [slots] = useCollection("timetable");
    const [academicYearRows] = useCollection("academicYears");
    const [classes] = useCollection("classes");
    const [teachers] = useCollection("teachers");
    const [teacherClasses] = useCollection("subjectClasses");
    const [subjectRows] = useCollection("subjects");
    const [terms] = useCollection("terms");
    const [shiftRows] = useCollection("shifts");
    const [periodRows] = useCollection("periods");
    const subjects = useSubjects();
    const api = collectionApi("timetable");
    const user = useSelector((state: IRootState) => state.auth.user);
    const linkedTeacher = teachers.find(person => String(person.userId || "") === String(user?.id || ""));
    const { hasPermission } = usePermission();
    const isTeacherUser = !!user?.roles?.some(role => role.name.toLowerCase() === "teacher") && !!linkedTeacher;
    const canCreate = hasPermission("create timetable");
    const canEdit = hasPermission("edit timetable");
    const canDelete = hasPermission("delete timetable");
    const academicYear = String(academicYearRows.find(y => y.isCurrent === "Yes")?.id || ACADEMIC_YEAR);
    const currentTerm = terms.find(term => term.academicYear === academicYear && term.isCurrent === "Yes");
    const currentTermId = String(currentTerm?.id || "");
    const activeClasses = classes.filter(c => c.status === "Active");
    const activeTeachers = teachers.filter(t => t.status === "Active" && (!isTeacherUser || t.id === linkedTeacher?.id));
    const [mode, setMode] = useState<Mode>(pathname.includes("teacher") ? "teacher" : "class");
    const [shift, setShift] = useState("");
    const [classId, setClassId] = useState("");
    const [teacherId, setTeacherId] = useState(linkedTeacher?.id || "");
    const [day, setDay] = useState("");
    const [search, setSearch] = useState("");
    const [form, setForm] = useState<Slot | null>(null);
    const [isNew, setIsNew] = useState(true);
    const [formBase, setFormBase] = useState("");
    const [importOpen, setImportOpen] = useState(false);
    const [regenerate, setRegenerate] = useState(false);
    const [clearOpen, setClearOpen] = useState(false);

    useEffect(() => {
        if (isTeacherUser && linkedTeacher?.id && teacherId !== linkedTeacher.id) setTeacherId(linkedTeacher.id);
    }, [isTeacherUser, linkedTeacher?.id, teacherId]);

    const className = (id: string) => classes.find(c => c.id === id)?.name || id;
    const teacher = (id: string) => teachers.find(t => t.id === id);
    const [roomRows] = useCollection("rooms");
    const rooms = useMemo(() => roomRows.filter(r => r.status !== "Inactive").map(r => String(r.name)), [roomRows]);
    const yearSlots = slots.filter(s => (!academicYear || s.academicYear === academicYear) && (!currentTermId || s.term === currentTermId));
    const activeShifts = shiftRows.filter(item => item.status !== "Inactive");
    const teacherClassIds = new Set(teacherClasses
        .filter(item => item.academicYear === academicYear && item.status !== "Inactive" && item.teacherId === linkedTeacher?.id)
        .map(item => item.classId));
    const teacherShifts = [...new Set(activeClasses
        .filter(item => teacherClassIds.has(item.id))
        .map(item => item.shift)
        .filter((value): value is string => !!value))];
    useEffect(() => {
        if (!isTeacherUser || teacherShifts.length !== 1 || shift === teacherShifts[0]) return;
        setShift(teacherShifts[0]);
    }, [isTeacherUser, shift, teacherShifts.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
    const classesInShift = activeClasses.filter(item => !shift || item.shift === shift);
    const searchText = search.trim().toLowerCase();
    const matchingClasses = classesInShift.filter(c => {
        if (!searchText) return true;
        if (`${c.name} ${c.id} ${c.level || ""} ${c.section || ""}`.toLowerCase().includes(searchText)) return true;
        if (mode !== "master") return false;
        return yearSlots.some(slot => slot.classId === c.id && slot.day === day
            && `${slot.subject} ${teacher(slot.teacherId)?.name || ""} ${slot.room || ""}`.toLowerCase().includes(searchText));
    });
    const classOptions = classesInShift.filter(c => c.id === classId || matchingClasses.some(match => match.id === c.id));
    const matchingTeachers = activeTeachers.filter(t => !searchText
        || `${t.name} ${t.id} ${t.subject || ""}`.toLowerCase().includes(searchText));
    const teacherOptions = activeTeachers.filter(t => t.id === teacherId || matchingTeachers.some(match => match.id === t.id));
    const masterClasses = matchingClasses.filter(item => !classId || item.id === classId);
    const shown = mode === "teacher"
        ? yearSlots.filter(s => s.teacherId === teacherId && (!shift || classes.find(item => item.id === s.classId)?.shift === shift))
        : yearSlots.filter(s => s.classId === classId);
    const conflicts = form ? findConflicts(form, slots, classes, teachers, teacherClasses) : [];
    const warnings = slotWarnings(form, slots, teacher);

    const openSlot = (slot?: Slot, preset?: Partial<Slot>) => {
        setIsNew(!slot);
        const next: Slot = slot ? { ...slot } : {
            id: "",
            academicYear,
            term: currentTermId,
            classId: "",
            day: "",
            period: -1,
            subject: "",
            teacherId: "",
            room: "",
            startTime: "",
            endTime: "",
            type: "lesson",
            ...preset,
        };
        // A grid-cell + Add supplies its day/period as a preset, so populate the
        // same read-only times that the Period dropdown change handler provides.
        if (next.period >= 0 && (!next.startTime || !next.endTime)) {
            const [startTime = "", endTime = ""] = String(PERIODS[next.period]?.time || "").match(/\d{1,2}:\d{2}/g) || [];
            next.startTime = startTime;
            next.endTime = endTime;
        }
        if (!slot && next.classId && !next.room) {
            next.room = classes.find(item => item.id === next.classId)?.room || "";
        }
        setForm(next);
        setFormBase(JSON.stringify(next));
    };
    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!form || !form.classId || !form.day || form.period < 0 || !form.subject || !form.teacherId || conflicts.length) return;
        const preferredRoom = SUBJECT_ROOMS[form.subject];
        const slot = {
            ...form,
            room: form.room || (preferredRoom && rooms.includes(preferredRoom) ? preferredRoom : "") || classes.find(c => c.id === form.classId)?.room || "",
            id: form.id || `${form.classId}-${form.day}-${form.period}-${Date.now().toString(36)}`,
        };
        if (!await settle(isNew ? api.add(slot) : api.update(slot), isNew ? "Period added — no conflicts found" : "Period updated")) return;
        setForm(null);
    };
    const remove = async () => {
        if (!form) return;
        if (await settle(api.remove(form.id), "Period removed")) setForm(null);
    };
    const currentAssignments = useMemo(
        () => teacherClasses.filter(item => item.status !== "Inactive" && item.academicYear === academicYear),
        [teacherClasses, academicYear],
    );
    const generationPlan = useMemo(
        () => planTimetable(classes, teachers, subjectRows, currentAssignments, { academicYear, term: currentTermId, rooms }),
        [classes, teachers, subjectRows, currentAssignments, academicYear, currentTermId, rooms, periodRows],
    );
    const generationBlockers = useMemo(() => {
        const list: { label: string; linkLabel?: string; path?: string }[] = [];
        if (!academicYear) list.push({ label: "No current academic year is configured.", linkLabel: "Open Academic Years", path: PATHS.academicYears });
        if (!currentTermId) list.push({ label: `No current term is configured for ${academicYear || "this year"}.`, linkLabel: "Open Terms", path: PATHS.terms });
        if (!teachable.length) list.push({ label: "No active lesson periods are configured.", linkLabel: "Open Periods", path: PATHS.periods });
        if (!activeClasses.length) list.push({ label: "No active classes are configured.", linkLabel: "Open Classes", path: PATHS.classes });
        if (!currentAssignments.length) {
            list.push({ label: `No Teacher Classes are assigned for ${academicYear || "the current year"}.`, linkLabel: "Open Teacher Classes", path: PATHS.teacherClasses });
        } else if (!generationPlan.slots.length) {
            list.push({ label: "0 periods could be scheduled from current Teacher Classes. Check that each class has active periods for its shift and assigned teachers are active.", linkLabel: "Open Teacher Classes", path: PATHS.teacherClasses });
        }
        return list;
    }, [academicYear, currentTermId, activeClasses.length, currentAssignments.length, generationPlan.slots.length, periodRows]);
    const generate = async () => {
        if (generationBlockers.length || !generationPlan.slots.length) {
            toast.error(generationBlockers[0]?.label || "Configure a current term and Teacher Classes before generating.");
            return;
        }
        const ok = await settle(api.replaceAll(generationPlan.slots), `Generated ${generationPlan.slots.length} periods with no conflicts`);
        if (!ok) return;
        setRegenerate(false);
        if (generationPlan.unplaced.length) {
            const skipped = generationPlan.unplaced.reduce((sum, item) => sum + item.missing, 0);
            const sample = generationPlan.unplaced[0];
            toast.warning(`${skipped} assigned period${skipped === 1 ? "" : "s"} could not fit (${sample.className} · ${sample.subject}: ${sample.reason}).`);
        }
        if (mode === "class" && (!shift || !classId)) {
            const firstClass = activeClasses.find(item => item.id === generationPlan.slots[0]?.classId);
            if (firstClass) {
                if (!shift && firstClass.shift) setShift(firstClass.shift);
                if (!classId) setClassId(firstClass.id);
            }
        }
    };
    const clearTimetable = async () => {
        if (await settle(api.replaceAll([]), "All timetable periods removed")) setClearOpen(false);
    };

    const workload = buildWorkload(activeTeachers, yearSlots, className);
    const exportView = (format: ExportFormat) => {
        if ((mode === "class" || (mode === "teacher" && (!isTeacherUser || teacherShifts.length > 1))) && !shift) {
            toast.error("Select a shift first");
            return;
        }
        if (mode === "class" && !classId) {
            toast.error("Select a class first");
            return;
        }
        if (mode === "teacher" && !teacherId) {
            toast.error("Select a teacher first");
            return;
        }
        if (mode === "master" && !shift) {
            toast.error("Select a shift first");
            return;
        }
        if (mode === "master" && !day) {
            toast.error("Select a day first");
            return;
        }
        void exportTimetableView(format, { academicYear, mode, slots: yearSlots, shown, activeClasses, shift, classId, teacherId, day, workload, className, teacher });
    };
    const assignedClassSubjects = [...new Set(teacherClasses
        .filter(item => item.status !== "Inactive" && item.academicYear === academicYear && item.classId === classId)
        .map(item => String(item.subject)))];
    const classSubjects = assignedClassSubjects.map(subject => ({ subject, count: yearSlots.filter(s => s.classId === classId && s.subject === subject).length }));
    const scheduled = shown.length;
    const selectedClassShift = activeClasses.find(item => item.id === classId)?.shift;
    const selectedShift = mode === "class" ? selectedClassShift : mode === "teacher" ? shift : "";
    const availablePeriods = mode === "class" || mode === "teacher"
        ? teachable.filter(period => !selectedShift || !period.shift || period.shift === selectedShift)
        : teachable;
    const capacity = DAYS.length * availablePeriods.length;

    return <div className="operations-page timetable-page">
        <PageHead title={mode === "class" ? "Class Timetable" : "Teacher Timetable"} description="Plan weekly lessons with automatic class, room and teacher conflict validation." onExport={exportView}>
            {mode !== "teacher" && canCreate && <button className="btn btn-secondary" onClick={() => setImportOpen(true)}><Icon name="upload" size={16}/> Import</button>}
            {mode !== "teacher" && canCreate && canDelete && <button className="btn btn-light" onClick={() => setRegenerate(true)}><Icon name="refresh" size={16}/> Auto Generate</button>}
            {mode !== "teacher" && canCreate && <button className="btn btn-primary" onClick={() => openSlot()}><Icon name="plus" size={16}/> Add Period</button>}
            {mode === "teacher" && !!teacherId && <button className="btn btn-secondary" onClick={() => exportView("print")}><Icon name="printer" size={16}/> Print Teacher Schedule</button>}
        </PageHead>
        {!isTeacherUser && (
            <SettingsTabs tabs={TABS} active={mode} onChange={next => { setMode(next); setSearch(""); setClassId(""); }}/>
        )}

        {mode === "workload" ? <>
            <DataTable rows={workload} columns={workloadColumns} title="Teacher Workload" selectable={false} initialSort={{ key: "periods", dir: "desc" }}/>
        </> : <>
            <section className="panel timetable-board">
                <div className="timetable-filter">
                    <div className="tt-selectors">
                        <label className="tt-search"><span className="sr-only">Search</span><Icon name="search" size={15}/><input
                            value={search}
                            onChange={event => setSearch(event.target.value)}
                            placeholder={mode === "teacher" ? "Search teachers" : mode === "master" ? "Search class, subject or teacher" : "Search classes"}
                        /></label>
                        {(mode === "class" || mode === "master" || (mode === "teacher" && (!isTeacherUser || teacherShifts.length > 1))) && <div className="field"><span>Shift</span><SearchSelect value={shift} onChange={v => { setShift(v); setClassId(""); }} choices={(isTeacherUser ? activeShifts.filter(item => teacherShifts.includes(String(item.name))) : activeShifts).map(item => ({ value: String(item.name), label: String(item.name) }))} placeholder="Select shift"/></div>}
                        {(mode === "class" || mode === "master") && <div className="field"><span>Class</span><SearchSelect value={classId} disabled={!shift} onChange={setClassId} choices={classOptions.map(c => ({ value: c.id, label: c.name }))} placeholder={mode === "master" ? "All classes" : "Select class"}/></div>}
                        {mode === "teacher" && !isTeacherUser && <div className="field"><span>Teacher</span><SearchSelect value={teacherId} onChange={setTeacherId} choices={teacherOptions.map(t => ({ value: t.id, label: `${t.name} · ${t.subject}` }))} placeholder="Select teacher"/></div>}
                        {mode === "master" && <label>Day<select value={day} onChange={e => setDay(e.target.value)}>
                            <option value="">Select day</option>
                            {DAYS.map(d => <option key={d}>{d}</option>)}
                        </select></label>}
                        <span>
                            Academic Year {academicYear} · {currentTerm?.name || "No current term configured"}
                            {mode !== "master" && <> · <b>{scheduled}</b> of {capacity} periods scheduled</>}
                        </span>
                        {mode === "class" && !!classId && <div className="chip-list timetable-coverage" aria-label="Weekly subject periods">
                            {classSubjects.map(item => <span key={item.subject} className={`chip ${item.count ? "" : "missing"}`}>
                                {item.subject}<b>{item.count}</b>
                            </span>)}
                            {canCreate && canEdit && canDelete && slots.length > 0 && <button className="btn btn-danger coverage-clear" onClick={() => setClearOpen(true)}>
                                <Icon name="trash" size={15}/> Clear Timetable
                            </button>}
                        </div>}
                    </div>
                    {mode === "master" && <div className="table-tools"><button onClick={() => exportAllClassTimetables(yearSlots, masterClasses, teacher)}>Matching classes (.xlsx)</button></div>}
                </div>
                <TimetableGrid
                    mode={mode}
                    slots={yearSlots}
                    shown={shown}
                    activeClasses={mode === "master" ? masterClasses : activeClasses}
                    classId={classId}
                    teacherId={teacherId}
                    shift={shift}
                    day={day}
                    className={className}
                    teacher={teacher}
                    openSlot={openSlot}
                    teacherShiftRequired={isTeacherUser && teacherShifts.length > 1}
                />
            </section>
            <div className="validation-key">
                <span><Icon name="check" size={12}/> Teacher conflicts</span>
                <span><Icon name="check" size={12}/> Classroom conflicts</span>
                <span><Icon name="check" size={12}/> Class conflicts</span>
                <span><Icon name="check" size={12}/> Weekly load limits</span>
            </div>
        </>}

        <SlotEditorModal
            form={form}
            setForm={setForm}
            isNew={isNew}
            formBase={formBase}
            conflicts={conflicts}
            warnings={warnings}
            onSave={save}
            onRemove={remove}
            canSave={isNew ? canCreate : canEdit}
            canDelete={canDelete}
            classes={classes}
            teachers={teachers}
            teacherClasses={teacherClasses}
            activeClasses={activeClasses}
            activeTeachers={activeTeachers}
            subjects={subjects}
            rooms={rooms}
        />

        <Modal
            variant="confirm"
            open={regenerate}
            onClose={() => setRegenerate(false)}
            title="Auto-generate timetable"
            subtitle="This replaces all current periods with a new conflict-free weekly timetable for every active class, based on subject quotas and teacher availability."
            footer={<>
                <button className="btn btn-cancel" onClick={() => setRegenerate(false)}>Cancel</button>
                <button className="btn btn-primary" disabled={generationBlockers.length > 0 || generationPlan.slots.length === 0} onClick={generate}>
                    Generate{generationPlan.slots.length > 0 && !generationBlockers.length ? ` (${generationPlan.slots.length})` : ""}
                </button>
            </>}
        >
            <div className="slot-checks" style={{ marginTop: 10 }}>
                {generationBlockers.map(item => (
                    <div key={item.label} className="conflict-alert" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                        <span><Icon name="alert" size={15}/> {item.label}</span>
                        {item.path && item.linkLabel && (
                            <Link className="btn btn-secondary compact" to={item.path} onClick={() => setRegenerate(false)}>
                                {item.linkLabel}
                            </Link>
                        )}
                    </div>
                ))}
                {!generationBlockers.length && (
                    <div className="conflict-ok">
                        <Icon name="check" size={15}/>
                        <span>
                            Ready to schedule <b>{generationPlan.slots.length}</b> of <b>{generationPlan.requestedPeriods}</b> periods
                            for <b>{academicYear}</b> · <b>{currentTerm?.name}</b> ({currentAssignments.length} teacher-class assignment{currentAssignments.length === 1 ? "" : "s"}).
                        </span>
                    </div>
                )}
                {!generationBlockers.length && generationPlan.unplaced.length > 0 && (
                    <div className="conflict-warn">
                        <Icon name="alert" size={15}/>
                        <span>
                            {generationPlan.unplaced.reduce((sum, item) => sum + item.missing, 0)} assigned period(s) cannot fit
                            (e.g. {generationPlan.unplaced[0].className} · {generationPlan.unplaced[0].subject}: {generationPlan.unplaced[0].reason}).
                        </span>
                    </div>
                )}
            </div>
        </Modal>

        <Modal
            variant="confirm"
            open={clearOpen}
            onClose={() => setClearOpen(false)}
            title="Clear timetable"
            subtitle="This removes every scheduled period from the current branch. You can use Auto Generate immediately afterward to build a new timetable."
            footer={<>
                <button className="btn btn-cancel" onClick={() => setClearOpen(false)}>Cancel</button>
                <button className="btn btn-danger" onClick={clearTimetable}><Icon name="trash" size={16}/> Clear All Periods</button>
            </>}
        ><></></Modal>

        <TimetableImportModal
            open={importOpen}
            onClose={() => setImportOpen(false)}
            slots={slots}
            classes={classes}
            teachers={teachers}
            activeClasses={activeClasses}
            activeTeachers={activeTeachers}
            subjects={subjects}
            rooms={rooms}
            api={api}
        />
    </div>;
}
