/**
 * The text of the Help Centre (tender 2.4 D: user manuals, knowledge base, FAQs, video tutorials;
 * 2.4 B: training and documentation). It describes the screens that exist in the portal today.
 * No feed: this is fixed text. Videos and the manual are added at go-live, so they carry no links.
 */

export interface HelpCategory {
  id: string;
  title: string;
  blurb: string;
}

export interface HelpArticle {
  id: string;
  category: string;
  title: string;
  /** One line shown in the list. */
  summary: string;
  /** Plain paragraphs. */
  text: string[];
  /** Numbered steps, when the article is a how-to. */
  steps?: string[];
  /** A screen to open, shown as a link at the end. */
  open?: { label: string; link: string };
}

export interface HelpFaq {
  q: string;
  a: string;
}

export interface HelpVideo {
  title: string;
  about: string;
  status: string;
}

export const HELP_CATEGORIES: HelpCategory[] = [
  { id: 'start', title: 'Getting started', blurb: 'The menu and the circle filter' },
  { id: 'dashboard', title: 'Dashboard', blurb: 'The fleet at a glance' },
  { id: 'hub', title: 'Hub & Trips', blurb: 'Hub board, trips and replay' },
  { id: 'control', title: 'Control Room', blurb: 'The live map and vehicle colours' },
  { id: 'alerts', title: 'Alerts and incidents', blurb: 'Acknowledge, escalate and resolve' },
  { id: 'devices', title: 'Device Health and tickets', blurb: 'Faulty devices and vendor tickets' },
  { id: 'reports', title: 'Reports', blurb: 'Run, download and schedule' },
  { id: 'settings', title: 'Settings and access', blurb: 'Alert rules, privacy and the audit log' },
  { id: 'trouble', title: 'Troubleshooting', blurb: 'When something looks wrong' },
];

