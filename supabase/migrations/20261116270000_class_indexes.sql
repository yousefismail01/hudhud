-- A class's page for its teacher was slow once the class had history.
--
-- Found by the integration suite (integration/scale.test.ts): group_view counts,
-- for each student, the assignments they have marked done:
--
--   select count(*) from assignment_done d where d.class_id = ... and d.student_id = ...
--
-- and assignment_done had only its primary key (assignment_id, student_id), so
-- every student's count read the whole table: all classes, all time. With a
-- class of 100 and a year of daily assignments, among forty other classes, the
-- teacher's page took over five seconds; with this index, a few milliseconds.
-- The same index serves the cascade when a student leaves a class (the foreign
-- key on (class_id, student_id)), which scanned the table too.
--
-- Safe to run again. Needs the social migration.

create index if not exists assignment_done_class_student on public.assignment_done (class_id, student_id);
