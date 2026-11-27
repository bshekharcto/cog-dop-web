import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Activity,
  ArrowRight,
  BellRing,
  ChartColumn,
  CircleCheck,
  ClipboardList,
  Clock,
  LucideAngularModule,
  MapPin,
  Moon,
  Radio,
  Route,
  ShieldCheck,
  Sun,
  Truck,
} from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';

type PreviewTab = 'map' | 'sla' | 'health';

interface MetricItem {
  readonly value: string;
  readonly label: string;
  readonly detail: string;
}

interface CapabilityItem {
  readonly title: string;
  readonly tag: string;
  readonly description: string;
  readonly icon: typeof MapPin;
  readonly tone: 'red' | 'info' | 'warn' | 'good';
}

interface WorkflowStep {
  readonly step: string;
  readonly title: string;
  readonly description: string;
}

interface CorridorSample {
  readonly route: string;
  readonly vehicle: string;
  readonly circle: string;
  readonly eta: string;
  readonly status: string;
  readonly tone: 'good' | 'warn' | 'info';
}

interface EscalationTier {
  readonly level: string;
  readonly role: string;
  readonly window: string;
  readonly channel: string;
  readonly status: string;
}

interface DeviceDiagnostic {
  readonly vehicle: string;
  readonly unit: string;
  readonly signal: string;
  readonly battery: string;
  readonly packetAge: string;
  readonly state: 'Healthy' | 'Warning';
}

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [RouterLink, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './landing.page.html',
})
export class LandingPage {
  protected readonly theme = inject(ThemeService);
  protected readonly auth = inject(AuthService);

  protected readonly activePreview = signal<PreviewTab>('map');

  protected readonly icons = {
    arrowRight: ArrowRight,
    activity: Activity,
    chart: ChartColumn,
    bellRing: BellRing,
    circleCheck: CircleCheck,
    clipboardList: ClipboardList,
    clock: Clock,
    mapPin: MapPin,
    moon: Moon,
    radio: Radio,
    route: Route,
    shieldCheck: ShieldCheck,
    sun: Sun,
    truck: Truck,
  };

  protected readonly metrics: readonly MetricItem[] = [
    {
      value: '23',
      label: 'Postal Circles',
      detail: 'Circle-scoped operational visibility across RMS and GPO hubs',
    },
    {
      value: '3-Tier',
      label: 'SLA Escalation',
      detail: 'Automated timers from Operator to Floor Manager and Circle Head',
    },
    {
      value: '24x7',
      label: 'Shift Handover',
      detail: 'Structured Morning, Afternoon, and Night control room logs',
    },
    {
      value: 'EN / HI',
      label: 'Bilingual Console',
      detail: 'Instant English and Devanagari UI switching with Light and Dark themes',
    },
  ];

  protected readonly capabilities: readonly CapabilityItem[] = [
    {
      title: 'Live Control Room',
      tag: 'Operations',
      description:
        'Monitor scheduled mail vans across circle corridors, active halts, corridor ETAs, and zone occupancy from one unified workspace.',
      icon: Radio,
      tone: 'info',
    },
    {
      title: 'Hub & Scheduled Trips',
      tag: 'Scheduling',
      description:
        'Track departure and arrival adherence, inspect stop-by-stop timelines, replay historical routes, and coordinate inter-circle share requests.',
      icon: Route,
      tone: 'good',
    },
    {
      title: 'Alerts & 3-Tier Incidents',
      tag: 'SLA Engine',
      description:
        'Detect route deviations, unplanned halts, and overspeed events with timed Level 1 to Level 3 escalations that cancel on acknowledgement.',
      icon: BellRing,
      tone: 'warn',
    },
    {
      title: 'Shift Log & Handover',
      tag: 'Continuity',
      description:
        'Record operational notes, driver calls, and open incidents per shift so oncoming supervisors start with clear priorities.',
      icon: ClipboardList,
      tone: 'info',
    },
    {
      title: 'Device Health & Vendor Desk',
      tag: 'Telemetry',
      description:
        'Inspect AIS-140 packet freshness, internal battery voltage, GPS fix quality, and raise vendor repair tickets in one click.',
      icon: Activity,
      tone: 'red',
    },
    {
      title: 'Reports, MIS & DPDP Privacy',
      tag: 'Governance',
      description:
        'Run built-in or custom MIS workbooks, export audit-ready CSV and PDF packs, and manage DPDP consent and data requests.',
      icon: ChartColumn,
      tone: 'good',
    },
  ];

