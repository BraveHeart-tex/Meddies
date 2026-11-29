import { CorrectionFrame } from './type-correction-screen'
import Loading from '@/app/loading'
import { SettingsScreen } from '@/app/settings/settings-screen'
import { AppHeader } from '@/components/layout/app-header'
import { AppShell } from '@/components/layout/app-shell'
import { ScreenStack } from '@/components/layout/screen-stack'
import { MedicationsHeader } from '@/features/medicines/medications-header'
import { MedicationsScreen } from '@/features/medicines/medications-screen'
import { MedicinePanel } from '@/features/medicines/medicine-panel'
import { HistoryDateNav } from '@/features/schedules/history-date-nav'
import { HistoryResults } from '@/features/schedules/history-results'
import { SchedulePanel } from '@/features/schedules/schedule-panel'
import { ReminderLinkProvider } from '@/features/schedules/reminder-link-provider'
import { SchedulingClockProvider } from '@/features/schedules/scheduling-clock'
import { TodayHeader } from '@/features/schedules/today-header'
import { FixtureQuery } from '../fixture-query'
import type { BuiltFrame } from '../frames'
import {
  amoxicillin,
  magnesium,
  magnesiumSchedule,
  morningTaken,
  NOW,
  routine,
  SESSION_EXPIRES,
  TODAY,
} from '../lab-fixtures'
import { LabNotificationsOff } from '../lab-notifications'
import { scannerLookups } from './scanner-model'

const doseReviewFixture = {
  ...routine,
  medicines: routine.medicines.map((medicine) =>
    medicine.id === magnesium.id
      ? {
          ...magnesium,
          strengthRevisions: [
            {
              id: 'earlier',
              effectiveAt: '2026-11-01T00:00:00.000Z',
              strength: '250 mg',
              label: magnesium.label,
              unit: magnesium.unit,
              previousValues: [],
            },
            {
              id: 'current',
              effectiveAt: '2026-11-08T21:00:00.000Z',
              strength: '400 mg',
              label: magnesium.label,
              unit: magnesium.unit,
              previousValues: [],
            },
          ],
        }
      : medicine,
  ),
  snapshot: {
    ...routine.snapshot,
    records: routine.snapshot.records.map((record) =>
      record === morningTaken ? { ...morningTaken, takenAt: '2026-11-09T06:10:00.000Z' } : record,
    ),
  },
}

/**
 * Design-critical screens rendered from production code, one frame each
 * (docs/design/README.md#built-frames). Each composes what its page renders, with the page's
 * server reads replaced by `routine` seeded into a FixtureQuery. The lab URL selects no tab and
 * carries no Medications view, so frames name the tab, and Medication detail and Manage render
 * the panel their view selects.
 */