export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: 'menu-and-circle',
    category: 'start',
    title: 'Find your way around the portal',
    summary: 'The side menu, the screen header and the circle filter.',
    text: [
      'The side menu lists the screens you may use. The header of every screen shows its title, the bell for alerts and your user menu, where you log out.',
      'Above the screen content there is a slim bar. On the right it shows how long ago the live data was updated and, if you may see more than one circle, a Circle list. Choose a circle to see only its vehicles, trips and alerts; choose All circles to see everything you are allowed to see.',
      'The Help link next to the circle list opens this Help Centre from any screen.',
    ],
  },
  {
    id: 'dashboard-overview',
    category: 'dashboard',
    title: 'Read the Dashboard',
    summary: 'What the first screen shows and where to go next.',
    text: [
      'The Dashboard gives one look at the fleet: how many vehicles are running, how many alerts are open and how trips are doing. Each figure is worked out by the server from the latest data, and the bar at the top says how old that data is.',
      'Use it to decide where to look first, then open Control Room, Alerts or Trips for the detail.',
    ],
    open: { label: 'Open the Dashboard', link: '/dop-dashboard' },
  },
  {
    id: 'hub-board',
    category: 'hub',
    title: 'Use the Hub Board',
    summary: 'Arrivals and departures of one hub.',
    text: [
      'Hub & Trips opens on the Hub Board. Pick a hub to see the vehicles that are due to arrive and depart in the next hours and those that did in the last hours.',
      'The time shown is the real time if it has happened, otherwise the live estimate. A vehicle that is behind its timetable shows its delay.',
    ],
    open: { label: 'Open the Hub Board', link: '/dop-trips' },
  },
  {
    id: 'trips-tabs',
    category: 'hub',
    title: 'Find a trip and replay it',
    summary: 'The Trips tab, its filters and the trip replay.',
    steps: [
      'Open Hub & Trips and choose the Trips tab.',
      'Choose Ongoing, Completed, Scheduled or All. The number next to each shows how many trips there are.',
      'Pick a route, or type a vehicle number, route or place in the search box.',
      'Click the vehicle number of a trip that has started to replay its movement on a map. A trip that has not started has nothing to replay.',
    ],
    text: [
      'The timetable and the mail load (bag weight) come from India Post IT 2.0. A trip starts and ends by itself when the vehicle leaves or enters the 200 m area around a stop. A trip still open 30 minutes after its timetable arrival is marked Not closed.',
    ],
    open: { label: 'Open Trips', link: '/dop-trips/list' },
  },
  {
    id: 'available-vehicles',
    category: 'hub',
    title: 'Share an empty vehicle with a customer',
    summary: 'The Available vehicles tab and share requests.',
    steps: [
      'Open Hub & Trips and choose Available vehicles.',
      'Filter by route, circle or the least free capacity you need.',
      'Click Request this vehicle, fill in the customer, contact, load (not above the free capacity), pick-up and drop places and the date, then send.',
      'In Share requests the request starts as Requested. A person with authority approves it and then marks it Booked, or rejects it. Every step is kept with who did it and when.',
    ],
    text: ['A vehicle is offered when it has at least 30% of its payload free on a leg. The load comes from IT 2.0.'],
    open: { label: 'Open Available vehicles', link: '/dop-trips/available' },
  },
  {
    id: 'vehicle-colours',
    category: 'control',
    title: 'What the vehicle colours and statuses mean',
    summary: 'Running, idle, halted and offline on the map.',
    text: [
      'Running: the vehicle is moving. Idle: the engine is on but it is not moving. Halted: the vehicle is stopped. Offline: the device has sent nothing for longer than the offline limit (15 minutes by default, set on the Alert Rules screen).',
      'Colour is never the only sign: every status also has a name in the list and in the filter buttons above the map.',
    ],
    open: { label: 'Open the Control Room', link: '/dop-live-map' },
  },
  {
    id: 'control-room',
    category: 'control',
    title: 'Use the Control Room map',
    summary: 'Find a vehicle, filter by status, show routes and stops.',
    steps: [
      'Open Control Room. The map shows every vehicle you may see.',
      'Use the status buttons above the map to show only running, idle, halted or offline vehicles.',
      'Search the list at the side by vehicle number, then click a vehicle to open its details.',
      'Use the map tools to draw the road of every route, to draw the stops with their geofence circles, or to zoom to all vehicles on show.',
    ],
    text: ['The pin of a vehicle shows its last known position. The age of the last packet is in the vehicle details.'],
    open: { label: 'Open the Control Room', link: '/dop-live-map' },
  },
  {
    id: 'ack-alert',
    category: 'alerts',
    title: 'Acknowledge an alert',
    summary: 'Do it within 5 minutes.',
    steps: [
      'Click the bell in the header, or the open-alerts count in the Control Room, to open the Alerts screen.',
      'Open alerts are listed first. The column "Acknowledge within 5 minutes" counts down the time you have.',
      'Click Acknowledge on the alert. Its status becomes Acknowledged with the time.',
      'If the alert needs action, call the driver and, if needed, log an incident (see "Log and resolve an incident").',
    ],
    text: ['New alerts also pop up on every screen. The sound switch is on the Alerts screen. An alert that is not acknowledged in 5 minutes is counted as late.'],
    open: { label: 'Open Alerts', link: '/alert/home' },
  },
  {
    id: 'incidents',
    category: 'alerts',
    title: 'Log and resolve an incident',
    summary: 'The Incident Register, escalation levels and the shift log.',
    steps: [
      'Open Incidents. The Register tab lists active incidents.',
      'Click Log an incident to record a new one, or open an existing one.',
      'Add what was done (for example "driver called, reached the next stop") as notes, then resolve it with a short result.',
      'At the end of a shift, open the Shift log tab and use the handover to leave the summary for the next shift.',
    ],
    text: [
      'An incident that nobody has solved moves up: Operator first, then the Floor manager after 20 minutes, then the Circle or MMS in-charge after 60 minutes. Those times can be changed on the Alert Rules screen. The SLA tab shows how the contract targets are met and the Contacts tab has the people to call.',
    ],
    open: { label: 'Open Incidents', link: '/dop-incidents' },
  },
  {
    id: 'device-health',
    category: 'devices',
    title: 'Check the health of a tracking device',
    summary: 'The Devices tab: offline, power, battery, GPS and signal.',
    steps: [
      'Open Device Health. The Devices tab lists every device with its health: Critical, Warning or Healthy.',
      'Use the buttons to show only Critical, Warning, Healthy or devices that Need a ticket.',
      'Click a device to see its last packet field by field, as the device sent it.',
    ],
    text: ['Problems include a device that is offline, a cut vehicle power, a low backup battery, no GPS fix and a weak GSM signal.'],
    open: { label: 'Open Device Health', link: '/dop-devices' },
  },
  {
    id: 'vendor-ticket',
    category: 'devices',
    title: 'Raise a vendor ticket',
    summary: 'Ask the device vendor to fix a faulty device.',
    steps: [
      'Open Device Health and stay on the Devices tab.',
      'Find the faulty device. Next to it click Raise ticket (or Raise vendor ticket in its details).',
      'Check the fault type, add a note if you want, and click Raise ticket.',
      'Open the Vendor tickets tab to follow it. Use Add vendor number when the vendor gives its own ticket number, Add note for updates and Resolve when it is fixed.',
    ],
    text: ['Each ticket shows a time to target: the vendor should fix an offline device within 8 hours. A resolved ticket can be reopened. Every step is saved with who did it and when.'],
    open: { label: 'Open Device Health', link: '/dop-devices' },
  },
  {
    id: 'run-report',
    category: 'reports',
    title: 'Run and download a report',
    summary: 'Choose a period, then download as Excel, CSV or PDF.',
    steps: [
      'Open Reports and choose a report.',
      'In the bar at the top choose the circle, route, vehicle, zone and the period.',
      'The key figures, chart and table update. A report shows at most 500 rows; if it says so, choose a shorter period or one route.',
      'Click Download and choose Excel, CSV or PDF.',
    ],
    text: ['Reports for a date range of more than 31 days are not made. The tender number the report answers is shown under its title.'],
  },
  {
    id: 'schedule-report',
    category: 'reports',
    title: 'Schedule a report',
    summary: 'Make a report ready every day, week or month.',
    steps: [
      'Open Scheduled Reports in the Reports area.',
      'Choose the report, the route, how often (every day, every Monday or the first day of the month) and the time it should be ready.',
      'Type the e-mail addresses it is meant for, separated by commas, and click Add schedule.',
      'Use Make now (PDF) on a saved schedule to see what it would send.',
    ],
    text: ['For now the schedules are kept in this browser and nothing is e-mailed. E-mail sending starts when the notification service is connected.'],
  },
  {
    id: 'alert-rules',
    category: 'settings',
    title: 'Change alert rules and how alerts are delivered',
    summary: 'Thresholds, SMS, WhatsApp, email and recipients.',
    steps: [
      'Open Configuration and choose DoP Alert Rules.',
      'Change a number, for example the speed limit. The range allowed and the standard value are shown under it.',
      'In "How alerts are delivered" choose, for each alert group and level, whether SMS, WhatsApp (optional) or email is used. The dashboard is always on.',
      'Add the people for each level with a mobile number and an email address, set the minutes before an alert moves up, and click Save.',
    ],
    text: ['Messages are sent by the platform when the notification service is connected.'],
    open: { label: 'Open Alert Rules', link: '/configuration/home/dop-alert-rules' },
  },
  {
    id: 'privacy',
    category: 'settings',
    title: 'Privacy, consent and who sees personal data',
    summary: 'DPDP Act settings, consent register and retention.',
    text: [
      'The Privacy and Consent screen lists the personal data kept about drivers and why, lets you set how long each item is kept, hide driver phone numbers from roles that do not need them, and anonymise old driver data.',
      'The consent register shows each driver as Given, Pending or Withdrawn. Use Record consent when a driver agrees and Withdraw consent (you are asked to confirm) when a driver takes it back.',
      'Live tracking data stays online for 3 months; older data is archived and can be restored on request.',
    ],
    open: { label: 'Open Privacy and Consent', link: '/configuration/home/dop-privacy' },
  },
  {
    id: 'audit-log',
    category: 'settings',
    title: 'Read the audit log',
    summary: 'Who did what, when and with what result.',
    steps: [
      'Open Configuration and choose Audit Log. Only administrator roles can see it.',
      'Choose dates, a user, an action or a result, or type in the search box.',
      'Click Export CSV to keep the filtered entries as a file.',
    ],
    text: ['The log cannot be edited or deleted by anyone. Addresses are shown in a masked form.'],
    open: { label: 'Open the Audit Log', link: '/configuration/home/dop-audit-log' },
  },
  {
    id: 'vehicle-offline',
    category: 'trouble',
    title: 'Why does a vehicle show offline?',
    summary: 'The usual reasons and what to do.',
    steps: [
      'Check the age of the last update in the vehicle details. A vehicle is offline after 15 minutes without a packet (the limit is set in Alert Rules).',
      'Look in a tunnel, a basement or a place with no mobile signal: the device sends again by itself when the signal returns.',
      'Call the driver to check that the vehicle power and the device are on.',
      'If it stays offline, raise a vendor ticket from Device Health.',
    ],
    text: ['Power cut, a damaged device or a SIM problem also cause this.'],
    open: { label: 'Open Device Health', link: '/dop-devices' },
  },
  {
    id: 'data-looks-old',
    category: 'trouble',
    title: 'The screen says the data is late',
    summary: 'The "Updated ... ago" label turns amber or red.',
    text: [
      'The live picture refreshes about every 30 to 60 seconds. The label in the top bar says how old it is. It turns amber when the feed is late and red when it has stopped.',
      'The data may be old because your internet connection is slow or the feed is down. Reload the page once. If the label stays red, tell your administrator.',
    ],
  },
];