  protected readonly workflowSteps: readonly WorkflowStep[] = [
    {
      step: '01',
      title: 'Telemetry Ingestion',
      description:
        'AIS-140 vehicle units stream GNSS location, ignition state, battery health, and checkpoint pings directly into the DoP core.',
    },
    {
      step: '02',
      title: 'Control Room Triage',
      description:
        'Circle operators filter vehicles by RMS hub, route status, or circle jurisdiction and inspect corridor adherence immediately.',
    },
    {
      step: '03',
      title: '3-Tier SLA Escalation',
      description:
        'Critical deviations trigger automatic multi-tier notifications from Operator to Floor Manager and Circle Head until acknowledged.',
    },
    {
      step: '04',
      title: 'MIS & Audit Closure',
      description:
        'Every handover note, device ticket, and incident resolution is recorded with timestamps for circle reviews and MIS reporting.',
    },
  ];

  protected readonly previewTabs: readonly { id: PreviewTab; label: string }[] = [
    { id: 'map', label: 'Control Room' },
    { id: 'sla', label: 'Escalation SLA' },
    { id: 'health', label: 'Device Health' },
  ];

  protected readonly corridorSamples: readonly CorridorSample[] = [
    {
      route: 'Delhi GPO -> Jaipur RMS',
      vehicle: 'DL01 PC 4820',
      circle: 'Delhi / Rajasthan',
      eta: '14:25 IST',
      status: 'On schedule',
      tone: 'good',
    },
    {
      route: 'Mumbai GPO -> Pune RMS',
      vehicle: 'MH01 CV 9104',
      circle: 'Maharashtra',
      eta: '+18 min halt',
      status: 'Halt check',
      tone: 'warn',
    },
    {
      route: 'Chennai GPO -> Bengaluru RMS',
      vehicle: 'TN01 G 3319',
      circle: 'Tamil Nadu',
      eta: '16:10 IST',
      status: 'En route',
      tone: 'info',
    },
  ];

  protected readonly escalationTiers: readonly EscalationTier[] = [
    {
      level: 'Level 1',
      role: 'MMS Control Operator',
      window: 'Immediate on breach',
      channel: 'Console pop-up + Alert e-mail',
      status: 'Dispatched · Auto-stops on ACK',
    },
    {
      level: 'Level 2',
      role: 'Shift Floor Manager',
      window: 'After 5 min unacknowledged',
      channel: 'Priority escalation notice',
      status: 'Armed timer',
    },
    {
      level: 'Level 3',
      role: 'Circle Nodal Head',
      window: 'After 15 min unacknowledged',
      channel: 'Executive SLA breach alert',
      status: 'Armed timer',
    },
  ];

  protected readonly deviceDiagnostics: readonly DeviceDiagnostic[] = [
    {
      vehicle: 'KA01 G 7142',
      unit: 'AIS-140 · Bengaluru MMS',
      signal: '4G LTE · 94%',
      battery: '12.6V Main / 92% Backup',
      packetAge: 'Sample packet · 12s ago',
      state: 'Healthy',
    },
    {
      vehicle: 'DL04 AF 3299',
      unit: 'AIS-140 · Delhi North MMS',
      signal: 'Weak GSM · 38%',
      battery: '11.4V Main / 41% Backup',
      packetAge: 'Sample packet · 14m ago',
      state: 'Warning',
    },
  ];

  protected selectPreview(tab: PreviewTab): void {
    this.activePreview.set(tab);
  }

  protected onTabKeyDown(event: KeyboardEvent, index: number): void {
    const count = this.previewTabs.length;
    const next = { ArrowRight: (index + 1) % count, ArrowLeft: (index - 1 + count) % count, Home: 0, End: count - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    this.activePreview.set(this.previewTabs[next].id);
    // Selection follows focus; move DOM focus too (roving tabindex follows the signal).
    ((event.currentTarget as HTMLElement).parentElement!.children[next] as HTMLElement).focus();
  }
}