export const builtFrames = [
  {
    slug: '440-d2',
    citation: '440·D2',
    title: 'Dose repair',
    route: '/medications?medicine=<id>&record=fix',
    render: () => <CorrectionFrame initial={0} />,
  },
  {
    slug: '440-d5',
    citation: '440·D5',
    title: 'Schedule amount repair',
    route: '/medications?medicine=<id>&record=fix',
    render: () => <CorrectionFrame initial={25} />,
  },
  {
    slug: '440-d3',
    citation: '440·D3',
    title: 'Fresh Stock count',
    route: '/medications?medicine=<id>&record=fix',
    render: () => <CorrectionFrame initial="stock" />,
  },
  {
    slug: '440-d4',
    citation: '440·D4',
    title: 'Final Type correction review',
    route: '/medications?medicine=<id>&record=fix',
    render: () => <CorrectionFrame initial="summary" />,
  },
  {
    slug: '238-a1',
    title: 'Today',
    citation: '238·A1',
    route: '/',
    render: () => (
      <FixtureQuery {...routine}>
        <AppShell current="/">
          <ScreenStack>
            <TodayHeader initialNow={NOW} />
            <SchedulePanel mode="today" initialNow={NOW} />
          </ScreenStack>
        </AppShell>
      </FixtureQuery>
    ),
  },
  {
    slug: '515-a1',
    title: 'Dose review',
    citation: '515·A1',
    route: '/?occurrence=<id>',
    // Today with the 08:00 Magnesium drawer open from its Reminder link. Open Amount and
    // tap minus to see the pinned save footer.
    render: () => (
      <FixtureQuery {...doseReviewFixture}>
        <AppShell current="/">
          <ScreenStack>
            <TodayHeader initialNow={NOW} />
            <ReminderLinkProvider occurrence={`${magnesiumSchedule.id}:${morningTaken.dueAt}`}>
              <SchedulePanel mode="today" initialNow={NOW} />
            </ReminderLinkProvider>
          </ScreenStack>
        </AppShell>
      </FixtureQuery>
    ),
  },
  {
    slug: '238-a2',
    title: 'Medications',
    citation: '238·A2',
    route: '/medications',
    render: () => (
      <FixtureQuery {...routine}>
        <AppShell current="/medications">
          <ScreenStack>
            <MedicationsHeader />
            <MedicationsScreen initialNow={NOW} serverEntry />
          </ScreenStack>
        </AppShell>
      </FixtureQuery>
    ),
  },
  {
    slug: '193-b-scanner',
    title: 'Scanner',
    citation: '193·B·Scanner',
    route: '/medications?add',
    // Add medicine over the list, where the Scan the pack row opens the Scanner.
    render: () => (
      <FixtureQuery {...routine} catalogLookups={scannerLookups}>
        <AppShell current="/medications">
          <ScreenStack>
            <MedicationsHeader />
            <MedicinePanel scheduleMode="add" initialNow={NOW} serverEntry />
          </ScreenStack>
        </AppShell>
      </FixtureQuery>
    ),
  },
  {
    slug: '238-a3',
    title: 'Medication detail',
    citation: '238·A3',
    route: '/medications?medicine=<id>',
    render: () => (
      <FixtureQuery {...routine}>
        <AppShell current="/medications">
          <ScreenStack>
            <MedicinePanel
              scheduleMode="detail"
              detailMedicineId={amoxicillin.id}
              initialNow={NOW}
              serverEntry
            />
          </ScreenStack>
        </AppShell>
      </FixtureQuery>
    ),
  },
  {
    slug: '403-b14',
    title: 'Manage',
    citation: '403·B14',
    route: '/medications?medicine=<id>&manage',
    render: () => (
      <FixtureQuery {...routine}>
        <AppShell current="/medications">
          <ScreenStack>
            <MedicinePanel
              scheduleMode="detail"
              detailMedicineId={amoxicillin.id}
              manage
              initialNow={NOW}
              serverEntry
            />
          </ScreenStack>
        </AppShell>
      </FixtureQuery>
    ),
  },
  {
    slug: '238-a4',
    title: 'History',
    citation: '238·A4',
    route: '/history',
    render: () => (
      <FixtureQuery {...routine}>
        <SchedulingClockProvider serverNow={NOW}>
          <AppShell current="/history">
            <ScreenStack>
              <AppHeader title="History" />
              <HistoryDateNav today={TODAY} />
              <HistoryResults today={TODAY} />
            </ScreenStack>
          </AppShell>
        </SchedulingClockProvider>
      </FixtureQuery>
    ),
  },
  {
    slug: '238-a5',
    title: 'Settings',
    citation: '238·A5',
    route: '/settings',
    render: () => (
      <FixtureQuery
        now={NOW}
        quietHours={{ quietHours: false }}
        medicationNames={{ medicationNames: false }}
      >
        <LabNotificationsOff>
          <SettingsScreen expires={SESSION_EXPIRES} now={NOW} />
        </LabNotificationsOff>
      </FixtureQuery>
    ),
  },
  {
    slug: '109-l1',
    title: 'Cold launch',
    citation: '109·L1',
    route: '/',
    render: () => <Loading />,
  },
] satisfies readonly BuiltFrame[]
