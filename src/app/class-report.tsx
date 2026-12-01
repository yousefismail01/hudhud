import * as Device from 'expo-device';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';

import { leave, SocialGate } from '@/components/social-gate';
import type { Result } from '@/lib/social/api';
import { STATUS_WORD } from '@/lib/social/glance';
import { type ClassWeek, classReport, rangeWord, type ReportSort, reportText, sectionsLine, sortReport, trendLine, weekLine } from '@/lib/social/report';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { SegmentedControl } from '@/ui/controls';
import { Button } from '@/ui/core';
import { Empty, Figures, Group, Loaded, nameOf, Page, PersonRow, STATUS_TONE, Tag } from '@/ui/social';
import { Notice } from '@/ui/states';
import { type ClassData, useClass, useLoad } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * On this project's iOS simulators the system's sharing service hangs (see
 * components/export-data.tsx), so the share sheet is opened on a phone only.
 */
const NO_SHARE_SHEET = Platform.OS === 'ios' && !Device.isDevice;

const SORTS: { value: ReportSort; label: string }[] = [
  { value: 'attention', label: 'Needs attention' },
  { value: 'days', label: 'Most days' },
  { value: 'name', label: 'Name' },
];

/**
 * This week, for a class's teachers: each student's last 7 days beside the 7
 * before (days recited, minutes, sections newly kept, assignments done of
 * those due), how they stand by the class page's own rule, and the class on
 * top. Worked out when opened; nothing is emailed or scheduled.
 * Preview in development: /class-report?preview=full|empty|loading|offline|error&id=00000000-0000-4000-8000-000000000102
 */
export default function ClassReportScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="This week">
      {() => <Report screen={screen} />}
    </SocialGate>
  );
}

function Report({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const data = useClass(screen.social, id);
  const { classWeek } = screen.social.ops;
  const week = useLoad(useCallback((): Promise<Result<ClassWeek | null>> => classWeek(id), [classWeek, id]));
  const load = { refreshing: data.refreshing || week.refreshing, refresh: () => (data.refresh(), week.refresh()) };

  return (
    <Page
      title="This week"
      onBack={leave}
      load={load}>
      <Loaded load={data}>
        {(value) => (
          <Loaded load={week}>
            {(days) =>
              !value.view || value.view.role === 'member' ? (
                <Empty symbol="lock" title="Teachers only" line="A class’s teachers see its week." />
              ) : !days ? (
                // A teacher whose class has no week to show yet: said as such, never "Teachers only".
                <Empty symbol="calendar" title="No week yet" line="It fills in as your students recite." />
              ) : (
                <Body data={value} week={days} screen={screen} />
              )
            }
          </Loaded>
        )}
      </Loaded>
    </Page>
  );
}

function Body({ data, week, screen }: { data: ClassData; week: ClassWeek; screen: SocialScreen }) {
  const view = data.view!;
  const [sort, setSort] = useState<ReportSort>('attention');
  const report = useMemo(() => classReport(view.members, week, data.assignments, data.done, screen.today), [view.members, week, data.assignments, data.done, screen.today]);
  const rows = useMemo(() => sortReport(report.students, sort), [report.students, sort]);
  const [note, setNote] = useState<string | null>(null);
  const share = () => {
    // First names or handles only, no ratings: see reportText.
    const text = reportText(report, view.group.name);
    if (NO_SHARE_SHEET) return setNote('Sharing needs a phone.');
    Share.share({ message: text }).catch(() => setNote('Could not open sharing. Try again.'));
  };

  if (report.students.length === 0) return <Empty symbol="person.2" title="No students yet" line="The week shows once they join." />;

  return (
    <>
      <View style={styles.head}>
        <Txt variant="title" accessibilityRole="header">
          {view.group.name}
        </Txt>
        <Txt variant="body" tone="muted">
          {rangeWord(report)}
        </Txt>
      </View>

      <Figures
        items={[
          { value: String(report.counts.on_track), label: STATUS_WORD.on_track },
          { value: String(report.counts.slipped), label: STATUS_WORD.slipped },
          { value: String(report.counts.absent), label: STATUS_WORD.absent },
          ...(report.counts.paused ? [{ value: String(report.counts.paused), label: STATUS_WORD.paused }] : []),
        ]}
      />

      <Group>
        <PlainRow title="Sections" detail={sectionsLine(report)} />
        <PlainRow title="Days recited" detail={`${report.thisWeek.days} · ${report.lastWeek.days} last week`} />
        {report.attention.length ? <PlainRow title="See first" detail={report.attention.slice(0, 3).map((s) => nameOf(s.member.profile)).join(', ')} /> : null}
      </Group>

      <View style={styles.block}>
        <SegmentedControl options={SORTS} value={sort} onChange={setSort} accessibilityLabel="Sort by" />
        <Group>
          {rows.map((s) => (
            <PersonRow
              key={s.member.profile.id}
              person={s.member.profile}
              sub={weekLine(s)}
              note={{ text: s.glance.status === 'on_track' ? trendLine(s) : s.glance.reason, tone: STATUS_TONE[s.glance.status] }}
              right={<Tag label={STATUS_WORD[s.glance.status]} tone={STATUS_TONE[s.glance.status]} />}
              onPress={() => screen.open('/student', { class: view.group.id, id: s.member.profile.id })}
              accessibilityLabel={`${nameOf(s.member.profile)}, ${STATUS_WORD[s.glance.status]}. ${weekLine(s)}. ${trendLine(s)}`}
            />
          ))}
        </Group>
        <Txt variant="caption">Days are what each student’s app has sent. Nothing is emailed.</Txt>
      </View>

      {/* A failure to share is a failure: coral, and spoken (ui/states Notice). */}
      <Notice text={note} />
      <Button kind="outline" symbol="square.and.arrow.up" label="Share report" onPress={share} />
    </>
  );
}

function PlainRow({ title, detail }: { title: string; detail: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${title}: ${detail}`}>
      <Txt variant="label">{title}</Txt>
      <Txt variant="caption" style={styles.detail} numberOfLines={2}>
        {detail}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { gap: space.xs },
  block: { gap: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingHorizontal: space.l, paddingVertical: space.s },
  detail: { flex: 1, textAlign: 'right' },
});