export const HELP_FAQ: HelpFaq[] = [
  { q: 'How long do I have to acknowledge an alert?', a: '5 minutes. After that the alert is counted as not acknowledged in time.' },
  { q: 'When does an incident move to my manager?', a: 'If it is not solved, it moves to the Floor manager after 20 minutes and to the Circle or MMS in-charge after 60 minutes. These times can be changed in Alert Rules.' },
  { q: 'Who can change the alert rules?', a: 'Users who have the Configuration menu, normally administrators. Every change is written in the audit log.' },
  { q: 'How long is live tracking data kept online?', a: '3 months. Older data is archived and can be restored on request.' },
  { q: 'Can I download a report?', a: 'Yes, as Excel, CSV or PDF, from the Download button of the report.' },
  { q: 'Who sends the SMS, WhatsApp and email alerts?', a: 'The platform, when the notification service is connected. Until then the settings are saved but no message is sent.' },
  { q: 'Where do I get a user manual?', a: 'The manual is supplied at handover. It is listed on this page.' },
];

export const HELP_VIDEOS: HelpVideo[] = [
  { title: 'Getting started with the portal', about: 'Menu, circle filter and the live data bar', status: 'Added at go-live' },
  { title: 'Using the Control Room map', about: 'Find a vehicle and read its status', status: 'Added at go-live' },
  { title: 'Handling an alert and an incident', about: 'Acknowledge, escalate and resolve', status: 'Added at go-live' },
  { title: 'Fitting and checking a tracking device', about: 'Hardware use and the first health check', status: 'Added at go-live' },
  { title: 'Raising and following a vendor ticket', about: 'From a faulty device to a fix', status: 'Added at go-live' },
  { title: 'Running, downloading and scheduling reports', about: 'Reports and the schedule screen', status: 'Added at go-live' },
];
