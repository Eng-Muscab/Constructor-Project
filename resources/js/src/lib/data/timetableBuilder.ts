import { ACADEMIC_YEAR, DAYS, PERIODS, SUBJECT_ROOMS } from "./constants";
import { localIso } from "./format";
import type { GradeBand, Rec, SchoolClass, Slot, Teacher } from "./types";

/** The most recent school days (Saturday–Wednesday) up to and including `from`, newest first. */
export const recentSchoolDays = (count: number, from = new Date()) => {
    const days: string[] = [];
    const cursor = new Date(from);
    while (days.length < count) {
        const weekday = cursor.toLocaleDateString("en-US", { weekday: "long" });
        if (DAYS.includes(weekday)) days.push(localIso(cursor));
        cursor.setDate(cursor.getDate() - 1);
    }
    return days;
};

/** Default grading scale (Settings → Grading System → Restore Default). */
export const seedGrades = (): GradeBand[] => [
    { id: "A+", min: 90, max: 100, point: 4, remark: "Excellent" },
    { id: "A", min: 80, max: 89, point: 3.7, remark: "Very Good" },
    { id: "B", min: 70, max: 79, point: 3, remark: "Good" },
    { id: "C", min: 60, max: 69, point: 2.5, remark: "Satisfactory" },
    { id: "D", min: 50, max: 59, point: 2, remark: "Pass" },
    { id: "F", min: 0, max: 49, point: 0, remark: "Fail" },
];

export type TimetableBuildOptions = {
    academicYear?: string;
    term?: string;
    rooms?: string[];
};

export type TimetableUnplacedItem = {
    classId: string;
    className: string;
    subject: string;
    missing: number;
    reason: string;
};

export type TimetablePlanResult = {
    slots: Slot[];
    requestedPeriods: number;
    unplaced: TimetableUnplacedItem[];
};

const parsePeriodTimes = (timeRange: unknown): [string, string] => {
    const [startTime = "", endTime = ""] = String(timeRange || "").match(/\d{1,2}:\d{2}/g) || [];
    return [startTime, endTime];
};

/** Plans a conflict-free weekly timetable and reports any periods that could not be scheduled. */
export const planTimetable = (
    classes: SchoolClass[],
    teachers: Teacher[],
    subjects: Rec[] = [],
    assignments: Rec[] = [],
    options: TimetableBuildOptions = {},
): TimetablePlanResult => {
    const slots: Slot[] = [];
    const unplaced: TimetableUnplacedItem[] = [];
    const busy = new Set<string>();
    const load: Record<string, number> = {};
    const academicYear = options.academicYear || ACADEMIC_YEAR;
    const term = options.term || "";
    const configuredRooms = options.rooms ? new Set(options.rooms) : null;
    const teachable = PERIODS.map((p, i) => ({ ...p, i })).filter(p => !p.isBreak);
    const defaultQuota = Object.fromEntries(subjects.map(s => [String(s.name), Number(s.periods) || 3]));
    let requestedPeriods = 0;

    classes.filter(c => c.status === "Active").forEach((cls, ci) => {
        const classAssignments = assignments.filter(item => item.classId === cls.id && item.status !== "Inactive");
        if (!classAssignments.length) return;
        const names = [...new Set(classAssignments.map(item => String(item.subject)))];
        const remaining = Object.fromEntries(names.map(name => [name, classAssignments
            .filter(item => String(item.subject) === name)
            .reduce((total, item) => total + (Number(item.periods) || defaultQuota[name] || 3), 0)]));
        requestedPeriods += names.reduce((sum, name) => sum + remaining[name], 0);

        const subjectTeachers = (subject: string) => {
            const assignedIds = new Set(classAssignments.filter(item => String(item.subject) === subject).map(item => String(item.teacherId)));
            return teachers.filter(teacher => assignedIds.has(teacher.id) && teacher.status === "Active");
        };
        const classPeriods = teachable.filter(period => !period.shift || period.shift === cls.shift);

        const tryPlace = (maxPerDay: number) => {
            DAYS.forEach((day, di) => classPeriods.forEach((period, pi) => {
                if (slots.some(s => s.classId === cls.id && s.day === day && s.period === period.i)) return;
                const rotation = (name: string) => (names.indexOf(name) + ci + di + pi) % names.length;
                const order = [...names].sort((a, b) => remaining[b] - remaining[a] || rotation(a) - rotation(b));
                for (const subject of order) {
                    if (remaining[subject] <= 0) continue;
                    if (slots.filter(s => s.classId === cls.id && s.day === day && s.subject === subject).length >= maxPerDay) continue;
                    const optionList = subjectTeachers(subject);
                    // prefer a stable teacher per class, fall back to any free teacher of the subject
                    const teacher = [optionList[ci % Math.max(1, optionList.length)], ...optionList]
                        .find(t => t && !busy.has(`${day}|${period.i}|t|${t.id}`) && (load[t.id] || 0) < (t.maxPeriods || 28));
                    const labRoom = SUBJECT_ROOMS[subject];
                    const room = (labRoom && (!configuredRooms || configuredRooms.has(labRoom)) ? labRoom : cls.room) || "";
                    if (!teacher || (room && busy.has(`${day}|${period.i}|r|${room}`))) continue;
                    busy.add(`${day}|${period.i}|t|${teacher.id}`);
                    if (room) busy.add(`${day}|${period.i}|r|${room}`);
                    load[teacher.id] = (load[teacher.id] || 0) + 1;
                    remaining[subject]--;
                    const [startTime, endTime] = parsePeriodTimes(period.time);
                    slots.push({
                        id: `${cls.id}-${day}-${period.i}`,
                        academicYear,
                        term,
                        classId: cls.id,
                        day,
                        period: period.i,
                        subject,
                        teacherId: teacher.id,
                        room,
                        startTime,
                        endTime,
                        type: "lesson",
                    });
                    break;
                }
            }));
        };

        tryPlace(2);
        if (names.some(name => remaining[name] > 0)) tryPlace(classPeriods.length || 3);

        names.forEach(subject => {
            const missing = remaining[subject];
            if (missing <= 0) return;
            const activeTeachersForSubject = subjectTeachers(subject);
            let reason = "No conflict-free slots available in this shift";
            if (!classPeriods.length) reason = cls.shift ? `No active lesson periods for ${cls.shift} shift` : "No active lesson periods matched this class";
            else if (!activeTeachersForSubject.length) reason = "Assigned teacher is inactive or missing";
            else if (activeTeachersForSubject.every(t => (load[t.id] || 0) >= (t.maxPeriods || 28))) reason = "Teacher weekly max periods limit reached";
            unplaced.push({ classId: cls.id, className: cls.name, subject, missing, reason });
        });
    });

    return { slots, requestedPeriods, unplaced };
};

/** Greedy, conflict-free weekly timetable: no teacher, room or class is double-booked. */
export const buildTimetable = (
    classes: SchoolClass[],
    teachers: Teacher[],
    subjects: Rec[] = [],
    assignments: Rec[] = [],
    options: TimetableBuildOptions = {},
): Slot[] => planTimetable(classes, teachers, subjects, assignments, options).slots;
