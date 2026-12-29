import { ALERT_LABEL, AckResult, AlertList, AlertQuery, AlertSeverity, AlertType, ConnectionState, ContactList, ContactQuery, ContactRole, DeviceList, DeviceQuery, DopAlert, DopContact, DopDevice, DopIncident, DopRoute, DopSnapshot, DopStop, DopTicket, DopTrack, DopTrip, DopVehicle, EventSeverity, FleetState, HubBoardData, INCIDENT_LABEL, IncidentAction, IncidentActionKind, IncidentList, IncidentQuery, IncidentStatus, IncidentType, InstallRequest, LatLng, LogEntry, NewIncident, NewRouteInput, NewRouteStopInput, NewTicket, NewTripInput, NewZoneInput, Page, PageQuery, ReportData, ReportQuery, RouteDetail, RouteSettingsChange, STATUS_LABEL, ShiftView, SlaSummary, TICKET_LABEL, TicketAction, TicketActionKind, TicketList, TicketQuery, TicketStatus, TicketType, TrackEvent, TrackPoint, TripFacts, TripList, TripPatch, TripQuery, TripStop, VehicleStatus } from './dop.models';
import { AvailableList, AvailableQuery, AvailableStatus, AvailableVehicle, NewShareRequest, ShareActionKind, ShareRequest, ShareStatus } from './available.models';
import { DopSettings, dopSettings, dopSettings as currentSettings, saveDopSettings } from './dop-settings';
import { DashDriver, DashPeriod, DelayCell, DelayHeatQuery, DelayHeatmap, KpiQuery, KpiSet, SkippedCheckpoint, TouchpointRow, VIOLATION_TYPES, ViolationHeatmap, ViolationQuery, ZoneEvent, ZoneInfo, ZoneMonitor } from './dashboard.models';
import { REPORTS, ReportCell, ReportColumn, ReportResult, dateTimeText, dayText, reportById, shiftOf } from './report-defs';
import { MIS_MEASURE_LABEL, MisMeasure, MisTemplate, emptyMisFilters, misErrors, misSource } from './mis.models';
import { incidentTimers, levelName, policyFor } from './dop-incident-rules';
import { AUDIT_ACTION_LABEL, AuditAction, AuditEntry, AuditList, AuditQuery, ConsentList, ConsentQuery, ConsentRecord, ConsentStatus, DataRequest, DeliveryChannels, DeliveryLevel, DeliveryRules, EscalationRule, PrivacySettings } from './settings.models';
import { AuthService } from '../core/auth.service';
import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable, Subject, Subscription, defer, delay, filter, map, merge, of, shareReplay, skip, throwError, timer } from 'rxjs';
import { DopFeed } from './dop-feed';
import { buildHubBoard, hubNames } from './hub-board.logic';
import { lateMin, onTimeGraceMin, periodLabel } from './dop-format';
import { TICKET_TARGET_HOURS, deviceIssues, healthLevel, needsTicket, spanText, ticketTimers } from './dop-device-rules';
import { lastPacketFields } from './dop-device-fields';
import { DopScopeService } from './dop-scope.service';
const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
type CityName = string;

const CITY: Record<CityName, [number, number]> = {
  Delhi: [28.6139, 77.209],
  Agra: [27.1767, 78.0081],
  Sagar: [23.8388, 78.7378],
  Nagpur: [21.1458, 79.0882],
  Gwalior: [26.2183, 78.1828],
  Bengaluru: [12.9716, 77.5946],
  Hyderabad: [17.385, 78.4867],
  Mumbai: [19.076, 72.8777],
  Pune: [18.5204, 73.8567],
  Ahmednagar: [19.0948, 74.748],
  Aurangabad: [19.8762, 75.3433],
  Amravati: [20.932, 77.7523],
  Raipur: [21.2514, 81.6296],
  Bhubaneswar: [20.2961, 85.8245],
  Kolkata: [22.5726, 88.3639],
  Lucknow: [26.8467, 80.9462],
  Muzaffarpur: [26.1209, 85.3647],
  Siliguri: [26.7271, 88.3953],
  Guwahati: [26.1445, 91.7362],
  Bareilly: [28.367, 79.4304],
  Prayagraj: [25.4358, 81.8463],
  Patna: [25.5941, 85.1376],
  Jaipur: [26.9124, 75.7873],
  Ajmer: [26.4499, 74.6399],
  Ahmedabad: [23.0225, 72.5714],
  Belagavi: [15.8497, 74.4977],
  Hubballi: [15.3647, 75.124],
  Jorhat: [26.7509, 94.2037],
  Tinsukia: [27.4922, 95.3468],
  Ambala: [30.3782, 76.7767],
  Ludhiana: [30.901, 75.8573],
  Pathankot: [32.2643, 75.6421],
  Jammu: [32.7266, 74.857],
  Chennai: [13.0827, 80.2707],
  Salem: [11.6643, 78.146],
  Coimbatore: [11.0168, 76.9558],
  Trichy: [10.7905, 78.7047],
  Madurai: [9.9252, 78.1198],
  Tirunelveli: [8.7139, 77.7567],
  Nagercoil: [8.1833, 77.4119],
  Thiruvananthapuram: [8.5241, 76.9366],
  Thrissur: [10.5276, 76.2144],
  Kochi: [9.9312, 76.2673],
  Kozhikode: [11.2588, 75.7804],
  Kannur: [11.8745, 75.3704],
  Mangaluru: [12.9141, 74.856],
  Vijayawada: [16.5062, 80.648],
  Visakhapatnam: [17.6868, 83.2185],
  Nellore: [14.4426, 79.9865],
  Ongole: [15.5057, 80.0499],
  Solapur: [17.6599, 75.9064],
  Vadodara: [22.3072, 73.1812],
  Indore: [22.7196, 75.8577],
  Bhopal: [23.2599, 77.4126],
  Udaipur: [24.5854, 73.7125],
  Ghaziabad: [28.6692, 77.4538],
  Amritsar: [31.634, 74.8723],
  Jalandhar: [31.326, 75.5762],
  Silchar: [24.8333, 92.7779],
  Nagaon: [26.35, 92.6837],
  Rajahmundry: [17.0005, 81.804],
  Jodhpur: [26.2389, 73.0243],
  Jabalpur: [23.1815, 79.9864],
  Khammam: [17.2473, 80.1514],
  Gaya: [24.7914, 85.0002],
  Surat: [21.1702, 72.8311],
  Palakkad: [10.7867, 76.6548],
};
const HUB_NAME: Record<CityName, string> = {
  Delhi: 'Delhi Parcel Hub',
  Nagpur: 'Nagpur RMS',
  Mumbai: 'Mumbai Parcel Hub',
  Kolkata: 'Kolkata Hub',
  Chennai: 'Chennai Hub',
  Bengaluru: 'Bengaluru Hub',
  Hyderabad: 'Hyderabad RMS',
  Ahmedabad: 'Ahmedabad Hub',
  Guwahati: 'Guwahati Hub',
  Jaipur: 'Jaipur Hub',
  Patna: 'Patna Hub',
  Bhubaneswar: 'Bhubaneswar Hub',
  Ludhiana: 'Ludhiana Hub',
  Thiruvananthapuram: 'Thiruvananthapuram Hub',
  Mangaluru: 'Mangaluru Hub',
  Vijayawada: 'Vijayawada Hub',
  Coimbatore: 'Coimbatore Hub',
  Sagar: 'Sagar Hub',
  Jammu: 'Jammu Hub',
  Tinsukia: 'Tinsukia Hub',
  Ghaziabad: 'Ghaziabad Hub',
  Kochi: 'Kochi Hub',
  Pune: 'Pune Hub',
  Amritsar: 'Amritsar Hub',
  Silchar: 'Silchar Hub',
  Visakhapatnam: 'Visakhapatnam Hub',
  Jodhpur: 'Jodhpur Hub',
  Jabalpur: 'Jabalpur Hub',
  Gaya: 'Gaya Hub',
  Surat: 'Surat Hub',
};
interface Sched {
  no: string;
  from: CityName;
  dep: string;
  via: [CityName, string, string][];
  to: CityName;
  arr: string;
}

interface PairDef {
  circle: string;
state: string;
  rto: number[];
  km: number;
tonnes: number;
  vehicles: number;
  fwd: Sched;
  rev: Sched;
}

const s = (no: string, from: CityName, dep: string, via: [CityName, string, string][], to: CityName, arr: string): Sched => ({ no, from, dep, via, to, arr });

const PAIRS: PairDef[] = [
  { circle: 'Delhi', state: 'DL', rto: [1, 2, 4, 6, 8, 10, 12], km: 1043, tonnes: 10, vehicles: 10,
    fwd: s('1001', 'Delhi', '04:00', [['Agra', '09:00', '10:00'], ['Sagar', '21:00', '22:00']], 'Nagpur', '06:00'),
    rev: s('2002', 'Nagpur', '12:00', [['Sagar', '20:00', '21:00'], ['Agra', '08:00', '09:00']], 'Delhi', '14:00') },
  { circle: 'Delhi', state: 'DL', rto: [1, 3, 5, 7, 9, 11], km: 1043, tonnes: 14, vehicles: 8,
    fwd: s('10001', 'Delhi', '05:00', [['Gwalior', '13:00', '14:00'], ['Sagar', '22:00', '23:00']], 'Nagpur', '07:00'),
    rev: s('20002', 'Nagpur', '14:00', [['Sagar', '20:00', '22:00'], ['Gwalior', '06:00', '07:00']], 'Delhi', '16:00') },
  { circle: 'Delhi', state: 'DL', rto: [1, 2, 4, 8, 9, 13], km: 2053, tonnes: 9, vehicles: 28,
    fwd: s('1005', 'Delhi', '03:00', [['Lucknow', '12:00', '13:00'], ['Muzaffarpur', '03:00', '04:00'], ['Siliguri', '15:00', '16:00']], 'Guwahati', '06:00'),
    rev: s('2005', 'Guwahati', '00:00', [['Siliguri', '14:00', '15:00'], ['Muzaffarpur', '02:00', '03:00'], ['Lucknow', '17:00', '18:00']], 'Delhi', '03:00') },
  { circle: 'Delhi', state: 'DL', rto: [1, 2, 5, 6, 10, 14], km: 588, tonnes: 9, vehicles: 10,
    fwd: s('1030', 'Delhi', '05:00', [['Ambala', '09:00', '10:00'], ['Ludhiana', '12:00', '13:00'], ['Pathankot', '17:00', '18:00']], 'Jammu', '21:00'),
    rev: s('2031', 'Jammu', '23:00', [['Pathankot', '02:00', '03:00'], ['Ludhiana', '07:00', '08:00'], ['Ambala', '10:00', '11:00']], 'Delhi', '15:00') },
  { circle: 'Maharashtra', state: 'MH', rto: [12, 14, 31, 4, 2, 20, 15], km: 865, tonnes: 7, vehicles: 13,
    fwd: s('1003', 'Mumbai', '07:00', [['Pune', '11:00', '12:00'], ['Ahmednagar', '15:00', '15:15'], ['Aurangabad', '18:00', '19:00'], ['Amravati', '02:00', '02:15']], 'Nagpur', '06:00'),
    rev: s('2004', 'Nagpur', '10:00', [['Amravati', '13:00', '13:15'], ['Aurangabad', '20:00', '20:15'], ['Ahmednagar', '23:00', '23:10'], ['Pune', '03:00', '03:50']], 'Mumbai', '09:30') },
  { circle: 'Maharashtra', state: 'MH', rto: [43, 4, 12, 46, 14, 3], km: 999, tonnes: 7, vehicles: 13,
    fwd: s('1010', 'Mumbai', '05:00', [['Pune', '09:00', '10:00'], ['Belagavi', '17:00', '17:30'], ['Hubballi', '20:00', '21:00']], 'Bengaluru', '06:00'),
    rev: s('2010', 'Bengaluru', '04:00', [['Hubballi', '13:00', '14:00'], ['Belagavi', '16:30', '17:00'], ['Pune', '00:00', '01:00']], 'Mumbai', '05:00') },
  { circle: 'Karnataka', state: 'KA', rto: [1, 5, 3, 9, 51, 53], km: 1070, tonnes: 14, vehicles: 12,
    fwd: s('1002', 'Bengaluru', '10:00', [['Hyderabad', '21:00', '22:00']], 'Nagpur', '10:00'),
    rev: s('2001', 'Nagpur', '06:00', [['Hyderabad', '18:00', '19:00']], 'Bengaluru', '06:00') },
  { circle: 'Karnataka', state: 'KA', rto: [1, 4, 5, 2, 50, 41], km: 556, tonnes: 5, vehicles: 10,
    fwd: s('1042', 'Bengaluru', '13:00', [['Salem', '19:00', '20:00'], ['Coimbatore', '00:00', '01:00'], ['Thrissur', '03:50', '04:35']], 'Kochi', '06:45'),
    rev: s('2042', 'Kochi', '21:15', [['Thrissur', '23:25', '00:10'], ['Coimbatore', '03:00', '04:00'], ['Salem', '08:00', '09:00']], 'Bengaluru', '15:00') },
  { circle: 'Tamil Nadu', state: 'TN', rto: [9, 10, 22, 37, 38, 4, 7], km: 506, tonnes: 7, vehicles: 6,
    fwd: s('121', 'Chennai', '22:00', [['Salem', '04:00', '05:00']], 'Coimbatore', '10:00'),
    rev: s('222', 'Coimbatore', '07:00', [['Salem', '10:00', '11:00']], 'Chennai', '19:00') },
  { circle: 'Tamil Nadu', state: 'TN', rto: [9, 6, 22, 11, 58, 72, 74], km: 769, tonnes: 7, vehicles: 17,
    fwd: s('1041', 'Chennai', '23:00', [['Trichy', '06:00', '07:00'], ['Madurai', '10:00', '10:30'], ['Tirunelveli', '13:45', '14:15'], ['Nagercoil', '16:30', '16:45']], 'Thiruvananthapuram', '19:00'),
    rev: s('2041', 'Thiruvananthapuram', '23:00', [['Nagercoil', '01:00', '01:15'], ['Tirunelveli', '03:30', '03:45'], ['Madurai', '08:00', '09:00'], ['Trichy', '12:00', '13:00']], 'Chennai', '20:00') },
  { circle: 'West Bengal', state: 'WB', rto: [2, 4, 6, 7, 10, 20, 26], km: 1245, tonnes: 9, vehicles: 16,
    fwd: s('1004', 'Nagpur', '11:00', [['Raipur', '18:00', '19:00'], ['Bhubaneswar', '09:00', '10:00']], 'Kolkata', '21:00'),
    rev: s('2003', 'Kolkata', '21:00', [['Bhubaneswar', '08:00', '09:00'], ['Raipur', '23:00', '00:00']], 'Nagpur', '07:00') },
  { circle: 'West Bengal', state: 'WB', rto: [2, 4, 6, 7, 11, 12, 23], km: 1032, tonnes: 9, vehicles: 12,
    fwd: s('1011', 'Kolkata', '00:00', [['Siliguri', '15:00', '16:00']], 'Guwahati', '06:00'),
    rev: s('2011', 'Guwahati', '02:00', [['Siliguri', '16:00', '17:00']], 'Kolkata', '08:00') },
  { circle: 'Telangana', state: 'TS', rto: [9, 7, 8, 12, 13, 10], km: 1095, tonnes: 5, vehicles: 12,
    fwd: s('1051', 'Hyderabad', '03:00', [['Vijayawada', '09:00', '10:00'], ['Visakhapatnam', '19:00', '20:00']], 'Bhubaneswar', '08:00'),
    rev: s('2050', 'Bhubaneswar', '11:00', [['Visakhapatnam', '23:00', '00:00'], ['Vijayawada', '09:00', '10:00']], 'Hyderabad', '16:00') },
  { circle: 'Bihar', state: 'BR', rto: [1, 2, 3, 6, 4, 14, 24], km: 1079, tonnes: 9, vehicles: 12,
    fwd: s('1006', 'Delhi', '05:00', [['Bareilly', '11:00', '12:00'], ['Lucknow', '18:00', '19:00'], ['Prayagraj', '00:00', '01:00']], 'Patna', '12:00'),
    rev: s('2007', 'Patna', '20:00', [['Prayagraj', '07:00', '08:00'], ['Lucknow', '13:00', '14:00'], ['Bareilly', '20:00', '21:00']], 'Delhi', '03:00') },
  { circle: 'Gujarat', state: 'GJ', rto: [1, 5, 6, 27, 3, 18], km: 960, tonnes: 9, vehicles: 10,
    fwd: s('1008', 'Delhi', '05:00', [['Jaipur', '11:00', '12:00'], ['Ajmer', '16:00', '17:00']], 'Ahmedabad', '04:00'),
    rev: s('2009', 'Ahmedabad', '02:00', [['Ajmer', '13:00', '14:00'], ['Jaipur', '18:00', '19:00']], 'Delhi', '01:00') },
  { circle: 'Rajasthan', state: 'RJ', rto: [14, 45, 20, 27, 19, 7], km: 672, tonnes: 5, vehicles: 7,
    fwd: s('1055', 'Jaipur', '23:30', [['Ajmer', '02:30', '03:30'], ['Udaipur', '08:30', '09:00']], 'Ahmedabad', '15:00'),
    rev: s('2055', 'Ahmedabad', '09:00', [['Udaipur', '15:00', '15:30'], ['Ajmer', '21:30', '22:00']], 'Jaipur', '01:00') },
  { circle: 'Punjab', state: 'PB', rto: [10, 8, 2, 3, 11, 65], km: 308, tonnes: 7, vehicles: 6,
    fwd: s('133', 'Ludhiana', '02:30', [], 'Delhi', '10:30'),
    rev: s('233', 'Delhi', '00:15', [], 'Ludhiana', '08:15') },
  { circle: 'Madhya Pradesh', state: 'MP', rto: [4, 9, 20, 15, 28, 11], km: 814, tonnes: 5, vehicles: 9,
    fwd: s('1052', 'Ahmedabad', '00:00', [['Vadodara', '02:30', '03:30'], ['Indore', '10:30', '11:30'], ['Bhopal', '16:30', '17:30']], 'Sagar', '21:30'),
    rev: s('2053', 'Sagar', '23:00', [['Bhopal', '03:00', '04:00'], ['Indore', '09:00', '10:00'], ['Vadodara', '17:00', '18:00']], 'Ahmedabad', '20:30') },
  { circle: 'Andhra Pradesh', state: 'AP', rto: [39, 16, 5, 7, 37, 28], km: 452, tonnes: 9, vehicles: 6,
    fwd: s('1044', 'Chennai', '22:00', [['Nellore', '02:00', '03:00'], ['Ongole', '05:00', '06:00']], 'Vijayawada', '09:00'),
    rev: s('2044', 'Vijayawada', '10:00', [['Ongole', '13:00', '14:00'], ['Nellore', '16:00', '17:00']], 'Chennai', '21:00') },
  { circle: 'Kerala', state: 'KL', rto: [1, 7, 8, 11, 14, 22, 59], km: 550, tonnes: 5, vehicles: 10,
    fwd: s('1043', 'Thiruvananthapuram', '23:00', [['Kochi', '05:00', '05:30'], ['Thrissur', '07:30', '08:00'], ['Kozhikode', '12:00', '13:00'], ['Kannur', '15:00', '15:30']], 'Mangaluru', '21:00'),
    rev: s('2043', 'Mangaluru', '23:00', [['Kannur', '04:30', '05:00'], ['Kozhikode', '07:00', '08:00'], ['Thrissur', '12:00', '12:30'], ['Kochi', '14:00', '14:30']], 'Thiruvananthapuram', '21:30') },
  { circle: 'Assam', state: 'AS', rto: [1, 2, 3, 6, 25, 5], km: 488, tonnes: 5, vehicles: 10,
    fwd: s('1012', 'Guwahati', '08:00', [['Jorhat', '16:00', '17:00']], 'Tinsukia', '23:00'),
    rev: s('2012', 'Tinsukia', '00:00', [['Jorhat', '06:00', '07:00']], 'Guwahati', '15:00') },
  { circle: 'Punjab', state: 'PB', rto: [2, 8, 10, 3], km: 140, tonnes: 5, vehicles: 6,
    fwd: s('134', 'Amritsar', '06:00', [['Jalandhar', '08:30', '09:00']], 'Ludhiana', '11:00'),
    rev: s('234', 'Ludhiana', '13:00', [['Jalandhar', '15:00', '15:30']], 'Amritsar', '18:00') },
  { circle: 'Assam', state: 'AS', rto: [1, 2, 3, 6], km: 340, tonnes: 5, vehicles: 8,
    fwd: s('1013', 'Guwahati', '06:00', [['Nagaon', '08:30', '09:00']], 'Silchar', '16:30'),
    rev: s('2013', 'Silchar', '07:00', [['Nagaon', '14:00', '14:30']], 'Guwahati', '17:00') },
  { circle: 'Andhra Pradesh', state: 'AP', rto: [16, 39, 5, 7], km: 350, tonnes: 7, vehicles: 6,
    fwd: s('1045', 'Vijayawada', '05:00', [['Rajahmundry', '08:30', '09:00']], 'Visakhapatnam', '13:00'),
    rev: s('2045', 'Visakhapatnam', '15:00', [['Rajahmundry', '19:00', '19:30']], 'Vijayawada', '22:30') },
  { circle: 'Rajasthan', state: 'RJ', rto: [14, 45, 19, 20], km: 340, tonnes: 7, vehicles: 7,
    fwd: s('1056', 'Jaipur', '06:00', [['Ajmer', '08:30', '09:00']], 'Jodhpur', '13:00'),
    rev: s('2056', 'Jodhpur', '15:00', [['Ajmer', '19:00', '19:30']], 'Jaipur', '22:00') },
  { circle: 'Madhya Pradesh', state: 'MP', rto: [4, 20, 15, 9], km: 330, tonnes: 7, vehicles: 7,
    fwd: s('1054', 'Bhopal', '07:00', [['Sagar', '10:30', '11:00']], 'Jabalpur', '14:30'),
    rev: s('2054', 'Jabalpur', '16:00', [['Sagar', '19:30', '20:00']], 'Bhopal', '23:30') },
  { circle: 'Telangana', state: 'TS', rto: [9, 7, 8, 12], km: 275, tonnes: 7, vehicles: 8,
    fwd: s('1057', 'Hyderabad', '22:00', [['Khammam', '01:30', '02:00']], 'Vijayawada', '05:00'),
    rev: s('2057', 'Vijayawada', '08:00', [['Khammam', '10:00', '10:30']], 'Hyderabad', '13:30') },
  { circle: 'Bihar', state: 'BR', rto: [1, 2, 3, 6], km: 105, tonnes: 5, vehicles: 8,
    fwd: s('1070', 'Patna', '06:00', [], 'Gaya', '09:00'),
    rev: s('2070', 'Gaya', '11:00', [], 'Patna', '14:00') },
  { circle: 'Gujarat', state: 'GJ', rto: [1, 5, 6, 27], km: 265, tonnes: 7, vehicles: 7,
    fwd: s('1058', 'Ahmedabad', '07:00', [['Vadodara', '09:30', '10:00']], 'Surat', '12:30'),
    rev: s('2058', 'Surat', '14:30', [['Vadodara', '17:00', '17:30']], 'Ahmedabad', '20:00') },
  { circle: 'Kerala', state: 'KL', rto: [7, 8, 9, 11], km: 200, tonnes: 5, vehicles: 6,
    fwd: s('1046', 'Kochi', '06:00', [['Palakkad', '09:00', '09:30']], 'Coimbatore', '11:30'),
    rev: s('2046', 'Coimbatore', '13:30', [['Palakkad', '15:30', '16:00']], 'Kochi', '19:00') },
];

type Region = 'north' | 'west' | 'south' | 'east' | 'northeast';

const CIRCLE_REGION: Record<string, Region> = {
  Delhi: 'north',
  Punjab: 'north',
  Rajasthan: 'north',
  Bihar: 'east',
  'West Bengal': 'east',
  Assam: 'northeast',
  Maharashtra: 'west',
  Gujarat: 'west',
  'Madhya Pradesh': 'west',
  Karnataka: 'south',
  'Tamil Nadu': 'south',
  Telangana: 'south',
  'Andhra Pradesh': 'south',
  Kerala: 'south',
};

const FIRST: Record<Region, string[]> = {
  north: ['Ramesh', 'Sunil', 'Mohd.', 'Harpreet', 'Vijay', 'Anil', 'Rajesh', 'Deepak', 'Suresh', 'Imran', 'Manoj', 'Kuldeep', 'Gurmeet', 'Satnam', 'Jaswant', 'Naresh', 'Mahesh', 'Pradeep', 'Rakesh', 'Sanjay', 'Balwinder', 'Ajay', 'Tarun', 'Yogesh', 'Dinesh', 'Hari Om', 'Pawan', 'Irfan', 'Shakeel', 'Lakhwinder'],
  west: ['Santosh', 'Ganesh', 'Prakash', 'Sachin', 'Vitthal', 'Nitin', 'Bhushan', 'Rahul', 'Dilip', 'Ashok', 'Kiran', 'Sandeep', 'Mayur', 'Jignesh', 'Hitesh', 'Bharat', 'Kamlesh', 'Dharmesh', 'Ramesh', 'Mukesh', 'Pravin', 'Sunil', 'Vikas', 'Shankar', 'Datta', 'Amit', 'Yusuf', 'Rafiq', 'Nilesh', 'Anand'],
  south: ['Murugan', 'Karthik', 'Senthil', 'Ravi', 'Selvam', 'Venkatesh', 'Srinivas', 'Nagaraj', 'Manjunath', 'Basavaraj', 'Suresh', 'Prakash', 'Anwar', 'Shaji', 'Biju', 'Sudhakaran', 'Rajan', 'Krishna', 'Mahesh', 'Ramana', 'Narayana', 'Kumar', 'Arun', 'Saravanan', 'Mohan', 'Jayaram', 'Vinod', 'Santhosh', 'Abdul', 'Anil'],
  east: ['Subhash', 'Biswajit', 'Tapan', 'Sudip', 'Pintu', 'Ratan', 'Kamal', 'Dilip', 'Arup', 'Sankar', 'Manoj', 'Santosh', 'Rajkumar', 'Ranjit', 'Md.', 'Sanjay', 'Pramod', 'Umesh', 'Bhola', 'Sukhdev', 'Gautam', 'Debasis', 'Prabir', 'Naresh', 'Dhananjay', 'Ashok', 'Raju', 'Mithun', 'Alok', 'Vinod'],
  northeast: ['Bhaskar', 'Pranjal', 'Dipak', 'Rupam', 'Jitu', 'Nabin', 'Hemanta', 'Anup', 'Mrinal', 'Kamal', 'Biju', 'Ratul', 'Dhiraj', 'Manab', 'Probin', 'Sanjib', 'Tarun', 'Pulak', 'Nayan', 'Arun', 'Md.', 'Rafiqul', 'Joy', 'Bikash', 'Ranjan', 'Lakhi', 'Ajit', 'Ibomcha', 'Tasha', 'Kuldeep'],
};
const LAST: Record<Region, string[]> = {
  north: ['Kumar', 'Yadav', 'Arif', 'Singh', 'Sharma', 'Chauhan', 'Meena', 'Tiwari', 'Pal', 'Khan', 'Verma', 'Rana', 'Gill', 'Saini', 'Rawat', 'Gurjar', 'Bisht', 'Dhillon', 'Choudhary', 'Mishra', 'Ansari', 'Bhati', 'Kataria', 'Negi', 'Jat', 'Sandhu', 'Malik', 'Dahiya', 'Thakur', 'Gupta'],
  west: ['Patil', 'Jadhav', 'Shinde', 'Pawar', 'More', 'Gaikwad', 'Kale', 'Chavan', 'Deshmukh', 'Bhosale', 'Solanki', 'Parmar', 'Rathod', 'Makwana', 'Vaghela', 'Thakkar', 'Dubey', 'Patel', 'Shaikh', 'Pathan', 'Nikam', 'Kadam', 'Mane', 'Sawant', 'Raut', 'Jha', 'Chouhan', 'Baghel', 'Lodhi', 'Yadav'],
  south: ['Kumar', 'Reddy', 'Naidu', 'Gowda', 'Nair', 'Pillai', 'Shetty', 'Rao', 'Murthy', 'Babu', 'Raju', 'Menon', 'Hegde', 'Naik', 'Prasad', 'Varma', 'Chandran', 'Subramanian', 'Pandian', 'Ali', 'Khan', 'Mathew', 'George', 'Achari', 'Goud', 'Yadav', 'Lingam', 'Velu', 'Rajan', 'Swamy'],
  east: ['Das', 'Mondal', 'Ghosh', 'Sarkar', 'Roy', 'Mahato', 'Singh', 'Yadav', 'Prasad', 'Paswan', 'Mandal', 'Ahmed', 'Shaikh', 'Sahoo', 'Behera', 'Mishra', 'Rajak', 'Mahto', 'Kumar', 'Thakur', 'Pramanik', 'Biswas', 'Halder', 'Pal', 'Sinha', 'Ram', 'Chowdhury', 'Majhi', 'Dey', 'Jha'],
  northeast: ['Das', 'Borah', 'Gogoi', 'Hazarika', 'Saikia', 'Baruah', 'Deka', 'Nath', 'Kalita', 'Bora', 'Sarma', 'Dutta', 'Rabha', 'Boro', 'Ali', 'Hussain', 'Singh', 'Chetry', 'Rai', 'Thapa', 'Ahmed', 'Phukan', 'Barman', 'Khan', 'Mili', 'Sonowal', 'Neog', 'Teron', 'Pegu', 'Handique'],
};

function driverNames(region: Region): { first: string[]; last: string[] } {
  return { first: FIRST[region], last: LAST[region] };
}
const CONTRACTORS: Record<string, string[]> = {
  Delhi: ['Bharat Roadlines Pvt Ltd', 'Shiv Shakti Transport Co.', 'Rajdhani Carriers', 'Mahavir Logistics', 'Kisan Freight Services'],
  Punjab: ['Guru Nanak Roadways', 'Sahib Transport Co.', 'Malwa Carriers'],
  Rajasthan: ['Marwar Transport Co.', 'Aravali Roadlines', 'Shree Karni Carriers'],
  Bihar: ['Maa Janki Transport', 'Magadh Roadways', 'Gangotri Carriers'],
  'West Bengal': ['Banga Transport Corporation', 'Hooghly Roadlines', 'Sundarban Carriers', 'Shree Durga Logistics'],
  Assam: ['Brahmaputra Transport Co.', 'Kaziranga Roadways', 'Northeast Carriers'],
  Maharashtra: ['Sahyadri Roadlines', 'Jai Malhar Transport', 'Konkan Carriers Pvt Ltd', 'Deccan Freight Lines'],
  Gujarat: ['Saurashtra Transport Co.', 'Narmada Roadlines', 'Shree Ambika Carriers'],
  'Madhya Pradesh': ['Malwa Motor Transport', 'Vindhya Roadways', 'Narmada Carriers'],
  Karnataka: ['Kaveri Transport Co.', 'Sri Manjunatha Roadlines', 'Mysore Carriers', 'Malnad Freight Services'],
  'Tamil Nadu': ['Sri Murugan Transport', 'Kongu Roadlines', 'Cauvery Carriers', 'Thirumala Logistics'],
  Telangana: ['Sri Lakshmi Roadways', 'Godavari Transport Co.', 'Deccan Cargo Carriers'],
  'Andhra Pradesh': ['Krishna Roadlines', 'Sri Venkateswara Transport', 'Coastal Carriers'],
  Kerala: ['Malabar Transport Co.', 'Kerala Roadlines', 'Periyar Carriers'],
};

const VEHICLE_BY_TONNES = (t: number): string =>
  t <= 3 ? 'Tata 407 (closed van)'
  : t <= 5 ? 'Eicher Pro 2059 (closed van)'
  : t <= 7 ? 'Tata 1109 (closed container)'
  : t <= 10 ? 'Ashok Leyland 1920 (container)'
  : 'Tata Signa 1923 (container)';
const KEY = 'dop.shareRequests.v2';
const MIN_FREE_SHARE = 0.4;
const OFFER_AHEAD_MS = 14 * 3_600_000;
function plannedLoadKg(tripId: string, capacityKg: number): number | null {
  let h = 2166136261;
  const s = tripId + ':load';
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h >>>= 0;
  if (h % 10 === 0) return null;
  const u = ((h >>> 4) % 1000) / 1000;
  return Math.round((capacityKg * (0.1 + 0.86 * Math.pow(u, 0.7))) / 5) * 5;
}

function availLoad(): ShareRequest[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw);
      if (Array.isArray(v)) return v as ShareRequest[];
    }
  } catch {
    /* start empty */
  }
  return [];
}

function availSave(rows: ShareRequest[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(rows));
  } catch {
    /* the change lasts until the page is reloaded */
  }
}

function availSlice<T>(rows: T[], q: PageQuery): Page<T> {
  const size = Math.max(1, Math.min(100, q.size));
  const page = Math.max(0, q.page);
  return { rows: rows.slice(page * size, page * size + size), total: rows.length, page, size };
}

const departure = (t: DopTrip): number => t.stops[0].expectedDeparture ?? t.stops[0].scheduledDeparture ?? 0;
const arrival = (t: DopTrip): number => {
  const s = t.stops[t.stops.length - 1];
  return s.expectedArrival ?? s.scheduledArrival ?? 0;
};

function mockAvailable(trips: DopTrip[], vehicles: DopVehicle[], q: AvailableQuery, now: number): AvailableList {
  const requests = availLoad();
  const taken = (tripId: string): number =>
    requests.filter(r => r.tripId === tripId && (r.status === 'approved' || r.status === 'booked')).reduce((a, r) => a + r.loadKg, 0);
  const statusOf = (tripId: string): AvailableStatus => {
    const mine = requests.filter(r => r.tripId === tripId);
    if (mine.some(r => r.status === 'booked')) return 'booked';
    return mine.some(r => r.status === 'requested' || r.status === 'approved') ? 'requested' : 'available';
  };

  const seen = new Set<string>();
  const all: AvailableVehicle[] = [];
  for (const t of [...trips].sort((a, b) => departure(a) - departure(b))) {
    if (t.state === 'completed' || !t.capacityKg || seen.has(t.vehicleId) || arrival(t) <= now) continue;
    if (t.state === 'scheduled' && departure(t) - now > OFFER_AHEAD_MS) continue;
    const load = t.loadKg ?? (t.state === 'scheduled' ? plannedLoadKg(t.id, t.capacityKg) : null);
    if (load == null) continue; // load not received from IT 2.0: not offered
    const free = t.capacityKg - load;
    if (free < t.capacityKg * MIN_FREE_SHARE) continue;
    const v = vehicles.find(x => x.id === t.vehicleId);
    seen.add(t.vehicleId);
    all.push({
      tripId: t.id,
      vehicleId: t.vehicleId,
      regNo: t.regNo,
      routeId: t.routeId,
      routeName: t.routeName,
      from: t.from,
      to: t.to,
      vehicleType: v?.vehicleType ?? 'Closed van',
      capacityKg: t.capacityKg,
      loadKg: load,
      freeKg: Math.max(0, free - taken(t.id)),
      freeFrom: Math.max(now, departure(t)),
      freeUntil: arrival(t),
      circle: v?.circle ?? '',
      mmsContact: `MMS in-charge, ${v?.circle ?? 'circle'}`,
      status: statusOf(t.id),
    });
  }

  const rows = all.filter(r => (!q.routeId || r.routeId === q.routeId) && (!q.circle || r.circle === q.circle) && r.freeKg >= (q.minFreeKg || 0));
  return {
    ...availSlice(rows, q),
    counts: {
      vehicles: all.filter(r => r.status === 'available').length,
      freeKg: all.filter(r => r.status === 'available').reduce((a, r) => a + r.freeKg, 0),
      openRequests: requests.filter(r => r.status === 'requested' || r.status === 'approved').length,
    },
    circles: [...new Set(all.map(r => r.circle))].sort(),
  };
}
function seedShareRequests(vehicles: DopVehicle[], now: number): void {
  try {
    if (localStorage.getItem(KEY) !== null || vehicles.length === 0) return;
  } catch {
    return;
  }
  const customers: [string, string, string, string, string][] = [
    ['Shree Textiles Pvt Ltd', 'Mahesh Agarwal', '+91 98110 20431', 'Textile market godown', 'Dealer shop'],
    ['Bharat Books Distribution', 'Neelam Verma', '+91 99100 55218', 'Publisher warehouse', 'Book depot'],
    ['Kisan Agro Foods', 'Sandeep Patil', '+91 98220 41077', 'Cold store gate', 'Retail hub'],
    ['Sai Pharma Logistics', 'Dr. R. Menon', '+91 94470 31822', 'Pharma depot', 'District stockist'],
    ['Delta Handicrafts Exports', 'Farah Ansari', '+91 97170 88345', 'Craft cooperative', 'Export packer'],
    ['Southern Spices Co.', 'K. Venkatesh', '+91 98840 66120', 'Spice market', 'Wholesale dealer'],
    ['Maa Sharda Publications', 'Alok Mishra', '+91 99350 17609', 'Print press', 'Bookshop chain'],
    ['Gupta Electronics', 'Pankaj Gupta', '+91 98730 90412', 'Showroom store', 'Service centre'],
  ];
  const statuses: ShareStatus[] = ['requested', 'requested', 'approved', 'approved', 'booked', 'booked', 'rejected', 'rejected'];
  const rows: ShareRequest[] = customers.map(([customer, contactPerson, phone, pickup, drop], n) => {
    const v = vehicles[(n * 37 + 11) % vehicles.length];
    const ends = v.routeName.split(' (')[0].split(' - ');
    const t0 = now - (n + 1) * 5 * 3_600_000;
    const status = statuses[n];
    const loadKg = 300 + n * 120;
    const history: ShareRequest['history'] = [{ at: t0, by: 'Customer desk', text: `Request received from ${customer} for ${loadKg} kg` }];
    if (status !== 'requested') history.push({ at: t0 + 3_600_000, by: 'MMS in-charge', text: status === 'rejected' ? 'Rejected: the vehicle is needed for departmental mail' : 'Approved' });
    if (status === 'booked') history.push({ at: t0 + 2 * 3_600_000, by: 'MMS in-charge', text: 'Booked' });
    const need = new Date(now + (n + 1) * 3_600_000 * 6);
    const pad = (x: number): string => String(x).padStart(2, '0');
    return {
      id: `SR-SEED-${n}`,
      code: `SR-${1001 + n}`,
      tripId: `SEED-${v.id}-${n}`,
      vehicleId: v.id,
      regNo: v.regNo,
      routeName: v.routeName,
      from: ends[0],
      to: ends[ends.length - 1],
      customer,
      contactPerson,
      phone,
      loadKg,
      pickup,
      drop,
      needBy: `${need.getFullYear()}-${pad(need.getMonth() + 1)}-${pad(need.getDate())}T${pad(need.getHours())}:00`,
      note: '',
      status,
      requestedAt: t0,
      history,
    };
  });
  availSave(rows);
}

function mockShareRequests(): ShareRequest[] {
  return availLoad().sort((a, b) => b.requestedAt - a.requestedAt);
}

function mockCreateShareRequest(
  input: NewShareRequest,
  trips: DopTrip[],
  vehicles: DopVehicle[],
  now: number,
  by: string
): ShareRequest {
  const row = mockAvailable(trips, vehicles, { page: 0, size: 100, routeId: '', circle: '', minFreeKg: 0 }, now).rows.find(
    r => r.tripId === input.tripId
  );
  if (!row) throw new Error('This vehicle is no longer available.');
  if (row.status === 'booked') throw new Error('This vehicle is already booked.');
  if (!(input.loadKg > 0) || input.loadKg > row.freeKg) throw new Error(`The load must be between 1 and ${row.freeKg} kg.`);
  const all = availLoad();
  const req: ShareRequest = {
    id: `SR-${Date.now()}`,
    code: `SR-${1001 + all.length}`,
    tripId: row.tripId,
    vehicleId: row.vehicleId,
    regNo: row.regNo,
    routeName: row.routeName,
    from: row.from,
    to: row.to,
    customer: input.customer.trim(),
    contactPerson: input.contactPerson.trim(),
    phone: input.phone.trim(),
    loadKg: input.loadKg,
    pickup: input.pickup.trim(),
    drop: input.drop.trim(),
    needBy: input.needBy,
    note: input.note.trim(),
    status: 'requested',
    requestedAt: now,
    history: [{ at: now, by, text: `Request received from ${input.customer.trim()} for ${input.loadKg} kg` }],
  };
  availSave([...all, req]);
  return req;
}

const NEXT: Record<Exclude<ShareActionKind, 'note'>, { from: ShareStatus[]; to: ShareStatus; text: string }> = {
  approve: { from: ['requested'], to: 'approved', text: 'Approved' },
  reject: { from: ['requested', 'approved'], to: 'rejected', text: 'Rejected' },
  book: { from: ['approved'], to: 'booked', text: 'Booked' },
};

function mockShareAction(id: string, kind: ShareActionKind, text: string, now: number, by: string): ShareRequest {
  const all = availLoad();
  const r = all.find(x => x.id === id);
  if (!r) throw new Error('This request was not found.');
  if (kind === 'note') {
    r.history.push({ at: now, by, text: `Note: ${text}` });
  } else {
    const step = NEXT[kind];
    if (!step.from.includes(r.status)) throw new Error(`A request that is ${r.status} cannot be changed this way.`);
    r.status = step.to;
    r.history.push({ at: now, by, text: text ? `${step.text}: ${text}` : step.text });
  }
  availSave(all);
  return r;
}
function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function periodFrom(period: DashPeriod, now: number, customFrom?: string): number {
  if (period === 'custom' && customFrom) {
    const t = new Date(`${customFrom}T00:00:00`).getTime();
    if (!isNaN(t)) return t;
  }
  const days = period === 'today' ? 0 : period === '7d' ? 6 : 29;
  return startOfDay(now) - days * DAY;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function r01(s: string): number {
  let h = hash(s);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const pct = (a: number, b: number): number => (b === 0 ? 0 : Math.round((a / b) * 1000) / 10);
const avg = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const dep = (t: DopTrip): number => (t.stops[0].expectedDeparture ?? t.stops[0].scheduledDeparture ?? 0) as number;
const dayLabel = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getDate()).padStart(2, '0')} ${d.toLocaleString('en-GB', { month: 'short' })}`;
};
function buckets(trips: DopTrip[], from: number, now: number, period: DashPeriod): { label: string; trips: DopTrip[] }[] {
  const step = period === 'today' ? 3 * HOUR : DAY;
  const out: { label: string; trips: DopTrip[] }[] = [];
  for (let t = from; t <= now; t += step) {
    const label = period === 'today' ? `${String(new Date(t).getHours()).padStart(2, '0')}:00` : dayLabel(t);
    out.push({ label, trips: [] });
  }
  for (const trip of trips) {
    const i = Math.floor((dep(trip) - from) / step);
    if (out[i]) out[i].trips.push(trip);
  }
  return out;
}

function buildKpis(d: ReportData, period: DashPeriod, now: number, customFrom?: string, customTo?: string): KpiSet {
  const s = dopSettings();
  const trips = d.trips;
  const from = periodFrom(period, now, customFrom);
  const minutes = Math.max(1, (Math.min(d.to, now) - from) / MIN);
  const total = d.vehicles.length;
  const active = d.vehicles.filter(v => v.status !== 'offline').length;
  const onTripIds = new Set(trips.filter(t => t.state === 'running').map(t => t.vehicleId));
  const usedIds = new Set(trips.map(t => t.vehicleId));

  const onTime = trips.filter(t => t.delayMin <= s.onTimeGraceMin).length;
  const withLoad = trips.filter(t => t.loadKg != null && t.capacityKg);
  const dev = trips.filter(t => t.deviationKm !== null);

  const routeDev = new Map<string, number>();
  dev.forEach(t => routeDev.set(t.routeName, (routeDev.get(t.routeName) ?? 0) + 1));

  const b = buckets(trips, from, now, period);
  const onTimeSeries = b.map(x => ({
    label: x.label,
    value: x.trips.length ? pct(x.trips.filter(t => t.delayMin <= s.onTimeGraceMin).length, x.trips.length) : 0,
  }));
  const delaySeries = b.map(x => ({ label: x.label, value: Math.round(avg(x.trips.map(t => Math.max(0, t.delayMin)))) }));
  const stopByVeh = new Map<string, { stops: number; totalMin: number }>();
  let stopCount = 0;
  let stopMin = 0;
  const regOf = new Map(d.vehicles.map(v => [v.id, v.regNo] as const));
  for (const t of trips) {
    const f = d.facts[t.id];
    if (!f) continue;
    const row = stopByVeh.get(t.vehicleId) ?? { stops: 0, totalMin: 0 };
    for (const h of f.halts) {
      const m = (h.end - h.start) / MIN;
      row.stops++;
      row.totalMin += m;
      stopCount++;
      stopMin += m;
    }
    stopByVeh.set(t.vehicleId, row);
  }
  const byType = new Map<string, number>();
  const bySeverity: Record<AlertSeverity, number> = { critical: 0, warning: 0 };
  d.alerts.forEach(a => {
    byType.set(ALERT_LABEL[a.type], (byType.get(ALERT_LABEL[a.type]) ?? 0) + 1);
    bySeverity[a.severity]++;
  });
  const uptime = d.vehicles
    .map(v => ({
      regNo: v.regNo,
      silentMin: Math.round(d.offlineMin[v.id] ?? 0),
      uptimePct: Math.max(0, Math.round((100 - ((d.offlineMin[v.id] ?? 0) / minutes) * 100) * 10) / 10),
    }))
    .sort((a, c) => a.uptimePct - c.uptimePct);
  const drivers = new Map<string, { km: number; speed: number; harsh: number; idle: number }>();
  const driverOf = new Map(d.vehicles.map(v => [v.id, v.driverName] as const));
  for (const t of trips) {
    const f = d.facts[t.id];
    if (!f) continue;
    const name = driverOf.get(t.vehicleId) ?? t.driverName ?? 'Unknown';
    const x = drivers.get(name) ?? { km: 0, speed: 0, harsh: 0, idle: 0 };
    x.km += f.distanceKm;
    x.speed += f.overspeedCount;
    x.harsh += f.harshBraking + f.harshAccel + f.rashTurn;
    x.idle += f.halts.reduce((n, h) => n + (h.end - h.start) / MIN, 0);
    drivers.set(name, x);
  }
  const scored: DashDriver[] = [...drivers.entries()]
    .filter(([, x]) => x.km >= 20)
    .map(([name, x]) => ({
      name,
      score: Math.max(0, Math.round((100 - ((x.speed * 2 + x.harsh * 2 + x.idle * 0.1) / x.km) * 100) * 10) / 10),
      speeding: x.speed,
      harsh: x.harsh,
      idlingMin: Math.round(x.idle),
    }))
    .sort((a, c) => a.score - c.score);
  const maint = d.vehicles
    .filter(v => r01('m' + v.id) < 0.22)
    .map(v => {
      const days = Math.round(r01('d' + v.id) * 24) - 8;
      return {
        regNo: v.regNo,
        what: r01('w' + v.id) < 0.5 ? 'Periodic service' : 'Tyre and brake check',
        due: days < 0 ? `${-days} days ago` : days === 0 ? 'Today' : `in ${days} days`,
        overdueDays: days < 0 ? -days : 0,
        sort: days,
      };
    })
    .sort((a, c) => a.sort - c.sort);

  return {
    period,
    periodLabel: periodLabel(period, customFrom, customTo),
    fleet: {
      total,
      active,
      inactive: total - active,
      onTrip: onTripIds.size,
      offTrip: total - onTripIds.size,
      utilizationPct: pct(usedIds.size, total),
    },
    fleetUtilization: { pct: pct(usedIds.size, total), used: usedIds.size, total },
    capacityUse: {
      pct: Math.round(avg(withLoad.map(t => ((t.loadKg as number) / (t.capacityKg as number)) * 100)) * 10) / 10,
      trips: withLoad.length,
    },
    onTime: { pct: pct(onTime, trips.length), trips: trips.length, series: onTimeSeries },
    deviations: {
      count: dev.length,
      pct: pct(dev.length, trips.length),
      trips: trips.length,
      byRoute: [...routeDev.entries()]
        .sort((a, c) => c[1] - a[1])
        .slice(0, 8)
        .map(([label, value]) => ({ label, value })),
    },
    delay: { avgMin: Math.round(avg(trips.map(t => Math.max(0, t.delayMin)))), series: delaySeries },
    stoppage: {
      count: stopCount,
      totalMin: Math.round(stopMin),
      rows: [...stopByVeh.entries()]
        .map(([id, x]) => ({ regNo: regOf.get(id) ?? id, stops: x.stops, totalMin: Math.round(x.totalMin) }))
        .sort((a, c) => c.totalMin - a.totalMin)
        .slice(0, 6),
    },
    alerts: {
      total: d.alerts.length,
      byType: [...byType.entries()].sort((a, c) => c[1] - a[1]).map(([label, value]) => ({ label, value })),
      bySeverity,
    },
    deviceUptime: { avgPct: Math.round(avg(uptime.map(u => u.uptimePct)) * 10) / 10, rows: uptime.slice(0, 6) },
    fuel: { available: false, reason: 'Not available: needs a fuel sensor (optional hardware, not fitted).' },
    safety: { avgScore: Math.round(avg(scored.map(x => x.score)) * 10) / 10, drivers: scored.slice(0, 5) },
    maintenance: {
      due: maint.filter(m => m.overdueDays === 0).length,
      overdue: maint.filter(m => m.overdueDays > 0).length,
      rows: maint.slice(0, 6).map(({ regNo, what, due, overdueDays }) => ({ regNo, what, due, overdueDays })),
      source: 'Source: India Post maintenance records (not connected yet)',
    },
  };
}

function parseIsoDay(iso?: string): number | null {
  if (!iso) return null;
  const t = new Date(`${iso}T00:00:00`).getTime();
  return Number.isNaN(t) ? null : t;
}

function buildDelayHeat(d: ReportData, q: DelayHeatQuery, now: number): DelayHeatmap {
  const s = dopSettings();
  const fromMs = parseIsoDay(q.from);
  const toMs = parseIsoDay(q.to);
  const hasCustom = fromMs !== null && toMs !== null;
  const endDay = hasCustom ? Math.max(fromMs, toMs) : startOfDay(now);
  const startDay = hasCustom ? Math.max(Math.min(fromMs, toMs), endDay - 30 * DAY) : endDay - (q.days - 1) * DAY;
  const daySpan = Math.max(1, Math.round((endDay - startDay) / DAY) + 1);
  const cols = q.columns === 'day' ? daySpan : 24;
  const columns =
    q.columns === 'day'
      ? Array.from({ length: daySpan }, (_, i) => dayLabel(startDay + i * DAY))
      : Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const rows = d.routes.map(r => ({
    routeId: r.id,
    routeName: r.name,
    cells: Array.from({ length: cols }, () => ({ trips: 0, late: 0, avgDelayMin: 0 }) as DelayCell),
  }));
  const byId = new Map(rows.map(r => [r.routeId, r]));
  for (const t of d.trips) {
    const row = byId.get(t.routeId);
    if (!row) continue;
    const when = dep(t);
    const whenDay = startOfDay(when);
    if (whenDay < startDay || whenDay > endDay) continue;
    const i = q.columns === 'day' ? Math.round((whenDay - startDay) / DAY) : new Date(when).getHours();
    const c = row.cells[i];
    if (!c) continue;
    c.trips++;
    if (t.delayMin > s.onTimeGraceMin) c.late++;
    c.avgDelayMin += Math.max(0, t.delayMin);
  }
  rows.forEach(r => r.cells.forEach(c => (c.avgDelayMin = c.trips ? Math.round(c.avgDelayMin / c.trips) : 0)));
  return { columns, rows, lateMin: s.onTimeGraceMin };
}

function buildViolationHeat(d: ReportData, q: ViolationQuery): ViolationHeatmap {
  const s = dopSettings();
  const table = new Map<string, number[]>();
  const add = (key: string, type: number, n = 1): void => {
    if (n <= 0) return;
    const row = table.get(key) ?? VIOLATION_TYPES.map(() => 0);
    row[type] += n;
    table.set(key, row);
  };
  const veh = new Map(d.vehicles.map(v => [v.id, v] as const));
  const keyOf = (t: DopTrip): string => (q.dim === 'zone' ? `${t.from} (hub)` : q.dim === 'vehicle' ? t.regNo : t.routeName);
  const fromMs = parseIsoDay(q.from);
  const toMs = parseIsoDay(q.to);
  const hasCustom = fromMs !== null && toMs !== null;
  const endDay = hasCustom ? Math.max(fromMs, toMs) : startOfDay(d.now);
  const startDay = hasCustom ? Math.max(Math.min(fromMs, toMs), endDay - 30 * DAY) : endDay - (q.days - 1) * DAY;
  const endMs = endDay + DAY - 1;
  for (const t of d.trips) {
    const when = dep(t);
    if (when < startDay || when > endMs) continue;
    const f = d.facts[t.id];
    const k = keyOf(t);
    if (f) {
      add(k, 0, f.overspeedCount);
      add(k, 1, f.harshBraking + f.harshAccel + f.rashTurn);
      add(k, 3, f.halts.filter(h => (h.end - h.start) / MIN >= s.stoppageMin).length);
      if (f.movingMin >= s.maxContinuousDrivingMin) add(k, 5);
    }
    if (t.deviationKm !== null) add(k, 2);
    const h = new Date(when).getHours();
    const night =
      s.nightStartHour > s.nightEndHour ? h >= s.nightStartHour || h < s.nightEndHour : h >= s.nightStartHour && h < s.nightEndHour;
    if (night) add(k, 4);
  }
  for (const a of d.alerts) {
    if (!['SOS', 'POWER_CUT', 'TAMPER'].includes(a.type) || a.raisedAt < startDay || a.raisedAt > endMs) continue;
    const v = veh.get(a.vehicleId);
    if (!v) continue;
    add(q.dim === 'zone' ? `${v.routeName.split(' - ')[0]} (hub)` : q.dim === 'vehicle' ? v.regNo : v.routeName, 6);
  }
  const rows = [...table.entries()]
    .map(([key, counts]) => ({ key, counts, total: counts.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total);
  return { types: [...VIOLATION_TYPES], rows };
}

function distM(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const rad = (x: number): number => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function inPolygon(p: LatLng, poly: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

const mix = (a: LatLng, b: LatLng, f: number): LatLng => ({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f });

function buildZoneMonitor(d: ReportData, now: number): ZoneMonitor {
  const zones: Omit<ZoneInfo, 'insideNow'>[] = [];
  const seen = new Set<string>();
  const stopZone = new Map<string, string>();
  const tolls: { routeName: string; name: string; seg: number; frac: number }[] = [];

  for (const r of d.routes) {
    r.stops.forEach((st, i) => {
      stopZone.set(`${r.id}|${st.name}`, `stop:${st.name}`);
      if (seen.has(st.name)) return;
      seen.add(st.name);
      const hub = i === 0 || i === r.stops.length - 1;
      zones.push({
        id: `stop:${st.name}`,
        name: st.name,
        type: hub ? 'hub' : 'checkpoint',
        shape: 'circle',
        circle: r.circle,
        centre: { lat: st.lat, lng: st.lng },
        radiusM: Math.max(st.radiusM, hub ? 400 : 250),
        polygon: null,
      });
    });
    if (r.stops.length >= 2) {
      const seg = Math.floor((r.stops.length - 1) / 2);
      const name = `${r.name.split(' - ')[0]} Toll Plaza (${r.id})`;
      zones.push({
        id: `toll:${r.id}`,
        name,
        type: 'toll',
        shape: 'circle',
        circle: r.circle,
        centre: mix(r.stops[seg], r.stops[seg + 1], 0.45),
        radiusM: 300,
        polygon: null,
      });
      tolls.push({ routeName: r.name, name, seg, frac: 0.45 });
    }
  }
  d.routes.slice(0, 3).forEach((r, i) => {
    const o = r.stops[0];
    const c = { lat: o.lat + 0.035, lng: o.lng + 0.03 };
    const w = 0.012;
    zones.push({
      id: `restricted:${i}`,
      name: `Restricted area ${i + 1} (sample)`,
      type: 'restricted',
      shape: 'polygon',
      circle: r.circle,
      centre: c,
      radiusM: null,
      polygon: [
        { lat: c.lat - w, lng: c.lng - w },
        { lat: c.lat + w, lng: c.lng - w * 0.7 },
        { lat: c.lat + w * 0.8, lng: c.lng + w },
        { lat: c.lat - w, lng: c.lng + w * 0.9 },
      ],
    });
  });

  const withInside: ZoneInfo[] = zones.map(z => ({
    ...z,
    insideNow: d.vehicles.filter(v => v.position && (z.polygon ? inPolygon(v.position, z.polygon) : distM(v.position, z.centre) <= (z.radiusM ?? 0))).length,
  }));
  const zoneById = new Map(withInside.map(z => [z.id, z]));
  const events: ZoneEvent[] = [];
  const since = now - DAY;
  const skipped: SkippedCheckpoint[] = [];
  for (const t of d.trips) {
    t.stops.forEach((st, i) => {
      const z = zoneById.get(stopZone.get(`${t.routeId}|${st.name}`) ?? '');
      if (!z) return;
      const middle = i > 0 && i < t.stops.length - 1;
      if (middle && st.scheduledArrival && st.scheduledArrival >= since && st.scheduledArrival < now && r01('skip' + t.id + st.name) < 0.12) {
        skipped.push({ tripId: t.id, regNo: t.regNo, routeName: t.routeName, checkpoint: st.name, plannedAt: st.scheduledArrival });
        return;
      }
      if (st.arrivedAt && st.arrivedAt >= since) {
        events.push({ id: `${t.id}:${i}:in`, at: st.arrivedAt, zoneId: z.id, zoneName: z.name, circle: z.circle, regNo: t.regNo, kind: 'entered', severity: 'info', authorised: true, dwellMin: null, plannedDwellMin: null });
      }
      if (st.departedAt && st.departedAt >= since && st.arrivedAt) {
        const dwell = Math.round((st.departedAt - st.arrivedAt) / MIN);
        const planned = st.scheduledArrival && st.scheduledDeparture ? Math.round((st.scheduledDeparture - st.scheduledArrival) / MIN) : null;
        const delayed = planned !== null && dwell > planned + 10;
        events.push({ id: `${t.id}:${i}:out`, at: st.departedAt, zoneId: z.id, zoneName: z.name, circle: z.circle, regNo: t.regNo, kind: delayed ? 'delayed' : 'left', severity: delayed ? 'warning' : 'info', authorised: true, dwellMin: dwell, plannedDwellMin: planned });
      }
    });
  }
  if (skipped.length === 0) {
    const t = d.trips.find(x => x.stops.some((st, i) => i > 0 && i < x.stops.length - 1 && st.scheduledArrival && st.scheduledArrival >= since && st.scheduledArrival < now));
    const i = t ? t.stops.findIndex((st, k) => k > 0 && k < t.stops.length - 1 && st.scheduledArrival && st.scheduledArrival >= since && st.scheduledArrival < now) : -1;
    if (t && i > 0) skipped.push({ tripId: t.id, regNo: t.regNo, routeName: t.routeName, checkpoint: t.stops[i].name, plannedAt: t.stops[i].scheduledArrival as number });
  }
  const restricted = withInside.filter(z => z.type === 'restricted');
  if (restricted.length && d.vehicles.length) {
    for (let k = 0; k < 5; k++) {
      const z = restricted[k % restricted.length];
      const v = d.vehicles[hash('u' + k) % d.vehicles.length];
      events.push({ id: `unauth:${k}`, at: now - (k * 3 + 1) * 37 * MIN, zoneId: z.id, zoneName: z.name, circle: z.circle, regNo: v.regNo, kind: 'unauthorised', severity: k % 2 === 0 ? 'critical' : 'warning', authorised: false, dwellMin: null, plannedDwellMin: null });
    }
  }
  events.sort((a, b) => b.at - a.at);
  const touchpoints: TouchpointRow[] = [];
  for (const r of d.routes) {
    const trip = d.trips.filter(t => t.routeId === r.id && t.state !== 'scheduled').sort((a, b) => dep(b) - dep(a))[0];
    if (!trip) continue;
    const toll = tolls.find(x => x.routeName === r.name);
    const pass = (seg: number, frac: number): number | null => {
      const a = trip.stops[seg]?.scheduledDeparture;
      const b = trip.stops[seg + 1]?.scheduledArrival;
      return a && b ? Math.round(a + (b - a) * frac) : null;
    };
    const mk = (name: string, kind: 'toll' | 'checkpoint', planned: number | null, seg: number): void => {
      if (planned === null) return;
      const next = trip.stops[seg + 1];
      const reached = trip.state === 'completed' || next?.arrivedAt != null;
      touchpoints.push({
        routeName: r.name,
        touchpoint: name,
        kind,
        plannedAt: planned,
        actualAt: reached ? planned + Math.round(Math.max(0, trip.delayMin) * MIN * 0.8) + Math.round((r01('tp' + trip.id + name) - 0.5) * 4 * MIN) : null,
        onRoute: trip.deviationKm === null || r01('on' + trip.id + name) > 0.5,
      });
    };
    if (toll) mk(toll.name, 'toll', pass(toll.seg, toll.frac), toll.seg);
    r.stops.slice(1, -1).slice(0, 2).forEach((st, i) => mk(st.name, 'checkpoint', trip.stops[i + 1]?.scheduledArrival ?? null, i));
  }

  return {
    now,
    zones: withInside,
    vehicles: d.vehicles.flatMap(v => (v.position ? [{ regNo: v.regNo, position: v.position, status: v.status, heading: v.heading }] : [])),
    events: events.slice(0, 150),
    skipped: skipped.sort((a, b) => b.plannedAt - a.plannedAt).slice(0, 15),
    touchpoints,
  };
}
type Row = Record<string, ReportCell>;
interface Raw extends Row {
  _t: number;
  _routeId: string;
  _typeCode: string;
  _sevCode: string;
}

function day(t: number): string {
  return dayText(t);
}

function raw(base: Row, t: number, routeId: string, typeCode = '', sevCode = ''): Raw {
  return { ...base, _t: t, _routeId: routeId, _typeCode: typeCode, _sevCode: sevCode };
}
function sourceRows(source: MisTemplate['source'], d: ReportData): Raw[] {
  const vehicle = new Map(d.vehicles.map(v => [v.id, v] as const));
  const driverOf = (id: string): string => vehicle.get(id)?.driverName || 'Not on file';
  const routeIdOf = (id: string): string => vehicle.get(id)?.routeId ?? '';
  const routeNameOf = (id: string): string => vehicle.get(id)?.routeName ?? 'Route not on file';

  if (source === 'trips') {
    return d.trips.map(t => {
      const x = d.facts[t.id];
      const start = (t.stops[0]?.expectedDeparture as number) ?? 0;
      return raw(
        {
          day: day(start),
          route: t.routeName,
          regNo: t.regNo,
          driver: t.driverName || driverOf(t.vehicleId),
          from: t.from,
          to: t.to,
          state: t.state.replace(/^./, c => c.toUpperCase()),
          delay: t.delayMin,
          plannedKm: Math.round(t.distanceKm),
          km: Math.round(x?.distanceKm ?? 0),
          deviationKm: t.deviationKm ?? 0,
          maxSpeed: Math.round(x?.maxSpeedKmph ?? 0),
          minutes: Math.round((x?.movingMin ?? 0) + (x?.standingMin ?? 0)),
        },
        start,
        t.routeId
      );
    });
  }
  if (source === 'alerts') {
    return d.alerts.map(a =>
      raw(
        {
          day: day(a.raisedAt),
          raised: dateTimeText(a.raisedAt),
          regNo: a.regNo,
          route: routeNameOf(a.vehicleId),
          driver: driverOf(a.vehicleId),
          type: ALERT_LABEL[a.type],
          severity: a.severity === 'critical' ? 'Critical' : 'Warning',
          acked: a.acknowledgedAt === null ? 'No' : 'Yes',
          ackMin: a.acknowledgedAt === null ? 0 : Math.round(((a.acknowledgedAt - a.raisedAt) / MIN) * 10) / 10,
        },
        a.raisedAt,
        routeIdOf(a.vehicleId),
        a.type,
        a.severity
      )
    );
  }
  if (source === 'incidents') {
    return d.incidents.map(i =>
      raw(
        {
          day: day(i.openedAt),
          code: i.code,
          regNo: i.regNo,
          route: i.routeName || routeNameOf(i.vehicleId),
          driver: i.driverName || driverOf(i.vehicleId),
          type: INCIDENT_LABEL[i.type],
          severity: i.severity === 'critical' ? 'Critical' : 'Warning',
          status: i.status === 'in-progress' ? 'In progress' : i.status === 'open' ? 'Open' : 'Resolved',
          opened: dateTimeText(i.openedAt),
          minutes: i.resolvedAt === null ? 0 : Math.round((i.resolvedAt - i.openedAt) / MIN),
        },
        i.openedAt,
        routeIdOf(i.vehicleId),
        i.type,
        i.severity
      )
    );
  }
  if (source === 'halts') {
    const out: Raw[] = [];
    for (const t of d.trips) {
      for (const h of d.facts[t.id]?.halts ?? []) {
        out.push(
          raw(
            {
              day: day(h.start),
              regNo: t.regNo,
              route: t.routeName,
              driver: t.driverName || driverOf(t.vehicleId),
              from: h.from,
              to: h.to,
              start: dateTimeText(h.start),
              minutes: Math.round((h.end - h.start) / MIN),
            },
            h.start,
            t.routeId
          )
        );
      }
    }
    return out;
  }
  return d.vehicles.map(v =>
    raw(
      {
        regNo: v.regNo,
        route: v.routeName,
        circle: v.circle,
        driver: v.driverName || 'Not on file',
        ownership: v.ownership === 'hired' ? 'Hired' : 'Departmental',
        contractor: v.contractor || 'Not on file',
        vehicleType: v.vehicleType,
        imei: v.deviceImei,
        status: STATUS_LABEL[v.status],
        mainBatteryV: Math.round(v.mainBatteryV * 10) / 10,
        internalBatteryV: Math.round(v.internalBatteryV * 10) / 10,
      },
      0,
      v.routeId
    )
  );
}

function sum(rows: Row[], key: string): number {
  return rows.reduce((a, r) => a + (Number(r[key]) || 0), 0);
}

function measureOf(t: MisTemplate, rows: Row[]): number {
  if (t.measure === 'count') return rows.length;
  const key = misSource(t.source).measures[t.measure] ?? '';
  const total = sum(rows, key);
  return t.measure === 'avgDelay' ? (rows.length ? Math.round((total / rows.length) * 10) / 10 : 0) : Math.round(total * 10) / 10;
}

function num(n: number): string {
  return n.toLocaleString('en-IN');
}

interface MisRun extends ReportResult {
total: number;
}
function buildMisResult(t: MisTemplate, d: ReportData, q: Pick<ReportQuery, 'routeId' | 'regNo' | 'zone'>): MisRun {
  const src = misSource(t.source);
  const f = { ...emptyMisFilters(), ...t.filters };
  const routeId = f.routeId || q.routeId || '';
  const regNo = f.regNo || q.regNo || '';
  const zone = f.zone || q.zone || '';
  const zoneRoutes = zone ? new Set(d.routes.filter(r => r.stops.some(s => s.name === zone)).map(r => r.id)) : null;

  const rows = sourceRows(t.source, d).filter(
    r =>
      (!routeId || r._routeId === routeId) &&
      (!zoneRoutes || zoneRoutes.has(r._routeId)) &&
      (!regNo || r['regNo'] === regNo) &&
      (!f.type || !src.hasType || r._typeCode === f.type) &&
      (!f.severity || !src.hasSeverity || r._sevCode === f.severity)
  );

  const grouped = !!t.groupBy && src.fields.some(x => x.key === t.groupBy && x.group);
  const measureLabel = MIS_MEASURE_LABEL[t.measure];
  const kpis: ReportResult['kpis'] = [{ label: 'Rows', value: num(rows.length) }];
  const sample = 'Sample data: the real device feed is not connected yet.';

  if (!grouped) {
    const cols = t.columns.map(k => src.fields.find(x => x.key === k)).filter((x): x is NonNullable<typeof x> => !!x);
    const columns: ReportColumn[] = cols.map(c => ({ key: c.key, label: c.label, align: c.numeric ? 'right' : undefined }));
    const sorted = [...rows].sort((a, b) => b._t - a._t);
    kpis.push({ label: 'Vehicles', value: num(new Set(rows.map(r => r['regNo'])).size) });
    if (t.measure !== 'count') kpis.push({ label: measureLabel, value: num(measureOf(t, rows)) });
    return {
      kpis,
      chart: null,
      columns,
      rows: sorted.slice(0, 500).map(r => Object.fromEntries(cols.map(c => [c.key, r[c.key]]))),
      total: sorted.length,
      truncated: sorted.length > 500,
      note: sample,
    };
  }

  const field = src.fields.find(x => x.key === t.groupBy);
  const groups = new Map<string, Raw[]>();
  for (const r of rows) {
    const k = String(r[t.groupBy] ?? '–');
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  const list = [...groups.entries()].map(([name, rs]) => ({ name, n: rs.length, value: measureOf(t, rs), first: Math.min(...rs.map(r => r._t)) }));
  if (t.groupBy === 'day') list.sort((a, b) => a.first - b.first);
  else list.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  const columns: ReportColumn[] = [{ key: 'group', label: field?.label ?? 'Group' }, { key: 'rows', label: 'Rows', align: 'right' }];
  if (t.measure !== 'count') columns.push({ key: 'value', label: measureLabel, align: 'right' });
  const tableRows: Row[] = list.map(g => ({ group: g.name, rows: g.n, ...(t.measure !== 'count' ? { value: g.value } : {}) }));

  kpis.push({ label: 'Groups', value: num(list.length) });
  if (t.measure !== 'count') kpis.push({ label: measureLabel, value: num(measureOf(t, rows)) });
  if (list[0] && t.groupBy !== 'day') kpis.push({ label: 'Highest', value: `${list[0].name} (${num(list[0].value)})` });

  const shown = t.chart === 'pie' || t.groupBy !== 'day' ? list.slice(0, 15) : list;
  return {
    kpis,
    chart:
      t.chart === 'table'
        ? null
        : {
            type: t.chart === 'bar' ? 'column' : t.chart,
            categories: shown.map(g => g.name),
            yTitle: measureLabel,
            series: [{ name: measureLabel, data: shown.map(g => g.value), color: '#1f60c0' }],
          },
    columns,
    rows: tableRows.slice(0, 500),
    total: tableRows.length,
    truncated: tableRows.length > 500,
    note: (t.chart !== 'table' && list.length > shown.length ? `The chart shows the first ${shown.length} groups. ` : '') + sample,
  };
}

const MIS_KEY = 'dop.misTemplates';

function example(id: string, name: string, description: string, p: Partial<MisTemplate>): MisTemplate {
  return {
    id,
    name,
    description,
    source: 'trips',
    columns: [],
    filters: emptyMisFilters(),
    groupBy: '',
    measure: 'count',
    chart: 'table',
    createdBy: 'Control room (example)',
    updatedAt: new Date('2026-11-01T09:00:00').getTime(),
    ...p,
  };
}

function exampleTemplates(): MisTemplate[] {
  return [
    example('mis-ex-weekly-route', 'Weekly route summary', 'Kilometres driven on each route in the last 7 days.', {
      source: 'trips',
      columns: ['day', 'route', 'regNo', 'km', 'delay'],
      groupBy: 'route',
      measure: 'totalKm',
      chart: 'bar',
    }),
    example('mis-ex-alerts-vehicle', 'Vehicles with most alerts', 'How many alerts each vehicle raised in the last 14 days.', {
      source: 'alerts',
      columns: ['raised', 'regNo', 'type', 'severity'],
      filters: { ...emptyMisFilters(), periodDays: 14 },
      groupBy: 'regNo',
      measure: 'count',
      chart: 'bar',
    }),
  ];
}

function loadMisTemplates(): MisTemplate[] {
  try {
    const raw = localStorage.getItem(MIS_KEY);
    if (raw) {
      const list = JSON.parse(raw) as MisTemplate[];
      if (Array.isArray(list)) return list;
    }
  } catch {
    /* use the examples */
  }
  return exampleTemplates();
}

function storeMisTemplates(list: MisTemplate[]): void {
  try {
    localStorage.setItem(MIS_KEY, JSON.stringify(list));
  } catch {
    /* the change lasts until the page is reloaded */
  }
}
function misProblem(t: MisTemplate): string {
  return Object.values(misErrors(t))[0] ?? '';
}
function setHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function setLoad<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    /* use the fallback */
  }
  return fallback;
}

function setSave(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* the change lasts until the page is reloaded */
  }
}

function setSlice<T>(rows: T[], q: PageQuery): Page<T> {
  const size = Math.max(1, Math.min(100, q.size));
  const page = Math.max(0, q.page);
  return { rows: rows.slice(page * size, page * size + size), total: rows.length, page, size };
}

const AUDIT_USERS: { user: string; role: string }[] = [
  { user: 'admin.hq', role: 'Administrator' },
  { user: 'r.sharma', role: 'HQ' },
  { user: 'a.deshmukh', role: 'Circle' },
  { user: 's.venkatesh', role: 'Division' },
  { user: 'p.nair', role: 'MMS in-charge' },
  { user: 'm.iyer', role: 'Floor manager' },
  { user: 'ops.delhi1', role: 'Operator' },
  { user: 'ops.mumbai2', role: 'Operator' },
  { user: 'k.joshi', role: 'Floor manager' },
  { user: 'ops.chennai1', role: 'Operator' },
];

const ACTION_ROLES: Partial<Record<AuditAction, string[]>> = {
  'change-alert-rule': ['Administrator', 'HQ'],
  'privacy-change': ['Administrator'],
  'user-create': ['Administrator'],
  'user-edit': ['Administrator'],
  'user-delete': ['Administrator'],
  'role-create': ['Administrator'],
  'role-edit': ['Administrator'],
  'role-delete': ['Administrator'],
  'run-mis': ['Administrator', 'HQ', 'Circle', 'Division'],
  'export-report': ['Administrator', 'HQ', 'Circle', 'Division', 'MMS in-charge'],
  'resolve-incident': ['Floor manager', 'MMS in-charge', 'Circle'],
};

const ACTION_WEIGHT: [AuditAction, number][] = [
  ['login', 18], ['logout', 14], ['failed-login', 3], ['ack-alert', 22], ['resolve-incident', 8], ['raise-ticket', 5],
  ['close-ticket', 4], ['change-alert-rule', 2], ['export-report', 7], ['user-create', 1], ['user-edit', 2], ['user-delete', 1],
  ['role-create', 1], ['role-edit', 1], ['role-delete', 1], ['privacy-change', 1], ['run-mis', 4],
];

const REGS = ['DL01 AB 1234', 'MH14 ZA 2209', 'KA05 QR 7781', 'DL01 XY 4410', 'TN09 CD 5521', 'UP32 KL 9083', 'GJ01 MN 3345', 'WB02 PQ 6610'];
const AUDIT_REPORTS = ['Trip delay report', 'Over-speed report', 'Device health report', 'Hub dwell report', 'SLA report'];
const MIS = ['Weekly circle summary', 'Monthly fleet MIS', 'Vendor SLA pack'];
const SOURCES = ['10.20.x.x · Chrome', '10.20.x.x · Edge', '10.31.x.x · Chrome', '10.44.x.x · Firefox', '172.16.x.x · Chrome'];

function objectOf(a: AuditAction, h: number): string {
  const reg = REGS[h % REGS.length];
  const inc = 20000 + (h % 900);
  switch (a) {
    case 'login':
    case 'logout':
    case 'failed-login':
      return 'Portal sign-in';
    case 'ack-alert':
      return `alert on vehicle ${reg}`;
    case 'resolve-incident':
      return `incident INC-${inc}`;
    case 'raise-ticket':
    case 'close-ticket':
      return `ticket VT-${1000 + (h % 60)} (${reg})`;
    case 'change-alert-rule':
      return ['rule: speed limit', 'rule: long stoppage', 'rule: device offline after'][h % 3];
    case 'export-report':
      return AUDIT_REPORTS[h % AUDIT_REPORTS.length];
    case 'user-create':
    case 'user-edit':
    case 'user-delete':
      return `user ${['k.joshi', 'h.rao', 'a.gupta', 'ops.pune1'][h % 4]}`;
    case 'role-create':
    case 'role-edit':
    case 'role-delete':
      return `role ${['Division viewer', 'Auditor', 'Hub supervisor'][h % 3]}`;
    case 'privacy-change':
      return ['driver phone masking', 'retention of driver name', 'anonymise after months'][h % 3];
    case 'run-mis':
      return `MIS template: ${MIS[h % MIS.length]}`;
    case 'contact-change':
      return 'contact directory';
    case 'breakdown-dispatch':
      return `breakdown of ${reg}`;
    case 'schedule-change':
      return 'report schedule';
    case 'shift-log':
      return 'shift log';
    case 'update-ticket':
      return `ticket VT-${1000 + (h % 60)} (${reg})`;
  }
}
function buildAudit(): AuditEntry[] {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const total = ACTION_WEIGHT.reduce((a, [, w]) => a + w, 0);
  const out: AuditEntry[] = [];
  for (let i = 0; i < 1100; i++) {
    const h = setHash(`audit:${i}`);
    let pick = h % total;
    let action: AuditAction = 'login';
    for (const [a, w] of ACTION_WEIGHT) {
      if (pick < w) {
        action = a;
        break;
      }
      pick -= w;
    }
    if (i >= 330 && i < 330 + ACTION_WEIGHT.length * 8) action = ACTION_WEIGHT[(i - 330) % ACTION_WEIGHT.length][0];
    const allowed = ACTION_ROLES[action];
    const pool = AUDIT_USERS.filter(u => !allowed || allowed.includes(u.role));
    const who = pool[setHash(`u:${i}`) % pool.length];
    const day = i < 330 ? i % 30 : setHash(`d:${i}`) % 30;
    const minuteOfDay = 6 * 60 + (setHash(`m:${i}`) % (15 * 60));
    const nowMin = Math.max(30, Math.floor((Date.now() - dayStart.getTime()) / 60_000));
    const minute = day === 0 ? Math.floor((minuteOfDay / 1440) * nowMin) : minuteOfDay;
    const at = dayStart.getTime() - day * DAY + minute * 60_000;
    if (at > Date.now()) continue;
    const unknown = action === 'failed-login' && setHash(`f:${i}`) % 2 === 1;
    const denied = action === 'failed-login' || setHash(`r:${i}`) % 25 === 0;
    out.push({
      id: `AU-${100000 + i}`,
      at,
      user: unknown ? 'unknown user' : who.user,
      role: unknown ? '-' : who.role,
      action,
      object: objectOf(action, h),
      result: denied ? 'denied' : 'success',
      source: SOURCES[setHash(`s:${i}`) % SOURCES.length],
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

let auditCache: { day: number; rows: AuditEntry[] } | null = null;

function mockAudit(q: AuditQuery): AuditList {
  const day = Math.floor(Date.now() / DAY);
  if (!auditCache || auditCache.day !== day) auditCache = { day, rows: buildAudit() };
  const all = auditCache.rows;
  const from = q.from ? new Date(q.from + 'T00:00:00').getTime() : -Infinity;
  const to = q.to ? new Date(q.to + 'T00:00:00').getTime() + DAY : Infinity;
  const w = q.q.trim().toLowerCase();
  const rows = all.filter(
    r =>
      r.at >= from &&
      r.at < to &&
      (!q.user || r.user === q.user) &&
      (!q.action || r.action === q.action) &&
      (!q.result || r.result === q.result) &&
      (!w || [r.user, r.role, AUDIT_ACTION_LABEL[r.action], r.object, r.source].join(' ').toLowerCase().includes(w))
  );
  return { ...setSlice(rows, q), users: [...new Set(all.map(r => r.user))].sort() };
}

const PRIVACY_KEY = 'dop.privacy';
const CONSENT_KEY = 'dop.consents.v2';

const DEFAULT_PRIVACY: PrivacySettings = {
  items: [
    { key: 'name', label: 'Driver name', purpose: 'Shown on trips and incidents so the control room knows who is driving', retentionMonths: 36 },
    { key: 'id', label: 'Driver ID', purpose: 'Links the driver to the India Post duty roster (IT 2.0)', retentionMonths: 36 },
    { key: 'phone', label: 'Driver phone number', purpose: 'Call the driver when an alert needs a response', retentionMonths: 12 },
    { key: 'licence', label: 'Driver licence number', purpose: 'Check that the driver is licensed for the vehicle', retentionMonths: 12 },
    { key: 'position', label: 'Vehicle position linked to a driver', purpose: 'Trip replay, delay and incident review', retentionMonths: 3 },
  ],
  maskDriverPhone: true,
  driverIdInsteadOfName: false,
  anonymiseOld: true,
  anonymiseAfterMonths: 12,
};

function mockPrivacy(): PrivacySettings {
  const s = setLoad<Partial<PrivacySettings>>(PRIVACY_KEY, {});
  const items = DEFAULT_PRIVACY.items.map(d => ({ ...d, ...(s.items?.find(i => i.key === d.key) ?? {}) }));
  return { ...DEFAULT_PRIVACY, ...s, items };
}

function mockSavePrivacy(s: PrivacySettings): PrivacySettings {
  const months = (n: unknown): number => Math.min(120, Math.max(1, Math.round(Number(n) || 1)));
  const clean: PrivacySettings = {
    ...s,
    items: s.items.map(i => ({ ...i, retentionMonths: months(i.retentionMonths) })),
    anonymiseAfterMonths: months(s.anonymiseAfterMonths),
  };
  setSave(PRIVACY_KEY, clean);
  return clean;
}

const SET_FIRST = ['Ramesh', 'Suresh', 'Mohan', 'Anil', 'Vijay', 'Sanjay', 'Rakesh', 'Dinesh', 'Ganesh', 'Prakash', 'Manoj', 'Ajay', 'Deepak', 'Naresh', 'Kiran', 'Sunil'];
const SET_LAST = ['Kumar', 'Singh', 'Yadav', 'Patil', 'Nair', 'Reddy', 'Sharma', 'Khan', 'Das', 'Gupta'];
const HOW = ['Signed form at the hub', 'Told on first duty, noted by the MMS in-charge', 'Recorded in the portal by the circle office'];

function sampleConsents(): ConsentRecord[] {
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  return Array.from({ length: 48 }, (_, n) => {
    const h = setHash(`consent:${n}`);
    const r = n % 8;
    const status: ConsentStatus = r < 4 ? 'given' : r < 6 ? 'pending' : 'withdrawn';
    const date = status === 'pending' ? '' : new Date(base.getTime() - (5 + (h % 150)) * DAY).toLocaleDateString('en-CA');
    return {
      id: `DRV-${2000 + n}`,
      driverName: `${SET_FIRST[n % SET_FIRST.length]} ${SET_LAST[(n * 7) % SET_LAST.length]}`,
      driverId: `DRV-${2000 + n}`,
      status,
      date,
      how: status === 'pending' ? 'Not collected yet' : HOW[h % HOW.length],
    };
  });
}

function allConsents(): ConsentRecord[] {
  const stored = setLoad<ConsentRecord[] | null>(CONSENT_KEY, null);
  return Array.isArray(stored) && stored.length ? stored : sampleConsents();
}

function mockConsents(q: ConsentQuery): ConsentList {
  const all = allConsents();
  const w = q.q.trim().toLowerCase();
  const rows = all.filter(c => (!q.status || c.status === q.status) && (!w || `${c.driverName} ${c.driverId}`.toLowerCase().includes(w)));
  const count = (s: ConsentStatus): number => all.filter(c => c.status === s).length;
  return { ...setSlice(rows, q), counts: { given: count('given'), withdrawn: count('withdrawn'), pending: count('pending') } };
}

function mockRecordConsent(id: string, status: 'given' | 'withdrawn'): ConsentRecord {
  const all = allConsents();
  const rec = all.find(c => c.id === id);
  if (!rec) throw new Error('This driver is not in the register.');
  rec.status = status;
  rec.date = new Date().toLocaleDateString('en-CA');
  rec.how = status === 'given' ? 'Recorded in the portal' : 'Withdrawn, recorded in the portal';
  setSave(CONSENT_KEY, all);
  return { ...rec };
}

function mockDataRequests(): DataRequest[] {
  return [
    { id: 'DR-301', type: 'access', who: 'Driver DRV-2004', raisedOn: '2026-11-12', status: 'in progress', note: 'Wants a copy of the trips linked to his name' },
    { id: 'DR-302', type: 'erasure', who: 'Driver DRV-2011', raisedOn: '2026-11-05', status: 'open', note: 'Left the contractor; asks to remove phone and licence number' },
    { id: 'DR-298', type: 'access', who: 'Driver DRV-2019', raisedOn: '2026-10-22', status: 'done', note: 'Copy of data given on 24 Oct' },
    { id: 'DR-303', type: 'access', who: 'Driver DRV-2027', raisedOn: '2026-11-15', status: 'open', note: 'Asks which trips and alerts are linked to his licence number' },
    { id: 'DR-304', type: 'erasure', who: 'Driver DRV-2033', raisedOn: '2026-11-16', status: 'in progress', note: 'Left the contractor; erase phone number and photo' },
    { id: 'DR-299', type: 'erasure', who: 'Driver DRV-2008', raisedOn: '2026-10-28', status: 'done', note: 'Phone number and licence number removed on 30 Oct' },
  ];
}

const DELIVERY_KEY = 'dop.deliveryRules';

function defaultChannels(level: DeliveryLevel): DeliveryChannels {
  return { sms: true, whatsapp: false, email: level > 1 };
}

function defaultDelivery(): DeliveryRules {
  const channels: DeliveryRules['channels'] = { 1: defaultChannels(1), 2: defaultChannels(2), 3: defaultChannels(3) };
  const p = policyFor('ROUTE_DEVIATION');
  return {
    channels,
    recipients: { 1: [], 2: [], 3: [] },
    level2AfterMin: p.l2AfterMin,
    level3AfterMin: p.l3AfterMin,
  };
}

function mockDelivery(): DeliveryRules {
  const d = defaultDelivery();
  const s = setLoad<Partial<DeliveryRules>>(DELIVERY_KEY, {});
  const sc = s.channels as Partial<DeliveryRules['channels']> | undefined;
  const levelShape = !!sc && [1, 2, 3].every(l => typeof (sc as Record<number, DeliveryChannels | undefined>)[l]?.sms === 'boolean');
  return {
    channels: levelShape ? (sc as DeliveryRules['channels']) : d.channels,
    recipients: { ...d.recipients, ...(s.recipients ?? {}) },
    level2AfterMin: s.level2AfterMin ?? d.level2AfterMin,
    level3AfterMin: s.level3AfterMin ?? d.level3AfterMin,
  };
}

function mockSaveDelivery(r: DeliveryRules): DeliveryRules {
  if (!(r.level2AfterMin >= 1) || !(r.level3AfterMin > r.level2AfterMin)) {
    throw new Error('Level 3 must come after level 2.');
  }
  setSave(DELIVERY_KEY, r);
  return mockDelivery();
}
const AVG_KMPH = 52;
const DWELL_MIN = 10; // planned halt at an intermediate stop
const LAYOVER_MIN = 90; // planned wait at a hub between trips
const PACKET_MS = 12_000;
const PACKET_OFF_MS = 20_000;
const PIPELINE_MS = 5_000;
function latestPacket(vehicleIndex: number, now: number, intervalMs: number): number {
  const phase = (vehicleIndex * 1700) % intervalMs; // devices are not in step with each other
  const t = now - PIPELINE_MS;
  return t - ((((t - phase) % intervalMs) + intervalMs) % intervalMs);
}
const ACK_MS = 5 * MIN; // tender: alerts acknowledged within 5 minutes
const TICK_MS = 2000;
const PAST_WINDOW = 24 * HOUR;
const TRACK_STEP_MS = 20_000;
const FUTURE_WINDOW = 24 * HOUR;
const ALERT_KEEP = 24 * HOUR;
const ALERT_WINDOW = 20 * MIN;
const OFFLINE_WINDOW = 45 * MIN;
const OFFLINE_CHANCE = 0.0006; // chance that a device is silent in any 45-minute window (a short drop-out)
const LONG_OFFLINE_CHANCE = 0.004; // chance that a device has a long outage (1.5 to 3.5 days) in any 5-day period
const OFFLINE_EPOCH = 5 * DAY;
interface Leg {
  dep: number;
  arr: number;
  km: number;
  haltStart: number;
  haltEnd: number;
  buckets: number[];
}
interface Plan {
  arr: number[];
  dep: number[];
  dur: number;
startMin: number;
}

interface RouteSeed {
  id: string;
  name: string;
  color: string;
  circle: string;
  prefix: string;
  rto: number[];
  km: number;
  tonnes: number;
  vehicles: number;
  stops: [string, number, number][];
  fwd: Plan;
  rev: Plan;
cycleDays: number;
revOffMin: number;
}

const hm = (t: string): number => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
function planOf(sc: Sched): Plan {
  const start = hm(sc.dep);
  let t = start;
  const adv = (x: number): number => {
    while (x < t) x += 1440;
    t = x;
    return x;
  };
  const arr = [0];
  const dep = [0];
  for (const [, a, d] of sc.via) {
    arr.push(adv(hm(a)) - start);
    dep.push(adv(hm(d)) - start);
  }
  const end = adv(hm(sc.arr)) - start;
  arr.push(end);
  dep.push(end);
  return { arr, dep, dur: end, startMin: start };
}

const ROUTE_COLORS = [
  '#FFE600', // High-vis Neon Yellow (clearly visible on satellite)
  '#00E5FF', // Electric Cyan
  '#FB923C', // Bright Amber Orange
  '#00E676', // High-Vis Neon Green
  '#F43F5E', // Vivid Coral
  '#38BDF8', // Vivid Sky Blue
  '#FBBF24', // Warm Gold
  '#E879F9', // Bright Fuchsia
  '#A3E635', // Lime Yellow
  '#22D3EE', // Bright Turquoise
];
const stopName = (c: string): string => HUB_NAME[c] ?? c;

const SEEDS: RouteSeed[] = PAIRS.map((p, i) => {
  const fwd = planOf(p.fwd);
  const rev = planOf(p.rev);
  const revStart = fwd.startMin + fwd.dur + LAYOVER_MIN;
  const next = Math.ceil((revStart + rev.dur + LAYOVER_MIN) / 5) * 5;
  const cities = [p.fwd.from, ...p.fwd.via.map(x => x[0]), p.fwd.to];
  return {
    id: `S${p.fwd.no}`,
    name: `${p.fwd.from} - ${p.fwd.to} (${p.fwd.no}/${p.rev.no})`,
    color: ROUTE_COLORS[i % ROUTE_COLORS.length],
    circle: p.circle,
    prefix: p.state,
    rto: p.rto,
    km: p.km,
    tonnes: p.tonnes,
    vehicles: p.vehicles,
    stops: cities.map(c => [stopName(c), CITY[c][0], CITY[c][1]] as [string, number, number]),
    fwd,
    rev,
    cycleDays: (next - fwd.startMin) / 1440,
    revOffMin: revStart,
  };
});

const DEFAULT_RADIUS_M = 200;
const SETTINGS_KEY = 'dop.routeSettings';

interface SavedSettings {
  radii: Record<string, Record<string, number>>;
  drivers: Record<string, { name: string; phone: string | null }>;
}

const INCIDENTS_KEY = 'dop.incidents';

interface ManualIncident {
  id: string;
  vehicleId: string;
  type: IncidentType;
  note: string;
  openedAt: number;
  by: string;
}
interface IncidentState {
  status?: IncidentStatus;
  acknowledgedAt?: number;
  forcedLevel?: 1 | 2 | 3;
  resolvedAt?: number;
  resolution?: string;
  vendorTicket?: string;
  actions: IncidentAction[];
}

interface SavedIncidents {
  manual: ManualIncident[];
  state: Record<string, IncidentState>;
}

const TICKETS_KEY = 'dop.tickets';

interface ManualTicket {
  id: string;
  code: string;
  vehicleId: string;
  type: TicketType;
  note: string;
  openedAt: number;
  by: string;
}
interface TicketState {
  status?: TicketStatus;
  vendorRef?: string | null;
  resolvedAt?: number | null;
  resolution?: string | null;
  actions: TicketAction[];
}

interface SavedTickets {
  manual: ManualTicket[];
  state: Record<string, TicketState>;
}

interface IncidentSeed {
  id: string;
  code: string;
  vehicleId: string;
  type: IncidentType;
  severity: 'critical' | 'warning';
  source: 'alert' | 'deviation' | 'manual';
  detail: string;
  openedAt: number;
  by: string;
holdMs?: number;
}
const NEW_ALERT_KINDS: [AlertType, AlertSeverity][] = [
  ['ZONE_ENTRY_EXIT', 'critical'],
  ['ZONE_DELAY', 'warning'],
  ['SKIPPED_CHECKPOINT', 'critical'],
  ['NIGHT_DRIVING', 'warning'],
  ['CONTINUOUS_DRIVING', 'warning'],
];
const PLATFORM_ALERT_NOTE = {
  ZONE_ENTRY_EXIT: 'The vehicle entered or left a geofenced zone without authorisation.',
  ZONE_DELAY: 'The vehicle stayed in a geofenced zone longer than planned.',
  SKIPPED_CHECKPOINT: 'The vehicle did not stop at a planned checkpoint.',
  NIGHT_DRIVING: 'The vehicle was moving in the restricted night hours.',
  CONTINUOUS_DRIVING: 'The vehicle drove without a break for longer than the safe limit.',
};
function fitAlertTime(type: AlertType, raisedAt: number): number {
  if (type !== 'NIGHT_DRIVING') return raisedAt;
  const s = dopSettings();
  const d = new Date(raisedAt);
  const len = ((s.nightEndHour - s.nightStartHour + 24) % 24) || 8;
  d.setHours((s.nightStartHour + Math.floor(((raisedAt / 60_000) % 997) / 997 * len)) % 24, 5 + (raisedAt % 50), 0, 0);
  return d.getTime();
}

const CALL_NOTES: Record<IncidentType, string[]> = {
  SOS: [
    'Driver reached: panic button pressed by mistake, he is safe.',
    'Driver reached: confirmed safe, stopped for a roadside police check.',
    'Local police informed. Driver is safe and moving again.',
  ],
  TAMPER: [
    'Driver reached: device cover was opened during a service visit, no damage.',
    'Technician sent to inspect the device.',
  ],
  POWER_CUT: [
    'Driver reached: battery cable was loose, reconnected.',
    'Vehicle is at the workshop, power will be restored.',
  ],
  DEVICE_FAULT: [
    'Driver reached: vehicle was in a no-signal area.',
    'Device restarted from the platform.',
  ],
  ROUTE_DEVIATION: [
    'Driver reached: diversion because of road work.',
    'Driver reached: took a bypass to avoid a traffic jam.',
  ],
  LONG_STOPPAGE: [
    'Driver reached: waiting for loading at the exchange office.',
    'Vehicle broke down, replacement vehicle being arranged.',
  ],
  ZONE_ENTRY_EXIT: [
    'Driver reached: entered the hub area for an approved loading.',
    'Driver reached: took a wrong exit, back on the route.',
  ],
  ZONE_DELAY: [
    'Driver reached: waiting for bags to be loaded at the hub.',
    'Hub in-charge confirmed a delay in the sorting.',
  ],
  SKIPPED_CHECKPOINT: [
    'Driver reached: the checkpoint office was closed, he went on.',
    'Driver reached: he missed the turn to the checkpoint.',
  ],
  NIGHT_DRIVING: [
    'Driver reached: this is the approved night run.',
    'Driver reached: running late, he was asked to halt for the night.',
  ],
  CONTINUOUS_DRIVING: [
    'Driver reached: he will stop for a rest at the next halt.',
    'Second driver took over the wheel.',
  ],
  OTHER: ['Driver contacted.'],
};

const RESOLUTIONS: Record<IncidentType, string[]> = {
  SOS: ['Closed: false alarm.', 'Closed: driver safe, no help needed.'],
  TAMPER: ['Closed: cover refitted, device checked.', 'Closed: no damage found.'],
  POWER_CUT: ['Closed: power restored.', 'Closed: cable fixed by the technician.'],
  DEVICE_FAULT: ['Closed: device back online.', 'Closed: device restarted, data resumed.'],
  ROUTE_DEVIATION: ['Closed: approved diversion.', 'Closed: back on the planned route.'],
  LONG_STOPPAGE: ['Closed: vehicle moving again.', 'Closed: replacement vehicle took over.'],
  ZONE_ENTRY_EXIT: ['Closed: entry was approved.', 'Closed: vehicle back on the planned route.'],
  ZONE_DELAY: ['Closed: vehicle left the zone.', 'Closed: delay explained by the hub.'],
  SKIPPED_CHECKPOINT: ['Closed: checkpoint covered on the way back.', 'Closed: reason noted.'],
  NIGHT_DRIVING: ['Closed: approved night run.', 'Closed: driver halted for the night.'],
  CONTINUOUS_DRIVING: ['Closed: driver took a rest break.', 'Closed: second driver took over.'],
  OTHER: ['Closed.'],
};

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rnd(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function km(a: LatLng, b: LatLng): number {
  const R = 6371;
  const rad = (d: number): number => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function bearing(a: LatLng, b: LatLng): number {
  const rad = (d: number): number => (d * Math.PI) / 180;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

interface RouteModel {
  route: DopRoute;
segKm: number[];
plan: [Plan, Plan];
  cycleMs: number;
  fwdOff: number;
  revOff: number;
  seed: RouteSeed;
}

interface VehicleModel {
  index: number;
  id: string;
  regNo: string;
  route: RouteModel;
phase: number;
shiftMs: number;
gap: number;
  legDur: number;
  driverName: string;
  driverPhone: string | null;
  driverLicence: string;
  ownership: 'hired' | 'departmental';
  contractor: string;
  vehicleType: string;
  deviceImei: string;
  batteryV: number;
  capacityKg: number;
role: '' | 'offA' | 'offB' | 'warn' | 'tkRes' | 'tkOpen';
  circle: string;
}

interface ModelState {
  position: LatLng;
  heading: number;
  speedKmph: number;
  status: VehicleStatus;
  nextStop: string;
  etaMin: number | null;
}

@Injectable({ providedIn: 'root' })
export class DemoDopFeed extends DopFeed implements OnDestroy {
  private routeModels: RouteModel[] = SEEDS.map(s => this.buildRoute(s));
  private vehicles: VehicleModel[] = this.buildFleet();
private circleFleet: Map<string, VehicleModel[]> = this.groupByCircle();
  private circleNames: string[] = [...this.circleFleet.keys()].sort();
  private seededSchedules = this.seedSchedules();
  private acked = new Map<string, number>();
private saved: SavedSettings = this.loadSettings();
private inc: SavedIncidents = this.loadIncidents();
private tk: SavedTickets = this.loadTickets();
private scope = inject(DopScopeService);
  readonly demoCircles = [...new Set(SEEDS.map(x => x.circle))].sort();
  private scopeSub: Subscription = this.scope.circle$.pipe(skip(1)).subscribe(() => {
    this.stale(); // the cached fleet belongs to the old circle: rebuild it now, not after up to 3 s
    this.emit();
  });
private demoAlerts: Omit<DopAlert, 'acknowledgedAt'>[] = [];
  private nextDemoAt = Date.now() + 35_000;
  private timer: ReturnType<typeof setInterval> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;

  private snapshotSubject = new BehaviorSubject<DopSnapshot>(
    this.buildSnapshot(Date.now())
  );
  private connectionSubject = new BehaviorSubject<ConnectionState>('connecting');

  readonly isSample: boolean = true;
  readonly snapshot$: Observable<DopSnapshot> =
    this.snapshotSubject.asObservable();
  readonly connection$: Observable<ConnectionState> =
    this.connectionSubject.asObservable();

  connect(): void {
    if (this.timer) return;
    this.connectionSubject.next('connecting');
    this.connectTimer = setTimeout(
      () => this.connectionSubject.next('live'),
      600
    );
    this.timer = setInterval(() => this.emit(), TICK_MS);
    this.emit();
  }

  disconnect(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.timer = null;
    this.connectTimer = null;
  }

  private doAcknowledge(alertId: string): void {
    if (!this.acked.has(alertId)) this.acked.set(alertId, Date.now());
    this.emit();
  }

  private doSaveRouteSettings(change: RouteSettingsChange): void {
    this.saved.radii[change.routeId] = { ...change.stopRadii };
    for (const d of change.drivers) {
      this.saved.drivers[d.vehicleId] = { name: d.name, phone: d.phone };
    }
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.saved));
    } catch {
      /* private mode: the change lasts until the page is reloaded */
    }
    this.emit();
  }

  private loadSettings(): SavedSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) return { radii: {}, drivers: {}, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return { radii: {}, drivers: {} };
  }
private routeWithSettings(route: DopRoute): DopRoute {
    const radii = this.saved.radii[route.id];
    if (!radii) return route;
    return {
      ...route,
      stops: route.stops.map(s => ({ ...s, radiusM: radii[s.geofenceId ?? ''] ?? radii[s.name] ?? s.radiusM })),
    };
  }

  private doLogIncident(input: NewIncident, by: string): string {
    const id = `INC-M-${Date.now()}`;
    this.inc.manual.push({
      id,
      vehicleId: input.vehicleId,
      type: input.type,
      note: input.note,
      openedAt: Date.now(),
      by,
    });
    this.persistIncidents();
    this.emit();
    return id;
  }

  private doIncidentAction(
    incidentId: string,
    kind: Exclude<IncidentActionKind, 'opened'>,
    text: string,
    by: string
  ): void {
    const now = Date.now();
    const cur = this.snapshotSubject.value.incidents.find(i => i.id === incidentId);
    if (!cur || cur.status === 'resolved') return;
    const st: IncidentState = this.inc.state[incidentId] ?? { actions: [] };
    const push = (k: IncidentActionKind, t: string): void => {
      st.actions.push({ at: now, by, kind: k, text: t });
    };
    const takeUp = (): void => {
      if (cur.acknowledgedAt === null && st.acknowledgedAt === undefined) {
        st.acknowledgedAt = now;
        push('acknowledge', 'Acknowledged');
      }
      if (cur.status === 'open' && st.status === undefined) st.status = 'in-progress';
    };

    switch (kind) {
      case 'acknowledge':
        takeUp();
        break;
      case 'call':
      case 'note':
        takeUp();
        push(kind, text);
        break;
      case 'escalate': {
        takeUp();
        const next = Math.min(3, incidentTimers(cur, now).level + 1) as 1 | 2 | 3;
        st.forcedLevel = next;
        push('escalate', `Escalated to ${levelName(cur.type, next)}${text ? `: ${text}` : ''}`);
        break;
      }
      case 'vendor': {
        takeUp();
        st.vendorTicket = `PMU-${1000 + (now % 9000)}`;
        push('vendor', `Vendor PMU ticket ${st.vendorTicket} raised${text ? `: ${text}` : ''}`);
        break;
      }
      case 'resolve':
        takeUp();
        st.status = 'resolved';
        st.resolvedAt = now;
        st.resolution = text;
        push('resolve', text);
        break;
    }
    this.inc.state[incidentId] = st;
    this.persistIncidents();
    this.emit();
  }
private gpsLost(v: VehicleModel, now: number): boolean {
    return rnd(v.index, Math.floor(now / (30 * MIN)) * 3 + 5) < 0.008;
  }
private gsmSignal(v: VehicleModel, now: number): number {
    const weak = rnd(v.index, 22) < 0.012;
    const base = weak ? 3 + rnd(v.index, 23) * 5 : 13 + rnd(v.index, 21) * 13;
    const wiggle = (rnd(v.index, Math.floor(now / HOUR) + 40) - 0.5) * 4;
    return Math.max(weak ? 0 : 11, Math.min(28, Math.round(base + wiggle)));
  }

  private doRaiseTicket(input: NewTicket, by: string): string {
    const n = this.tk.manual.length + 1;
    const id = `VT-M-${Date.now()}`;
    this.tk.manual.push({
      id,
      code: `VT-${2000 + n}`,
      vehicleId: input.vehicleId,
      type: input.type,
      note: input.note,
      openedAt: Date.now(),
      by,
    });
    this.persistTickets();
    this.emit();
    return id;
  }

  private doTicketAction(
    ticketId: string,
    kind: Exclude<TicketActionKind, 'opened'>,
    text: string,
    by: string
  ): void {
    const now = Date.now();
    const cur = this.snapshotSubject.value.tickets.find(t => t.id === ticketId);
    if (!cur) return;
    // A resolved ticket can only be reopened or get a note (the live server records a note on any ticket); other actions stay refused.
    if (cur.status === 'resolved' && kind !== 'reopen' && kind !== 'note') return;
    const st: TicketState = this.tk.state[ticketId] ?? { actions: [] };
    const push = (k: TicketActionKind, t: string): void => {
      st.actions.push({ at: now, by, kind: k, text: t });
    };
    switch (kind) {
      case 'note':
        push('note', text);
        break;
      case 'vendor-ref':
        st.vendorRef = text;
        st.status = 'with-vendor';
        push('vendor-ref', `Vendor ticket number ${text}`);
        break;
      case 'resolve':
        st.status = 'resolved';
        st.resolvedAt = now;
        st.resolution = text;
        push('resolve', text);
        break;
      case 'reopen':
        st.status = cur.vendorRef || st.vendorRef ? 'with-vendor' : 'open';
        st.resolvedAt = null;
        st.resolution = null;
        push('reopen', text || 'Reopened');
        break;
    }
    this.tk.state[ticketId] = st;
    this.persistTickets();
    this.emit();
  }

  private loadTickets(): SavedTickets {
    try {
      const raw = localStorage.getItem(TICKETS_KEY);
      if (raw) return { manual: [], state: {}, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return { manual: [], state: {} };
  }

  private persistTickets(): void {
    try {
      localStorage.setItem(TICKETS_KEY, JSON.stringify(this.tk));
    } catch {
      /* private mode: the change lasts until the page is reloaded */
    }
  }
private buildTickets(now: number): DopTicket[] {
    const types: TicketType[] = ['OFFLINE', 'POWER_CUT', 'GPS', 'BATTERY', 'SIGNAL', 'TAMPER', 'OFFLINE'];
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const noon = dayStart.getTime() + 12 * HOUR;
    const anchor = noon > now ? noon - DAY : noon; // stable history that is never in the future
    const out: DopTicket[] = [];

    const make = (
      id: string,
      code: string,
      v: VehicleModel,
      type: TicketType,
      detail: string,
      openedAt: number,
      openedBy: string,
      seedActions: TicketAction[],
      seedStatus: TicketStatus,
      seedRef: string | null,
      seedResolvedAt: number | null,
      seedResolution: string | null
    ): void => {
      const st = this.tk.state[id];
      const status = st?.status ?? seedStatus;
      const resolvedAt = st && 'resolvedAt' in st ? (st.resolvedAt ?? null) : seedResolvedAt;
      const resolution = st && 'resolution' in st ? (st.resolution ?? null) : seedResolution;
      out.push({
        id,
        code,
        vehicleId: v.id,
        regNo: v.regNo,
        routeName: v.route.route.name,
        deviceImei: v.deviceImei,
        type,
        detail,
        openedAt,
        openedBy,
        status,
        vendorRef: st?.vendorRef ?? seedRef,
        resolvedAt: status === 'resolved' ? resolvedAt : null,
        resolution: status === 'resolved' ? resolution : null,
        actions: [...seedActions, ...(st?.actions ?? [])].sort((a, b) => a.at - b.at),
      });
    };

    this.vehicles.forEach(v => {
      if (v.role === 'warn') return; // keeps a device that needs a ticket in every circle
      const forced = v.role === 'offA' || v.role === 'offB' || v.role === 'tkRes' || v.role === 'tkOpen';
      if (!forced && rnd(v.index, 4001) >= 0.22) return;
      const ageH = forced ? (v.role === 'tkRes' ? 30 + Math.floor(rnd(v.index, 4002) * 100) : 3 + Math.floor(rnd(v.index, 4002) * 30)) : 1 + Math.floor(Math.pow(rnd(v.index, 4002), 2.3) * 150);
      const openedAt = anchor - ageH * HOUR;
      if (openedAt > now - 20 * MIN) return;
      const type: TicketType = v.role === 'offA' ? 'OFFLINE' : v.role === 'offB' ? 'SIGNAL' : v.role === 'tkOpen' ? 'GPS' : types[Math.floor(rnd(v.index, 4003) * types.length)];
      const target = TICKET_TARGET_HOURS[type];
      const slow = !forced && rnd(v.index, 4007) < 0.09; // about one fix in eleven overshoots the target
      const fixH = slow ? target * (1.1 + rnd(v.index, 4008) * 0.6) : target * (0.15 + rnd(v.index, 4006) * 0.8);
      const solved = v.role === 'tkRes' ? true : v.role === 'offA' || v.role === 'offB' || v.role === 'tkOpen' ? false : now - openedAt > fixH * HOUR && rnd(v.index, 4004) > 0.1;
      const withVendor = solved || v.role === 'offA' || v.role === 'tkOpen' || (v.role !== 'offB' && rnd(v.index, 4005) < 0.55);
      const ref = withVendor ? `PMU-${4000 + v.index * 7}` : null;
      const resolvedAt = solved ? openedAt + fixH * HOUR : null;
      const actions: TicketAction[] = [
        { at: openedAt, by: 'Control room', kind: 'opened', text: `${TICKET_LABEL[type]} on ${v.regNo}` },
      ];
      if (ref) {
        actions.push({ at: openedAt + 25 * MIN, by: 'Control room', kind: 'vendor-ref', text: `Vendor ticket number ${ref}` });
      }
      if (resolvedAt) {
        actions.push({ at: resolvedAt, by: 'Vendor PMU', kind: 'resolve', text: 'Visited the vehicle and fixed the device. Confirmed data on the platform.' });
      }
      make(
        `VT-S-${v.id}`,
        `VT-${1000 + v.index}`,
        v,
        type,
        `${TICKET_LABEL[type]} reported for device ${v.deviceImei}`,
        openedAt,
        'Control room',
        actions,
        solved ? 'resolved' : withVendor ? 'with-vendor' : 'open',
        ref,
        resolvedAt,
        solved ? 'Visited the vehicle and fixed the device. Confirmed data on the platform.' : null
      );
    });

    this.tk.manual.forEach(m => {
      const v = this.vehicles.find(x => x.id === m.vehicleId);
      if (!v) return;
      make(
        m.id,
        m.code,
        v,
        m.type,
        m.note,
        m.openedAt,
        m.by,
        [{ at: m.openedAt, by: m.by, kind: 'opened', text: m.note }],
        'open',
        null,
        null,
        null
      );
    });
    return out.sort((a, b) => b.openedAt - a.openedAt);
  }

  private loadIncidents(): SavedIncidents {
    try {
      const raw = localStorage.getItem(INCIDENTS_KEY);
      if (raw) return { manual: [], state: {}, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return { manual: [], state: {} };
  }

  private persistIncidents(): void {
    try {
      localStorage.setItem(INCIDENTS_KEY, JSON.stringify(this.inc));
    } catch {
      /* private mode: the change lasts until the page is reloaded */
    }
  }
private buildIncidents(
    alerts: DopAlert[],
    trips: DopTrip[],
    vehicles: DopVehicle[],
    now: number,
    range: [number, number]
  ): DopIncident[] {
    const byId = new Map(vehicles.map(v => [v.id, v] as const));
    const seeds: IncidentSeed[] = [];

    const fromAlert: Partial<Record<DopAlert['type'], IncidentType>> = {
      SOS: 'SOS',
      TAMPER: 'TAMPER',
      POWER_CUT: 'POWER_CUT',
      OFFLINE: 'DEVICE_FAULT',
      STOPPAGE: 'LONG_STOPPAGE',
      ZONE_ENTRY_EXIT: 'ZONE_ENTRY_EXIT',
      ZONE_DELAY: 'ZONE_DELAY',
      SKIPPED_CHECKPOINT: 'SKIPPED_CHECKPOINT',
      NIGHT_DRIVING: 'NIGHT_DRIVING',
      CONTINUOUS_DRIVING: 'CONTINUOUS_DRIVING',
    };
    for (const a of alerts) {
      const type = fromAlert[a.type];
      if (!type) continue;
      const share = a.type === 'OFFLINE' ? 30 : a.severity === 'critical' && !(a.type in PLATFORM_ALERT_NOTE) ? 100 : 15;
      if (hashStr(a.id + ':inc') % 100 >= share) continue;
      seeds.push({
        id: `INC-${a.id}`,
        code: `INC-${10000 + (hashStr(a.id) % 90000)}`,
        vehicleId: a.vehicleId,
        type,
        severity: a.severity === 'critical' ? 'critical' : 'warning',
        source: 'alert',
        detail:
          type === 'DEVICE_FAULT'
            ? 'The tracking device has not reported for more than 15 minutes.'
            : type === 'LONG_STOPPAGE'
              ? 'The vehicle has been halted away from a stop for longer than allowed.'
              : type in PLATFORM_ALERT_NOTE
              ? PLATFORM_ALERT_NOTE[type as keyof typeof PLATFORM_ALERT_NOTE]
              : 'Raised by the vehicle device and logged automatically.',
        openedAt: a.raisedAt,
        by: 'System',
      });
    }

    for (const t of trips) {
      if (t.deviationKm === null || t.deviationKm < dopSettings().deviationKm) continue;
      const cut = t.id.lastIndexOf('-L');
      const v = this.vehicles.find(x => x.id === t.vehicleId);
      const k = Number(t.id.slice(cut + 2));
      const dev = v ? this.deviationFor(v, k, t.stops.length) : null;
      if (!dev) continue;
      const dep = t.stops[dev.seg].expectedDeparture as number;
      const arr = t.stops[dev.seg + 1].expectedArrival as number;
      seeds.push({
        id: `INC-DEV-${t.id}`,
        code: `INC-${10000 + (hashStr(t.id) % 90000)}`,
        vehicleId: t.vehicleId,
        type: 'ROUTE_DEVIATION',
        severity: t.deviationKm >= 5 ? 'critical' : 'warning',
        source: 'deviation',
        detail: `Went up to ${t.deviationKm} km away from the planned route (${t.routeName}).`,
        openedAt: dep + dev.s * (arr - dep),
        by: 'System',
      });
    }

    seeds.push(...this.coverIncidents(range[0], range[1], now));

    this.inc.manual.forEach((m, i) =>
      seeds.push({
        id: m.id,
        code: `INC-M${String(i + 1).padStart(3, '0')}`,
        vehicleId: m.vehicleId,
        type: m.type,
        severity: m.type === 'OTHER' || m.type === 'LONG_STOPPAGE' ? 'warning' : 'critical',
        source: 'manual',
        detail: m.note,
        openedAt: m.openedAt,
        by: m.by,
      })
    );

    const out: DopIncident[] = [];
    for (const s of seeds) {
      const v = byId.get(s.vehicleId);
      if (!v || s.openedAt > now) continue;
      out.push(this.composeIncident(s, v, now));
    }
    return out.sort((a, b) => b.openedAt - a.openedAt);
  }

  private composeIncident(s: IncidentSeed, v: DopVehicle, now: number): DopIncident {
    const st = this.inc.state[s.id];
    const h = hashStr(s.id);
    const actions: IncidentAction[] = [
      {
        at: s.openedAt,
        by: s.by,
        kind: 'opened',
        text: s.source === 'manual' ? `Logged: ${s.detail}` : s.detail,
      },
    ];
    let status: IncidentStatus = 'open';
    let acknowledgedAt: number | null = null;
    let resolvedAt: number | null = null;
    let resolution: string | null = null;
    if (s.holdMs !== undefined && s.source !== 'manual') {
      const ackAt = s.openedAt + (1 + Math.floor(rnd(h, 12) * 4)) * MIN;
      if (now >= ackAt) {
        acknowledgedAt = ackAt;
        status = 'in-progress';
        actions.push({ at: ackAt, by: 'Operator', kind: 'acknowledge', text: 'Acknowledged' });
        const callAt = ackAt + 3 * MIN;
        if (callAt <= now) actions.push({ at: callAt, by: 'Operator', kind: 'call', text: CALL_NOTES[s.type][h % CALL_NOTES[s.type].length] });
      }
      if (now >= s.openedAt + s.holdMs && acknowledgedAt !== null) {
        resolvedAt = s.openedAt + s.holdMs;
        status = 'resolved';
        resolution = RESOLUTIONS[s.type][h % RESOLUTIONS[s.type].length];
        actions.push({ at: resolvedAt, by: 'Floor manager', kind: 'resolve', text: resolution });
      }
    } else if (s.source !== 'manual' && now - s.openedAt > 40 * MIN) {
      const r = rnd(h, 11);
      const ackAt = s.openedAt + (1 + Math.floor(rnd(h, 12) * 4)) * MIN;
      const resAt = s.openedAt + (12 + Math.floor(rnd(h, 13) * 170)) * MIN;
      const calls = CALL_NOTES[s.type];
      const ress = RESOLUTIONS[s.type];
      const age = now - s.openedAt;
      const solvedShare = age > 8 * HOUR ? 1 : age > 3 * HOUR ? 0.95 : 0.75;
      const unsolved = s.source === 'deviation' && rnd(h, 14) < 0.08;
      if (r < 0.985) {
        acknowledgedAt = ackAt;
        status = 'in-progress';
        actions.push({ at: ackAt, by: 'Operator', kind: 'acknowledge', text: 'Acknowledged' });
        const callAt = ackAt + 3 * MIN;
        if (callAt <= now) {
          actions.push({ at: callAt, by: 'Operator', kind: 'call', text: calls[h % calls.length] });
        }
        if (!unsolved && r < solvedShare && resAt <= now) {
          status = 'resolved';
          resolvedAt = resAt;
          resolution = ress[h % ress.length];
          actions.push({ at: resAt, by: 'Floor manager', kind: 'resolve', text: resolution });
        }
      }
    }
    if (st) {
      if (st.acknowledgedAt !== undefined) acknowledgedAt = st.acknowledgedAt;
      if (st.status) status = st.status;
      if (st.resolvedAt !== undefined) resolvedAt = st.resolvedAt;
      if (st.resolution !== undefined) resolution = st.resolution;
      actions.push(...st.actions);
    }
    actions.sort((a, b) => a.at - b.at);

    return {
      id: s.id,
      code: s.code,
      vehicleId: v.id,
      regNo: v.regNo,
      routeName: v.routeName,
      driverName: v.driverName,
      driverPhone: v.driverPhone,
      type: s.type,
      severity: s.severity,
      source: s.source,
      detail: s.detail,
      openedAt: s.openedAt,
      acknowledgedAt,
      status,
      forcedLevel: st?.forcedLevel ?? null,
      resolvedAt,
      resolution,
      vendorTicket: st?.vendorTicket ?? null,
      actions,
    };
  }

  ngOnDestroy(): void {
    this.scopeSub.unsubscribe();
    this.disconnect();
  }

  private emit(): void {
    const now = Date.now();
    if (now >= this.nextDemoAt) {
      this.addDemoAlert(now);
      this.nextDemoAt = now + this.demoGapMs();
    }
    this.snapshotSubject.next(this.buildSnapshot(now));
  }
private demoGapMs(): number {
    try {
      const sec = Number(localStorage.getItem('dop.demoAlertEverySec'));
      if (sec > 0) return sec * 1000;
    } catch {
      /* ignore */
    }
    return 150_000 + Math.floor(Math.random() * 150_000);
  }

  private isNightHour(h: number): boolean {
    const s = dopSettings();
    return s.nightStartHour <= s.nightEndHour ? h >= s.nightStartHour && h < s.nightEndHour : h >= s.nightStartHour || h < s.nightEndHour;
  }

  private addDemoAlert(now: number): void {
    const v = this.vehicles[Math.floor(Math.random() * this.vehicles.length)];
    const kinds: [AlertType, AlertSeverity][] = [
      ['OVER_SPEED', 'warning'],
      ['OVER_SPEED', 'warning'],
      ['OVER_SPEED', 'warning'],
      ['OVER_SPEED', 'warning'],
      ['POWER_CUT', 'critical'],
      ['LATE_TRIP', 'warning'],
      ['HARSH_BRAKING', 'warning'],
      ['HARSH_ACCEL', 'warning'],
      ['RASH_TURN', 'warning'],
      ...NEW_ALERT_KINDS.filter(([t]) => t !== 'NIGHT_DRIVING' || this.isNightHour(new Date(now).getHours())),
    ];
    const [type, severity] = kinds[Math.floor(Math.random() * kinds.length)];
    this.demoAlerts.push({
      id: `DEMO-${now}`,
      vehicleId: v.id,
      regNo: v.regNo,
      type,
      severity,
      raisedAt: now - PIPELINE_MS, // the device sent it a moment ago
      ackDeadline: now - PIPELINE_MS + ACK_MS,
    });
    this.demoAlerts = this.demoAlerts.slice(-30);
  }

  private groupByCircle(): Map<string, VehicleModel[]> {
    const m = new Map<string, VehicleModel[]>();
    for (const v of this.vehicles) m.set(v.circle, [...(m.get(v.circle) ?? []), v]);
    return m;
  }
private seedSchedules(): boolean {
    try {
      const key = 'dop.reportSchedules';
      const raw = localStorage.getItem(key);
      const cur = raw ? JSON.parse(raw) : [];
      if (Array.isArray(cur) && cur.length > 0) return false;
      const now = Date.now();
      localStorage.setItem(
        key,
        JSON.stringify([
          { id: 'S-sample1', reportId: 'punctuality', routeId: '', frequency: 'daily', time: '07:00', recipients: 'mms.control@example.in, parcel.directorate@example.in', createdAt: now - 12 * DAY },
          { id: 'S-sample2', reportId: 'sla-compliance', routeId: '', frequency: 'weekly', time: '09:30', recipients: 'circle.office@example.in', createdAt: now - 20 * DAY },
          { id: 'S-sample3', reportId: 'mis-summary', routeId: '', frequency: 'monthly', time: '08:00', recipients: 'director.mailops@example.in, finance.cell@example.in', createdAt: now - 45 * DAY },
        ])
      );
      return true;
    } catch {
      return false;
    }
  }
private circleScale(c: string): number {
    return Math.min(4.7, Math.max(1, (this.circleFleet.get(c)?.length ?? 12) / 12));
  }
private coverAlerts(from: number, to: number, now: number): DopAlert[] {
    const out: DopAlert[] = [];
    const kinds: [AlertType, AlertSeverity, number, boolean][] = [
      ['OVER_SPEED', 'warning', 9, true],
      ['HARSH_BRAKING', 'warning', 3, true],
      ['HARSH_ACCEL', 'warning', 2, true],
      ['RASH_TURN', 'warning', 2, true],
      ['ZONE_ENTRY_EXIT', 'critical', 2, true],
      ['ZONE_DELAY', 'warning', 3, true],
      ['SKIPPED_CHECKPOINT', 'critical', 3, true],
      ['NIGHT_DRIVING', 'warning', 2, true],
      ['CONTINUOUS_DRIVING', 'warning', 2, true],
      ['SOS', 'critical', 0.8, false],
      ['POWER_CUT', 'critical', 1, true],
      ['TAMPER', 'critical', 0.75, true],
      ['OFFLINE', 'warning', 1, true],
      ['DEVIATION', 'critical', 1.2, true],
      ['STOPPAGE', 'warning', 1.5, true],
    ];
    const end = Math.min(to, now);
    this.circleNames.forEach((c, ci) => {
      const fleet = this.circleFleet.get(c) as VehicleModel[];
      const scale = this.circleScale(c);
      kinds.forEach(([type, severity, perDay, scaled], ki) => {
        const step = DAY / (perDay * (scaled ? scale : 1));
        const key = ci * 100 + ki;
        for (let j = Math.floor(from / step) - 1; j <= Math.floor(end / step) + 1; j++) {
          const t = fitAlertTime(type, Math.floor((j + 0.1 + 0.8 * rnd(key, j)) * step));
          if (t < from || t > end) continue;
          const v = fleet[Math.floor(rnd(key + 7, j) * fleet.length)];
          const sev: AlertSeverity = type === 'DEVIATION' && rnd(key + 9, j) < 0.5 ? 'warning' : severity;
          out.push(this.makeAlert(`${v.id}-${type}-C${key}-${j}`, v, type, sev, t));
        }
      });
      const pool: [AlertType, AlertSeverity][] = [['POWER_CUT', 'critical'], ['OVER_SPEED', 'warning'], ['SKIPPED_CHECKPOINT', 'critical'], ['STOPPAGE', 'warning'], ['ZONE_ENTRY_EXIT', 'critical'], ['CONTINUOUS_DRIVING', 'warning'], ['HARSH_BRAKING', 'warning']];
      const step = DAY / 4.5;
      const low = Math.max(from, now - ALERT_KEEP);
      for (let j = Math.floor(low / step) - 1; j <= Math.floor(end / step) + 1; j++) {
        const t = Math.floor((j + 0.15 + 0.7 * rnd(ci + 900, j)) * step);
        if (t < low || t > end) continue;
        const v = fleet[Math.floor(rnd(ci + 950, j) * fleet.length)];
        const [type, severity] = pool[(ci + j) % pool.length];
        const id = `${v.id}-${type}-P${ci}-${j}`;
        out.push({ id, vehicleId: v.id, regNo: v.regNo, type, severity, raisedAt: t, ackDeadline: t + ACK_MS, acknowledgedAt: this.acked.get(id) ?? null });
      }
    });
    return out;
  }
private coverIncidents(from: number, to: number, now: number): IncidentSeed[] {
    const out: IncidentSeed[] = [];
    const end = Math.min(to, now);
    this.circleNames.forEach((c, ci) => {
      const fleet = this.circleFleet.get(c) as VehicleModel[];
      const holdTypes: IncidentType[] =
        ci % 2 === 0
          ? ['ROUTE_DEVIATION', 'OTHER', 'LONG_STOPPAGE', 'DEVICE_FAULT', 'ZONE_DELAY', 'SKIPPED_CHECKPOINT', 'NIGHT_DRIVING', 'CONTINUOUS_DRIVING']
          : ['ZONE_ENTRY_EXIT', 'OTHER', 'ZONE_DELAY', 'DEVICE_FAULT', 'SKIPPED_CHECKPOINT', 'CONTINUOUS_DRIVING', 'NIGHT_DRIVING', 'OTHER'];
      const quick: IncidentType[] = ['ROUTE_DEVIATION', 'LONG_STOPPAGE', 'OTHER', 'ZONE_ENTRY_EXIT', 'DEVICE_FAULT', 'SKIPPED_CHECKPOINT'];
      const streams: [number, number, number, IncidentType[], number][] = [
        [3 * HOUR, 12 * 60, 16 * 60, holdTypes, 1],
        [4 * HOUR, 20, 120, quick, 2],
      ];
      for (const [step, h0, h1, types, sid] of streams) {
        for (let j = Math.floor(from / step) - 1; j <= Math.floor(end / step) + 1; j++) {
          const t = Math.floor((j + 0.1 + 0.6 * rnd(ci * 10 + sid, j)) * step);
          if (t < from || t > end) continue;
          const type = types[(j + ci + 1000) % types.length];
          const v = fleet[Math.floor(rnd(ci * 10 + sid + 5, j) * fleet.length)];
          const id = `INC-COV-${ci}-${sid}-${j}`;
          out.push({
            id,
            code: `INC-${10000 + (hashStr(id) % 90000)}`,
            vehicleId: v.id,
            type,
            severity: ['ROUTE_DEVIATION', 'ZONE_ENTRY_EXIT', 'SKIPPED_CHECKPOINT', 'DEVICE_FAULT'].includes(type) ? 'critical' : 'warning',
            source: 'alert',
            detail:
              type === 'OTHER'
                ? 'Reported by the driver on the phone: vehicle problem on the road.'
                : type === 'LONG_STOPPAGE'
                  ? 'The vehicle has been halted away from a stop for longer than allowed.'
                  : type === 'DEVICE_FAULT'
                    ? 'The tracking device has not reported for more than 15 minutes.'
                    : type === 'ROUTE_DEVIATION'
                      ? 'The vehicle is more than the allowed distance away from the planned route.'
                      : type in PLATFORM_ALERT_NOTE
                        ? PLATFORM_ALERT_NOTE[type as keyof typeof PLATFORM_ALERT_NOTE]
                        : 'Raised by the vehicle device and logged automatically.',
            openedAt: t,
            by: 'System',
            holdMs: (h0 + Math.floor(rnd(ci * 10 + sid + 6, j) * (h1 - h0))) * MIN,
          });
        }
      }
    });
    return out;
  }
private freshAlerts(now: number): DopAlert[] {
    const out: DopAlert[] = [];
    const STEP = 150_000;
    const kinds: [AlertType, AlertSeverity][] = [['OVER_SPEED', 'warning'], ['HARSH_BRAKING', 'warning'], ['ZONE_DELAY', 'warning'], ['RASH_TURN', 'warning'], ['CONTINUOUS_DRIVING', 'warning'], ['HARSH_ACCEL', 'warning']];
    this.circleNames.forEach((c, ci) => {
      const fleet = this.circleFleet.get(c) as VehicleModel[];
      for (let j = Math.floor((now - 10 * MIN) / STEP); j <= Math.floor(now / STEP); j++) {
        const t = j * STEP + Math.floor(rnd(ci + 700, j) * 70_000);
        if (t > now || t < now - 10 * MIN) continue;
        const v = fleet[Math.floor(rnd(ci + 710, j) * fleet.length)];
        const [type, severity] = kinds[(j + ci) % kinds.length];
        const id = `${v.id}-${type}-F${ci}-${j}`;
        const ackAt = t + Math.round((4.4 + rnd(ci + 720, j) * 0.5) * MIN);
        out.push({ id, vehicleId: v.id, regNo: v.regNo, type, severity, raisedAt: t, ackDeadline: t + ACK_MS, acknowledgedAt: this.acked.get(id) ?? (ackAt <= now ? ackAt : null) });
      }
    });
    return out;
  }
private guaranteeStatuses(vehicles: DopVehicle[], now: number): void {
    const byC = new Map<string, DopVehicle[]>();
    vehicles.forEach(v => byC.set(v.circle, [...(byC.get(v.circle) ?? []), v]));
    for (const [c, vs] of byC) {
      for (const st of ['running', 'idle', 'halted'] as const) {
        if (vs.some(v => v.status === st)) continue;
        const live = vs.filter(v => v.status !== 'offline');
        const roomy = live.filter(v => vs.filter(x => x.status === v.status).length >= 2);
        const pool = roomy.length ? roomy : live;
        if (!pool.length) continue;
        const v = pool[hashStr(c + st + Math.floor(now / (20 * MIN))) % pool.length];
        v.status = st;
        v.speedKmph = st === 'running' ? 34 + (hashStr(v.id + st) % 28) : 0;
        v.ignition = st !== 'halted';
      }
    }
  }

  private buildRoute(seed: RouteSeed): RouteModel {
    const stops: DopStop[] = seed.stops.map(([name, lat, lng]) => ({
      name,
      lat,
      lng,
      radiusM: DEFAULT_RADIUS_M,
    }));
    const raw: number[] = [];
    for (let i = 0; i < stops.length - 1; i++) raw.push(km(stops[i], stops[i + 1]));
    const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
    const segKm = raw.map(d => (d / rawSum) * seed.km);
    const dwellTotal = seed.fwd.dep.reduce((a, d, j) => a + (j > 0 && j < seed.fwd.dep.length - 1 ? d - seed.fwd.arr[j] : 0), 0);
    return {
      route: {
        id: seed.id,
        name: seed.name,
        color: seed.color,
        circle: seed.circle,
        kind: 'AIRTN',
        distanceKm: seed.km,
        avgSpeedKmph: Math.round(seed.km / (seed.fwd.dur / 60)),
        haltMin: Math.round(dwellTotal / Math.max(1, stops.length - 2)),
        stops,
      },
      segKm,
      plan: [seed.fwd, seed.rev],
      cycleMs: seed.cycleDays * 86_400_000,
      fwdOff: seed.fwd.startMin * MIN,
      revOff: seed.revOffMin * MIN,
      seed,
    };
  }

  private buildFleet(): VehicleModel[] {
    const phoneOf = (n: number): string => {
      const s = `${['98', '99', '97', '94', '90', '88', '70', '63', '79', '81'][Math.floor(rnd(n, 806) * 10)]}${String(100000 + Math.floor(rnd(n, 807) * 899999)).slice(0, 6)}${String(1000 + Math.floor(rnd(n, 809) * 8999))}`;
      return `+91 ${s.slice(0, 5)} ${s.slice(5, 10)}`;
    };
    const list: VehicleModel[] = [];
    let n = 1;
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const usedNames = new Set<string>();
    const usedRegs = new Set<string>();
    const circleSize = new Map<string, number>();
    this.routeModels.forEach(m => circleSize.set(m.seed.circle, (circleSize.get(m.seed.circle) ?? 0) + m.seed.vehicles));
    const circlePos = new Map<string, number>();
    for (const model of this.routeModels) {
      const seed = model.seed;
      const region = CIRCLE_REGION[seed.circle] ?? 'north';
      const names = driverNames(region);
      const contractors = CONTRACTORS[seed.circle] ?? ['Bharat Roadlines Pvt Ltd'];
      const legDur = Math.max(seed.fwd.dur, seed.rev.dur);
      const days = seed.cycleDays;
      for (let k = 0; k < seed.vehicles; k++) {
        const departmental = rnd(n, 501) < 0.3;
        const spare = rnd(n, 502) < 0.05 && seed.vehicles >= 14;
        const gap = spare ? 6 : 1;
        const offMin = k === 0 ? 0 : Math.round((k * days * 1440) / seed.vehicles + (rnd(n, 503) - 0.5) * 20);
        const shiftMin = 0;
        const cn = circleSize.get(seed.circle) ?? 12;
        const cp = circlePos.get(seed.circle) ?? 0;
        circlePos.set(seed.circle, cp + 1);
        const step = Math.max(1, Math.floor(cn / 7));
        const roleAt = [0, 1, 2, 3, 4, 5, 6].find(j => (1 + j * step) % cn === cp);
        const role = (['offA', 'offB', 'warn', 'tkRes', 'tkRes', 'tkRes', 'tkOpen'] as const)[roleAt ?? 9] ?? '';
        let name = '';
        for (let tries = 0; tries < 40; tries++) {
          const f = names.first[Math.floor(rnd(n, 510 + tries) * names.first.length)];
          const l = names.last[Math.floor(rnd(n, 560 + tries) * names.last.length)];
          name = `${f} ${l}`;
          if (f === l) continue;
          if (!usedNames.has(name) && f !== l) break;
        }
        usedNames.add(name);
        let reg = '';
        for (let tries = 0; tries < 40; tries++) {
          const rto = seed.rto[Math.floor(rnd(n, 600 + tries) * seed.rto.length)];
          const letters = String.fromCharCode(65 + Math.floor(rnd(n, 650 + tries) * 26), 65 + Math.floor(rnd(n, 700 + tries) * 26));
          reg = `${seed.prefix}${String(rto).padStart(2, '0')} ${letters} ${String(1000 + Math.floor(rnd(n, 750 + tries) * 8999))}`;
          if (!usedRegs.has(reg)) break;
        }
        usedRegs.add(reg);
        const batteryDegraded = rnd(n, 9) < 0.01 || role === 'warn';
        const lic = `${seed.prefix}${String(seed.rto[Math.floor(rnd(n, 801) * seed.rto.length)]).padStart(2, '0')}${2004 + Math.floor(rnd(n, 802) * 18)}${String(1000000 + Math.floor(rnd(n, 803) * 8999999))}`;
        list.push({
          index: n,
          id: `V${String(n).padStart(3, '0')}`,
          regNo: reg,
          route: model,
          phase: dayStart.getTime() + (spare ? Math.floor(rnd(n, 504) * days * gap) * 86_400_000 : offMin * MIN),
          shiftMs: shiftMin * MIN,
          gap,
          legDur: legDur * MIN,
          driverName: name,
          driverPhone: rnd(n, 805) < 0.05 ? null : phoneOf(n),
          driverLicence: lic,
          ownership: departmental ? 'departmental' : 'hired',
          contractor: departmental ? `${seed.circle} Circle (departmental)` : contractors[Math.floor(rnd(n, 808) * contractors.length)],
          vehicleType: VEHICLE_BY_TONNES(seed.tonnes),
          capacityKg: seed.tonnes * 1000,
          deviceImei: `86391708${String(1000000 + ((n * 7919 + 1234567) % 8999999))}`,
          role,
          circle: seed.circle,
          batteryV: role === 'warn' ? 3.22 : batteryDegraded
            ? Math.round((3.3 + rnd(n, 11) * 0.2) * 100) / 100
            : Math.round((3.65 + rnd(n, 7) * 0.53) * 100) / 100,
        });
        n++;
      }
    }
    return list;
  }
private legStart(v: VehicleModel, k: number): number {
    const c = Math.floor(k / 2);
    const back = ((k % 2) + 2) % 2 === 1;
    return v.phase + v.shiftMs + c * v.route.cycleMs * v.gap + (back ? v.route.revOff : v.route.fwdOff);
  }
private legAt(v: VehicleModel, t: number): number {
    let k = 2 * Math.floor((t - v.phase - v.shiftMs) / (v.route.cycleMs * v.gap));
    while (this.legStart(v, k + 1) <= t) k++;
    while (this.legStart(v, k) > t) k--;
    return k;
  }

  private legDelay(v: VehicleModel, k: number): number {
    const poor = rnd(v.index, 77) < 0.12;
    const r0 = rnd(v.index, k + 1000);
    const r = poor ? Math.pow(r0, 0.6) : Math.pow(r0, 1.04);
    if (r < 0.84) return Math.round(-2 + (r / 0.84) * 7);
    if (r < 0.935) return 6 + Math.round(Math.pow((r - 0.84) / 0.095, 1.3) * 23);
    return 30 + Math.round(((r - 0.935) / 0.065) * 30);
  }

  private buildTrip(v: VehicleModel, k: number, now: number): DopTrip {
    const stops = v.route.route.stops;
    const m = stops.length;
    const forward = ((k % 2) + 2) % 2 === 0;
    const order = stops.map((_, i) => i);
    if (!forward) order.reverse();

    const start = this.legStart(v, k);
    const plan = v.route.plan[forward ? 0 : 1];
    const d = this.legDelay(v, k);
    const schedArr: (number | null)[] = [];
    const schedDep: (number | null)[] = [];
    for (let j = 0; j < m; j++) {
      schedArr.push(j === 0 ? null : start + plan.arr[j] * MIN);
      schedDep.push(j === m - 1 ? null : start + plan.dep[j] * MIN);
    }
    const leftOrigin = now >= (schedDep[0] as number);
    const tripStops: TripStop[] = order.map((idx, j) => {
      const delayMs = leftOrigin ? Math.round((d * j) / (m - 1)) * MIN : 0;
      const expArr = schedArr[j] === null ? null : (schedArr[j] as number) + delayMs;
      const expDep = schedDep[j] === null ? null : (schedDep[j] as number) + delayMs;
      return {
        name: stops[idx].name,
        scheduledArrival: schedArr[j],
        scheduledDeparture: schedDep[j],
        arrivedAt: expArr !== null && expArr <= now ? expArr : null,
        departedAt: expDep !== null && expDep <= now ? expDep : null,
        expectedArrival: expArr,
        expectedDeparture: expDep,
      };
    });

    const last = tripStops[m - 1];
    const state = !leftOrigin
      ? 'scheduled'
      : last.arrivedAt !== null
        ? 'completed'
        : 'running';

    let delayMin = 0;
    if (state !== 'scheduled') {
      const reached = tripStops.filter(s => s.arrivedAt !== null);
      const lastReached = reached[reached.length - 1];
      if (lastReached && lastReached.scheduledArrival !== null) {
        delayMin = Math.round(
          ((lastReached.arrivedAt as number) - lastReached.scheduledArrival) / MIN
        );
      } else {
        const t0 = schedDep[0] as number;
        const total = ((schedArr[m - 1] as number) - t0) || 1;
        delayMin = Math.round((d * Math.min(1, (now - t0) / total)));
      }
    }
    const dev = this.deviationFor(v, k, m);
    let deviationKm: number | null = null;
    if (dev && state !== 'scheduled') {
      const depSeg = tripStops[dev.seg].expectedDeparture as number;
      const arrSeg = tripStops[dev.seg + 1].expectedArrival as number;
      if (now >= depSeg + dev.s * (arrSeg - depSeg)) deviationKm = dev.maxKm;
    }

    return {
      id: `${v.id}-L${k}`,
      vehicleId: v.id,
      regNo: v.regNo,
      routeId: v.route.route.id,
      routeName: v.route.route.name,
      from: tripStops[0].name,
      to: tripStops[m - 1].name,
      state,
      delayMin,
      distanceKm: Math.round(v.route.segKm.reduce((a, b) => a + b, 0)),
      deviationKm,
      capacityKg: v.capacityKg,
      loadKg: state === 'scheduled' ? null : this.loadOf(v, `${v.id}-L${k}`),
      stops: tripStops,
    };
  }
private loadOf(v: VehicleModel, tripId: string): number | null {
    const h = hashStr(tripId + ':load');
    if (h % 10 === 0) return null;
    const u = ((h >>> 4) % 1000) / 1000;
    return Math.round((v.capacityKg * (0.1 + 0.86 * Math.pow(u, 0.7))) / 5) * 5;
  }
private harshOf(trip: DopTrip, now: number): { kind: 'HARSH_BRAKING' | 'HARSH_ACCEL' | 'RASH_TURN'; t: number }[] {
    const first = trip.stops[0];
    const last = trip.stops[trip.stops.length - 1];
    const start = first.departedAt ?? first.scheduledDeparture ?? 0;
    const end = last.arrivedAt ?? last.expectedArrival ?? last.scheduledArrival ?? start;
    const h = hashStr(trip.id + ':harsh');
    const dh = hashStr(trip.vehicleId + ':drv') % 100;
    const driverFactor = dh < 8 ? 5 : dh < 33 ? 0.1 : 0.9;
    const n = Math.min(8, Math.round((h % 5) * driverFactor * 0.42));
    const kinds = ['HARSH_BRAKING', 'HARSH_ACCEL', 'RASH_TURN', 'HARSH_BRAKING'] as const;
    const out: { kind: (typeof kinds)[number]; t: number }[] = [];
    for (let i = 0; i < n; i++) {
      const f = ((hashStr(trip.id + ':h' + i) % 1000) + 1) / 1002;
      const t = Math.round(start + f * (end - start));
      if (t <= now) out.push({ kind: kinds[(h + i) % kinds.length], t });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  private devLegs?: Map<string, Set<string>>;
private coverDeviation(v: VehicleModel, k: number): boolean {
    const BLOCK = 12 * HOUR;
    const tz = new Date().getTimezoneOffset() * MIN;
    const block = Math.floor((this.legStart(v, k) - tz) / BLOCK);
    const key = v.circle + '|' + block;
    const legs = (this.devLegs ??= new Map<string, Set<string>>());
    let hit = legs.get(key);
    if (!hit) {
      let best: { id: string; h: number } | null = null;
      for (const x of this.circleFleet.get(v.circle) ?? []) {
        const k0 = this.legAt(x, (block + 1) * BLOCK + tz);
        for (const kk of [k0, k0 - 1]) {
          const st = this.legStart(x, kk);
          if (st < block * BLOCK + tz || st >= (block + 1) * BLOCK + tz) continue;
          if (!best || st < best.h) best = { id: x.id + ':' + kk, h: st };
        }
      }
      hit = new Set(best ? [best.id] : []);
      legs.set(key, hit);
    }
    return hit.has(v.id + ':' + k);
  }
private deviationFor(
    v: VehicleModel,
    k: number,
    m: number
  ): { seg: number; s: number; e: number; maxKm: number } | null {
    const cover = this.coverDeviation(v, k);
    if (!cover && rnd(v.index, k + 5000) >= 0.015) return null;
    const seg = cover ? 0 : Math.min(m - 2, Math.floor(rnd(v.index, k + 5100) * (m - 1)));
    const s = cover ? 0.06 + rnd(v.index, k + 5200) * 0.06 : 0.2 + rnd(v.index, k + 5200) * 0.35;
    const e = Math.min(0.95, s + 0.2 + rnd(v.index, k + 5300) * 0.25);
    const maxKm = Math.round((2 + rnd(v.index, k + 5400) * 10) * 10) / 10;
    return { seg, s, e, maxKm };
  }

  trackFor(tripId: string): Observable<DopTrack | null> {
    return of(this.buildTrack(tripId, Date.now())).pipe(delay(250));
  }
private legModel(
    v: VehicleModel,
    k: number,
    ts: TripStop[],
    coords: DopStop[]
  ): Leg[] {
    const legs: Leg[] = [];
    const m = ts.length;
    const fwd = ((k % 2) + 2) % 2 === 0;
    const limit = dopSettings().speedLimitKmph;
    const sh = hashStr(v.id + ':spd') % 100;
    const kind = sh < 7 ? 2 : sh < 37 ? 0 : 1; // 7 % weak drivers, 30 % careful, the rest normal
    const speeder = rnd(v.index, k * 17 + 9000) < [0.1, 0.27, 0.9][kind];
    const runs = speeder ? [1 + Math.floor(rnd(v.index, k * 17 + 9001) * 2), 1 + Math.floor(rnd(v.index, k * 17 + 9001) * 3), 2 + Math.floor(rnd(v.index, k * 17 + 9001) * 5)][kind] : 0;
    const runLegs: number[] = [];
    for (let r = 0; r < runs; r++) runLegs.push(Math.min(m - 2, Math.floor(rnd(v.index, k * 17 + 9010 + r) * (m - 1))));
    for (let i = 0; i < m - 1; i++) {
      const dep = ts[i].expectedDeparture as number;
      const arr = ts[i + 1].expectedArrival as number;
      const dur = arr - dep;
      const legKm = v.route.segKm[fwd ? i : m - 2 - i];
      let haltStart = 0;
      let haltEnd = 0;
      const pHalt = dur > 6 * HOUR ? 0.7 : dur > 3 * HOUR ? 0.5 : 0.28;
      if (rnd(v.index, k * 31 + i + 7000) < pHalt) {
        const long = rnd(v.index, k * 31 + i + 7300) < 0.17;
        const haltDur = long
          ? Math.min(0.3 * dur, (22 + Math.floor(rnd(v.index, k * 31 + i + 7400) * 18)) * MIN)
          : Math.min(0.15 * dur, (5 + Math.floor(rnd(v.index, k * 31 + i + 7100) * 14)) * MIN);
        haltStart = dep + (0.2 + rnd(v.index, k * 31 + i + 7200) * 0.5) * dur;
        haltEnd = haltStart + haltDur;
      }
      const count = Math.max(6, Math.round(dur / (8 * MIN)));
      const raw: number[] = [];
      for (let j = 0; j < count; j++) raw.push(0.78 + rnd(v.index, k * 97 + i * 13 + j + 8000) * 0.4);
      const mine = runLegs.filter(x => x === i).length;
      if (mine > 0 && legKm > 0) {
        const moving = Math.max(1, dur - (haltEnd - haltStart));
        const base = legKm / (moving / HOUR);
        const picks: { j: number; q: number }[] = [];
        for (let r = 0; r < mine; r++) {
          const j = Math.floor(rnd(v.index, k * 97 + i * 13 + r + 9100) * count);
          const top = limit + 2 + Math.floor(rnd(v.index, k * 97 + i * 13 + r + 9200) * 24);
          if (!picks.some(p => p.j === j)) picks.push({ j, q: top / base });
        }
        const sumQ = picks.reduce((a, p) => a + p.q, 0);
        if (sumQ < count * 0.5) {
          const others = raw.reduce((a, x, j) => a + (picks.some(p => p.j === j) ? 0 : x), 0);
          const mean = others / (count - sumQ);
          picks.forEach(p => (raw[p.j] = p.q * mean));
        }
      }
      const mean = raw.reduce((a, b) => a + b, 0) / count;
      legs.push({
        dep,
        arr,
        km: legKm,
        haltStart,
        haltEnd,
        buckets: raw.map(x => x / mean),
      });
    }
    void coords;
    return legs;
  }
reportData(from: number, to: number): Observable<ReportData> {
    return of(null).pipe(
      delay(60),
      map(() => this.buildReportData(from, to, Date.now()))
    );
  }

  private buildReportData(from: number, to: number, now: number): ReportData {
    const end = Math.min(to, now);
    const trips: DopTrip[] = [];
    const facts: Record<string, TripFacts> = {};
    const alerts: DopAlert[] = [];
    const offlineMin: Record<string, number> = {};
    const vehicles = this.snapshotSubject.value.vehicles;

    for (const v of this.vehicles) {
      const kFrom = this.legAt(v, from - v.legDur) - 1;
      const kTo = this.legAt(v, end) + 1;
      for (let k = kFrom; k <= kTo; k++) {
        const trip = this.buildTrip(v, k, now);
        const dep = trip.stops[0].expectedDeparture as number;
        if (trip.state === 'scheduled' || dep < from || dep >= end) continue;
        trips.push(trip);
        facts[trip.id] = this.tripFacts(v, k, trip, now);
        alerts.push(...this.tripAlerts(v, trip, now));
      }
      alerts.push(...this.alertsInRange(v, from, end));
      offlineMin[v.id] = this.offlineMinutes(v, from, end);
    }
    alerts.push(...this.coverAlerts(from, end, now));
    alerts.sort((a, b) => b.raisedAt - a.raisedAt);
    const incidents = this.buildIncidents(alerts, trips, vehicles, now, [from, end]).filter(
      i => i.openedAt >= from && i.openedAt < end
    );
    return this.scopedReport({
      from,
      to,
      now,
      routes: this.routeModels.map(r => this.routeWithSettings(r.route)),
      vehicles,
      trips,
      facts,
      alerts,
      incidents,
      offlineMin,
    });
  }
private scopedReport(d: ReportData): ReportData {
    const c = this.scope.circle;
    if (c === 'all') return d;
    const routes = d.routes.filter(r => r.circle === c);
    const rid = new Set(routes.map(r => r.id));
    const vehicles = d.vehicles.filter(v => rid.has(v.routeId));
    const vid = new Set(vehicles.map(v => v.id));
    const trips = d.trips.filter(t => rid.has(t.routeId));
    const facts: Record<string, TripFacts> = {};
    trips.forEach(t => (facts[t.id] = d.facts[t.id]));
    return {
      ...d,
      routes,
      vehicles,
      trips,
      facts,
      alerts: d.alerts.filter(a => vid.has(a.vehicleId)),
      incidents: d.incidents.filter(i => vid.has(i.vehicleId)),
      offlineMin: Object.fromEntries(Object.entries(d.offlineMin).filter(([id]) => vid.has(id))),
    };
  }
private tripFacts(v: VehicleModel, k: number, trip: DopTrip, now: number): TripFacts {
    const all = v.route.route.stops;
    const order = all.map((_, i) => i);
    if (((k % 2) + 2) % 2 !== 0) order.reverse();
    const coords: DopStop[] = order.map(i => all[i]);
    const legs = this.legModel(v, k, trip.stops, coords);

    let movingMs = 0;
    let standingMs = 0;
    let distanceKm = 0;
    let overspeedMs = 0;
    let overspeedCount = 0;
    let maxSpeed = 0;
    const halts: TripFacts['halts'] = [];
    const harsh = this.harshOf(trip, now);

    for (let j = 1; j < trip.stops.length - 1; j++) {
      const s = trip.stops[j];
      if (s.arrivedAt !== null && s.departedAt !== null) standingMs += s.departedAt - s.arrivedAt;
    }
    legs.forEach((l, i) => {
      if (l.dep >= now) return; // not started yet
      const end = Math.min(l.arr, now);
      const dur = l.arr - l.dep;
      const haltLen = l.haltEnd - l.haltStart;
      const haltDone = haltLen > 0 ? Math.max(0, Math.min(l.haltEnd, end) - l.haltStart) : 0;
      const movingFull = dur - haltLen;
      const moving = end - l.dep - haltDone;
      const base = l.km / (movingFull / HOUR);
      distanceKm += l.km * Math.max(0, moving / movingFull);
      movingMs += moving;
      standingMs += haltDone;
      if (haltDone > 0) {
        halts.push({ start: l.haltStart, end: Math.min(l.haltEnd, end), from: coords[i].name, to: coords[i + 1].name });
      }
      let run = false;
      const done = end >= l.arr ? l.buckets.length : Math.floor(((end - l.dep) / dur) * l.buckets.length);
      for (const b of l.buckets.slice(0, done)) {
        const speed = base * b;
        maxSpeed = Math.max(maxSpeed, speed);
        if (speed > dopSettings().speedLimitKmph) {
          overspeedMs += movingFull / l.buckets.length;
          if (!run) overspeedCount++;
          run = true;
        } else {
          run = false;
        }
      }
    });

    return {
      tripId: trip.id,
      distanceKm: Math.round(distanceKm),
      movingMin: Math.round(movingMs / MIN),
      standingMin: Math.round(standingMs / MIN),
      halts,
      overspeedMin: Math.round(overspeedMs / MIN),
      overspeedCount,
      maxSpeedKmph: Math.round(maxSpeed),
      harshBraking: harsh.filter(x => x.kind === 'HARSH_BRAKING').length,
      harshAccel: harsh.filter(x => x.kind === 'HARSH_ACCEL').length,
      rashTurn: harsh.filter(x => x.kind === 'RASH_TURN').length,
    };
  }
private offlineMinutes(v: VehicleModel, from: number, to: number): number {
    let total = 0;
    for (const [a, b] of this.offlineSpans(v, from, to)) {
      const s = Math.max(from, a);
      const e = Math.min(to, b);
      if (e > s) total += (e - s) / MIN;
    }
    return Math.round(total);
  }
private alertsInRange(v: VehicleModel, from: number, to: number): DopAlert[] {
    const out: DopAlert[] = [];
    const now = Date.now();
    for (let w = Math.floor(from / ALERT_WINDOW); w <= Math.floor(to / ALERT_WINDOW); w++) {
      const alarm = this.alarmAt(v, w);
      if (!alarm) continue;
      const [type, severity] = alarm;
      const raisedAt = fitAlertTime(type, w * ALERT_WINDOW + Math.floor(rnd(v.index, w) * ALERT_WINDOW));
      if (raisedAt > now || raisedAt < from || raisedAt > to) continue;
      out.push(this.makeAlert(`${v.id}-${type}-${w}`, v, type, severity, raisedAt));
    }
    for (const [start] of this.offlineSpans(v, from, to)) {
      const raisedAt = start + dopSettings().offlineMin * MIN;
      if (now - start <= dopSettings().offlineMin * MIN || raisedAt < from || raisedAt > to) continue;
      out.push(this.makeAlert(`${v.id}-OFFLINE-${start}`, v, 'OFFLINE', 'warning', raisedAt));
    }
    return out;
  }

  private buildTrack(tripId: string, now: number): DopTrack | null {
    const cut = tripId.lastIndexOf('-L');
    if (cut < 0) return null;
    const v = this.vehicles.find(x => x.id === tripId.slice(0, cut));
    const k = Number(tripId.slice(cut + 2));
    if (!v || !Number.isFinite(k)) return null;

    const trip = this.buildTrip(v, k, now);
    if (trip.state === 'scheduled') return null;
    const all = v.route.route.stops;
    const order = all.map((_, i) => i);
    if (((k % 2) + 2) % 2 !== 0) order.reverse();
    const coords: DopStop[] = order.map(i => all[i]);
    const ts = trip.stops;
    const m = ts.length;
    const startT = ts[0].expectedDeparture as number;
    const endT = Math.min(now, ts[m - 1].expectedArrival as number);
    const dev = this.deviationFor(v, k, m);
    const legs = this.legModel(v, k, ts, coords);

    const points: TrackPoint[] = [];
    const offKm: number[] = [];
    const sample = (t: number): void => {
      for (let i = 1; i < m; i++) {
        const a = ts[i].expectedArrival as number;
        const d = (ts[i].expectedDeparture ?? a) as number;
        if (t >= a && (t < d || i === m - 1)) {
          const nxt = coords[Math.min(i + 1, m - 1)];
          points.push({
            t,
            lat: coords[i].lat,
            lng: coords[i].lng,
            speedKmph: 0,
            heading: bearing(coords[i], nxt === coords[i] ? coords[i - 1] : nxt),
          });
          offKm.push(0);
          return;
        }
      }
      let i = legs.findIndex(l => t >= l.dep && t < l.arr);
      if (i < 0) i = t < legs[0].dep ? 0 : legs.length - 1;
      const l = legs[i];
      const dur = l.arr - l.dep;
      const haltLen = l.haltEnd - l.haltStart;
      const moving = dur - haltLen;
      let tau: number;
      let halted = false;
      if (haltLen > 0 && t >= l.haltStart) {
        halted = t < l.haltEnd;
        tau = t >= l.haltEnd ? t - l.dep - haltLen : l.haltStart - l.dep;
      } else {
        tau = t - l.dep;
      }
      const u = Math.min(1, Math.max(0, tau / moving));
      const n = l.buckets.length;
      const bi = Math.min(n - 1, Math.floor(u * n));
      let p = 0;
      for (let j = 0; j < bi; j++) p += l.buckets[j] / n;
      p += (l.buckets[bi] * (u * n - bi)) / n;

      const a = coords[i];
      const b = coords[i + 1];
      const heading = bearing(a, b);
      let lat = a.lat + (b.lat - a.lat) * p;
      let lng = a.lng + (b.lng - a.lng) * p;
      let off = 0;
      if (dev && dev.seg === i && p > dev.s && p < dev.e) {
        off = dev.maxKm * Math.sin((Math.PI * (p - dev.s)) / (dev.e - dev.s));
        const perp = ((heading + 90) * Math.PI) / 180;
        lat += (off * Math.cos(perp)) / 111;
        lng += (off * Math.sin(perp)) / (111 * Math.cos((lat * Math.PI) / 180));
      }
      const base = l.km / (moving / HOUR);
      points.push({
        t,
        lat,
        lng,
        speedKmph: halted ? 0 : Math.round(base * l.buckets[bi]),
        heading,
      });
      offKm.push(off);
    };

    for (let t = startT; t < endT; t += TRACK_STEP_MS) sample(t);
    sample(endT);
    const events: TrackEvent[] = [];
    let n = 0;
    const push = (e: Omit<TrackEvent, 'id'>): void => {
      events.push({ ...e, id: `${tripId}-E${n++}` });
    };

    for (let j = 0; j < m; j++) {
      const s = ts[j];
      const first = j === 0;
      const last = j === m - 1;
      const start = (first ? s.expectedDeparture : s.expectedArrival) as number;
      if (start > endT) continue;
      const finish = Math.min(endT, (last ? s.expectedArrival : s.expectedDeparture) as number);
      const plan = (first ? s.scheduledDeparture : s.scheduledArrival) as number;
      const late = Math.round((start - plan) / MIN);
      const status = Math.abs(late) <= 5 ? 'on time' : late > 0 ? `${late} min late` : `${-late} min early`;
      push({
        type: 'stop',
        start,
        end: finish,
        lat: coords[j].lat,
        lng: coords[j].lng,
        title: first ? `Left ${s.name}` : last ? `Reached ${s.name}` : `Stop: ${s.name}`,
        detail: first || last ? status : `${Math.round((finish - start) / MIN)} min halt, ${status}`,
        severity: 'info',
      });
    }

    legs.forEach((l, i) => {
      if (l.haltEnd > l.haltStart && l.haltStart <= endT) {
        const mins = Math.round((Math.min(endT, l.haltEnd) - l.haltStart) / MIN);
        const at = points.find(pt => pt.t >= l.haltStart) ?? points[0];
        push({
          type: 'halt',
          start: l.haltStart,
          end: Math.min(endT, l.haltEnd),
          lat: at.lat,
          lng: at.lng,
          title: 'Unscheduled halt',
          detail: `${mins} min between ${coords[i].name} and ${coords[i + 1].name}`,
          severity: mins >= 15 ? 'warning' : 'info',
        });
      }
    });
    let run: TrackPoint[] = [];
    const flush = (): void => {
      if (run.length === 0) return;
      const top = run.reduce((a, b) => (b.speedKmph > a.speedKmph ? b : a));
      push({
        type: 'overspeed',
        start: run[0].t,
        end: run[run.length - 1].t + TRACK_STEP_MS,
        lat: top.lat,
        lng: top.lng,
        title: 'Over-speed',
        detail: `Up to ${top.speedKmph} km/h for ${Math.max(1, Math.round((run.length * TRACK_STEP_MS) / MIN))} min (limit ${dopSettings().speedLimitKmph})`,
        severity: top.speedKmph >= 90 ? 'critical' : 'warning',
      });
      run = [];
    };
    for (const pt of points) {
      if (pt.speedKmph > dopSettings().speedLimitKmph) run.push(pt);
      else flush();
    }
    flush();
    for (const x of this.harshOf(trip, now)) {
      if (points.length === 0 || x.t > points[points.length - 1].t) continue;
      const at = points.reduce((a, b) => (Math.abs(b.t - x.t) < Math.abs(a.t - x.t) ? b : a));
      push({
        type: 'harsh',
        start: x.t,
        end: x.t,
        lat: at.lat,
        lng: at.lng,
        title: ALERT_LABEL[x.kind],
        detail: `Sent by the device at ${at.speedKmph} km/h`,
        severity: 'warning',
      });
    }
    const off = offKm.map((x, i) => (x > 0.05 ? i : -1)).filter(i => i >= 0);
    if (off.length > 0) {
      const maxKm = Math.max(...off.map(i => offKm[i]));
      const at = points[off[Math.floor(off.length / 2)]];
      push({
        type: 'deviation',
        start: points[off[0]].t,
        end: points[off[off.length - 1]].t,
        lat: at.lat,
        lng: at.lng,
        title: 'Off the planned route',
        detail: `Up to ${maxKm.toFixed(1)} km away from the route for ${Math.max(1, Math.round((off.length * TRACK_STEP_MS) / MIN))} min`,
        severity: (maxKm >= 5 ? 'critical' : maxKm >= 2 ? 'warning' : 'info') as EventSeverity,
      });
    }

    events.sort((a, b) => a.start - b.start);
    let covered = 0;
    let haltedMs = 0;
    let movingMs = 0;
    let maxSpeed = 0;
    for (const pt of points.slice(0, -1)) {
      covered += (pt.speedKmph * TRACK_STEP_MS) / HOUR;
      if (pt.speedKmph === 0) haltedMs += TRACK_STEP_MS;
      else movingMs += TRACK_STEP_MS;
      maxSpeed = Math.max(maxSpeed, pt.speedKmph);
    }
    return {
      tripId,
      points,
      events,
      plannedPath: coords.map(c => ({ lat: c.lat, lng: c.lng })),
      distanceKm: Math.round(covered),
      maxSpeedKmph: maxSpeed,
      avgSpeedKmph: movingMs > 0 ? Math.round(covered / (movingMs / HOUR)) : 0,
      movingMin: Math.round(movingMs / MIN),
      haltMin: Math.round(haltedMs / MIN),
    };
  }

  private tripsInWindow(v: VehicleModel, now: number): DopTrip[] {
    const from = this.legAt(v, now - PAST_WINDOW - v.legDur);
    const to = this.legAt(v, now + FUTURE_WINDOW) + 1;
    const out: DopTrip[] = [];
    for (let k = from; k <= to; k++) out.push(this.buildTrip(v, k, now));
    return out;
  }
private currentTrip(v: VehicleModel, now: number): DopTrip {
    const k = this.legAt(v, now);
    const trip = this.buildTrip(v, k, now);
    return trip.state === 'completed' ? this.buildTrip(v, k + 1, now) : trip;
  }

  private stateAt(v: VehicleModel, trip: DopTrip, now: number): ModelState {
    const stops = v.route.route.stops;
    const byName = (name: string): DopStop =>
      stops.find(s => s.name === name) as DopStop;
    const at = (name: string): LatLng => ({
      lat: byName(name).lat,
      lng: byName(name).lng,
    });

    if (trip.state === 'scheduled') {
      const leaves = trip.stops[0].expectedDeparture ?? trip.stops[0].scheduledDeparture ?? 0;
      return {
        position: at(trip.from),
        heading: bearing(at(trip.stops[0].name), at(trip.stops[1].name)),
        speedKmph: 0,
        status: leaves - now < 30 * MIN ? 'idle' : 'halted',
        nextStop: trip.stops[1].name,
        etaMin: null,
      };
    }

    const ts = trip.stops;
    const j = ts.findIndex(s => s.arrivedAt !== null && s.departedAt === null);
    if (j >= 0) {
      const next = ts[Math.min(j + 1, ts.length - 1)];
      const sinceArrival = now - (ts[j].arrivedAt as number);
      const untilLeaves = ((ts[j].expectedDeparture ?? now) as number) - now;
      const dwell = ((ts[j].expectedDeparture ?? now) as number) - (ts[j].arrivedAt as number);
      const first = dwell >= 45 * MIN ? 25 * MIN : 10 * MIN;
      const last = dwell >= 45 * MIN ? 15 * MIN : 6 * MIN;
      return {
        position: at(ts[j].name),
        heading: bearing(at(ts[j].name), at(next.name)),
        speedKmph: 0,
        status: sinceArrival < first || untilLeaves < last ? 'idle' : 'halted',
        nextStop: next.name,
        etaMin:
          next.expectedArrival !== null
            ? Math.max(0, Math.ceil((next.expectedArrival - now) / MIN))
            : null,
      };
    }
    let leg = 0;
    for (let i = 0; i < ts.length - 1; i++) {
      if (ts[i].departedAt !== null) leg = i;
    }
    const a = ts[leg];
    const b = ts[leg + 1];
    const arrive = b.expectedArrival as number;
    const k = Number(trip.id.slice(trip.id.lastIndexOf('-L') + 2));
    const l = this.legModel(v, k, ts, [])[leg];
    const haltLen = l.haltEnd - l.haltStart;
    const moving = Math.max(1, l.arr - l.dep - haltLen);
    const inHalt = haltLen > 0 && now >= l.haltStart && now < l.haltEnd;
    const tau = haltLen > 0 && now >= l.haltStart ? (now >= l.haltEnd ? now - l.dep - haltLen : l.haltStart - l.dep) : now - l.dep;
    const u = Math.min(1, Math.max(0, tau / moving));
    const n = l.buckets.length;
    const bi = Math.min(n - 1, Math.floor(u * n));
    let p = 0;
    for (let q = 0; q < bi; q++) p += l.buckets[q] / n;
    p += (l.buckets[bi] * (u * n - bi)) / n;
    const pa = at(a.name);
    const pb = at(b.name);
    const heading = bearing(pa, pb);
    let lat = pa.lat + (pb.lat - pa.lat) * p;
    let lng = pa.lng + (pb.lng - pa.lng) * p;
    const dev = this.deviationFor(v, k, ts.length);
    if (dev && dev.seg === leg && p > dev.s && p < dev.e) {
      const off = dev.maxKm * Math.sin((Math.PI * (p - dev.s)) / (dev.e - dev.s));
      const perp = ((heading + 90) * Math.PI) / 180;
      lat += (off * Math.cos(perp)) / 111;
      lng += (off * Math.sin(perp)) / (111 * Math.cos((lat * Math.PI) / 180));
    }
    const base = l.km / (moving / HOUR);
    const noise = (rnd(v.index, Math.floor(now / 12_000)) - 0.5) * 6;
    const engineOn = hashStr(`${trip.id}:${leg}:eng`) % 5 >= 2;
    return {
      position: { lat, lng },
      heading,
      speedKmph: inHalt ? 0 : Math.max(6, Math.round(base * l.buckets[bi] + noise)),
      status: inHalt ? (engineOn ? 'idle' : 'halted') : 'running',
      nextStop: b.name,
      etaMin: Math.max(0, Math.ceil((arrive - now) / MIN)),
    };
  }
private offlineSpans(v: VehicleModel, from: number, to: number): [number, number][] {
    const out: [number, number][] = [];
    for (let w = Math.floor(from / OFFLINE_WINDOW); w <= Math.floor(to / OFFLINE_WINDOW); w++) {
      if (rnd(v.index, w * 7 + 3) < OFFLINE_CHANCE) out.push([w * OFFLINE_WINDOW, (w + 1) * OFFLINE_WINDOW]);
    }
    for (let e = Math.floor((from - 4 * DAY) / OFFLINE_EPOCH); e <= Math.floor(to / OFFLINE_EPOCH); e++) {
      if (rnd(v.index, e * 11 + 9) >= LONG_OFFLINE_CHANCE) continue;
      const s = e * OFFLINE_EPOCH + rnd(v.index, e * 11 + 10) * 2 * DAY;
      const end = s + (36 + rnd(v.index, e * 11 + 12) * 48) * HOUR;
      if (end > from && s < to) out.push([Math.floor(s), Math.floor(end)]);
    }
    const pin = this.circleNames.indexOf(v.circle);
    if ((v.role === 'offA' || v.role === 'offB') && pin >= 0) {
      const P = 4 * DAY;
      const off = ((pin * 29) % 96) * HOUR;
      for (let e = Math.floor((from - 5 * DAY) / P); e <= Math.floor(to / P); e++) {
        const s0 = e * P + off + (v.role === 'offB' ? 48 * HOUR : 0);
        const e0 = s0 + 48 * HOUR;
        if (e0 > from && s0 < to) out.push([s0, e0]);
      }
    }
    return out;
  }

  private offlineSince(v: VehicleModel, now: number): number | null {
    const hit = this.offlineSpans(v, now, now).find(([s, e]) => s <= now && now < e);
    return hit ? hit[0] : null;
  }
private alarmAt(v: VehicleModel, w: number): [AlertType, AlertSeverity] | null {
    const n = this.vehicles.length || 1;
    const per = (rate: number): number => rate / (72 * n);
    const table: [AlertType, AlertSeverity, number][] = [
      ['SOS', 'critical', per(0.35)],
      ['POWER_CUT', 'critical', per(0.55)],
      ['TAMPER', 'critical', per(0.3)],
      ['OVER_SPEED', 'warning', per(30)],
      ['HARSH_BRAKING', 'warning', per(6)],
      ['HARSH_ACCEL', 'warning', per(4)],
      ['RASH_TURN', 'warning', per(4)],
      ['ZONE_ENTRY_EXIT', 'warning', per(1.2)],
      ['ZONE_DELAY', 'warning', per(3)],
      ['SKIPPED_CHECKPOINT', 'warning', per(1.5)],
      ['NIGHT_DRIVING', 'warning', per(3)],
      ['CONTINUOUS_DRIVING', 'warning', per(2)],
    ];
    let x = rnd(v.index, w * 13 + 1);
    for (const [type, severity, p] of table) {
      if (x < p) return [type, severity];
      x -= p;
    }
    return null;
  }

  private buildSnapshot(now: number): DopSnapshot {
    const trips: DopTrip[] = [];
    const vehicles: DopVehicle[] = [];
    const alerts: DopAlert[] = [];

    for (const v of this.vehicles) {
      const own = this.tripsInWindow(v, now);
      trips.push(...own);

      const cur = this.currentTrip(v, now);
      const offlineSince = this.offlineSince(v, now);
      let lastPacket = latestPacket(v.index, now, PACKET_MS);
      if (offlineSince === null && this.stateAt(v, this.currentTrip(v, lastPacket), lastPacket).status === 'halted') {
        lastPacket = latestPacket(v.index, now, PACKET_OFF_MS);
      }
      const lastUpdate = offlineSince ?? lastPacket;
      const live = this.stateAt(
        v,
        offlineSince !== null || lastUpdate !== now ? this.currentTrip(v, lastUpdate) : cur,
        lastUpdate
      );

      const vehicleAlerts = this.alertsFor(v, cur, now, offlineSince);
      alerts.push(...vehicleAlerts);
      const powerCut = vehicleAlerts.some(
        a => a.type === 'POWER_CUT' && a.acknowledgedAt === null
      );
      const gpsFix = offlineSince === null && !this.gpsLost(v, now);

      vehicles.push({
        id: v.id,
        regNo: v.regNo,
        routeId: v.route.route.id,
        routeName: v.route.route.name,
        circle: v.route.route.circle,
        position: live.position,
        heading: live.heading,
        speedKmph: offlineSince !== null ? 0 : live.speedKmph,
        status: offlineSince !== null ? 'offline' : live.status,
        lastUpdate,
        tripId: cur.id,
        nextStop: live.nextStop,
        etaMin: offlineSince !== null ? null : live.etaMin,
        delayMin: cur.delayMin,
        driverName: this.saved.drivers[v.id]?.name ?? v.driverName,
        driverPhone: this.saved.drivers[v.id]
          ? this.saved.drivers[v.id].phone
          : v.driverPhone,
        driverLicence: v.driverLicence,
        ownership: v.ownership,
        contractor: v.contractor,
        vehicleType: v.vehicleType,
        deviceImei: v.deviceImei,
        internalBatteryV: v.batteryV,
        mainBatteryV: powerCut ? 0 : Math.round((11.8 + rnd(v.index, 13) * 0.8) * 10) / 10,
        gpsFix: gpsFix,
        powerConnected: !powerCut,
        satellites: gpsFix ? 8 + Math.floor(rnd(v.index, Math.floor(now / (10 * MIN)) + 60) * 19) : 0,
        gsmSignal: this.gsmSignal(v, now),
        firmware: rnd(v.index, 31) < 0.015 ? 'V3.0.4' : 'V3.1.1',
        ignition: offlineSince === null && (live.status === 'running' || live.status === 'idle'),
        altitudeM: Math.round(20 + rnd(v.index, 71) * 180),
        operator: ['VODAFONE', 'AIRTEL', 'BSNL'][Math.floor(rnd(v.index, 72) * 3)],
        hdop: gpsFix ? Math.round((0.5 + rnd(v.index, Math.floor(now / (10 * MIN)) + 73) * 1.3) * 10) / 10 : 0,
        capacityKg: v.capacityKg,
        loadKg: cur.state === 'scheduled' ? null : this.loadOf(v, cur.id),
      });
    }

    this.guaranteeStatuses(vehicles, now);
    for (const v of vehicles) {
      v.offlineReason = this.matchOfflineReason(v);
    }
    alerts.push(...this.coverAlerts(now - ALERT_KEEP, now, now));
    alerts.push(...this.freshAlerts(now));
    for (const d of this.demoAlerts) {
      const delayMs = (90 + (hashStr(d.id) % 180)) * 1000;
      alerts.push({ ...d, acknowledgedAt: this.acked.get(d.id) ?? (d.raisedAt + delayMs <= now ? d.raisedAt + delayMs : null) });
    }
    alerts.sort((a, b) => b.raisedAt - a.raisedAt);
    return this.scoped({
      now,
      routes: this.routeModels.map(r => this.routeWithSettings(r.route)),
      vehicles,
      trips,
      alerts,
      incidents: this.buildIncidents(alerts, trips, vehicles, now, [now - 7 * DAY, now]),
      tickets: this.buildTickets(now),
    });
  }
private scoped(snap: DopSnapshot): DopSnapshot {
    const c = this.scope.circle;
    if (c === 'all') return snap;
    const routes = snap.routes.filter(r => r.circle === c);
    const rid = new Set(routes.map(r => r.id));
    const vehicles = snap.vehicles.filter(v => rid.has(v.routeId));
    const vid = new Set(vehicles.map(v => v.id));
    return {
      ...snap,
      routes,
      vehicles,
      trips: snap.trips.filter(t => rid.has(t.routeId)),
      alerts: snap.alerts.filter(a => vid.has(a.vehicleId)),
      incidents: snap.incidents.filter(i => vid.has(i.vehicleId)),
      tickets: snap.tickets.filter(t => vid.has(t.vehicleId)),
    };
  }

  private makeAlert(
    id: string,
    v: VehicleModel,
    type: AlertType,
    severity: AlertSeverity,
    raisedAt: number
  ): DopAlert {
    const now = Date.now();
    const delayMs = Math.round((0.5 + rnd(v.index, raisedAt % 977) * 4.2 + (rnd(v.index, raisedAt % 331) < 0.035 ? 4 : 0)) * MIN);
    const stuck = raisedAt > now - 8 * HOUR && rnd(v.index, Math.floor(raisedAt / MIN) + 7) < 0.06;
    const autoAck = !stuck && raisedAt + delayMs <= now ? raisedAt + delayMs : null;
    return {
      id,
      vehicleId: v.id,
      regNo: v.regNo,
      type,
      severity,
      raisedAt,
      ackDeadline: raisedAt + ACK_MS,
      acknowledgedAt: this.acked.get(id) ?? autoAck,
    };
  }
private tripAlerts(v: VehicleModel, cur: DopTrip, now: number): DopAlert[] {
    const out: DopAlert[] = [];
    const kTrip = Number(cur.id.slice(cur.id.lastIndexOf('-L') + 2));
    if (cur.deviationKm !== null && cur.deviationKm >= dopSettings().deviationKm) {
      const dev = this.deviationFor(v, kTrip, cur.stops.length);
      if (dev) {
        const dep = cur.stops[dev.seg].expectedDeparture as number;
        const arr = cur.stops[dev.seg + 1].expectedArrival as number;
        const at = dep + dev.s * (arr - dep);
        if (at <= now) {
          out.push(
            this.makeAlert(
              `${cur.id}-DEVIATION`,
              v,
              'DEVIATION',
              cur.deviationKm >= 5 ? 'critical' : 'warning',
              at
            )
          );
        }
      }
    }
    if (cur.state !== 'scheduled' && !Number.isNaN(kTrip)) {
      const all = v.route.route.stops;
      const order = all.map((_, i) => i);
      if (((kTrip % 2) + 2) % 2 !== 0) order.reverse();
      const coords: DopStop[] = order.map(i => all[i]);
      const need = dopSettings().stoppageMin * MIN;
      this.legModel(v, kTrip, cur.stops, coords).forEach((l, i) => {
        if (l.haltEnd - l.haltStart >= need && now >= l.haltStart + need) {
          if (rnd(v.index, kTrip * 31 + i + 7600) < 0.2) {
            out.push(this.makeAlert(`${cur.id}-STOP-${i}`, v, 'STOPPAGE', 'warning', l.haltStart + need));
          }
        }
      });
    }

    return out;
  }

  private alertsFor(
    v: VehicleModel,
    cur: DopTrip,
    now: number,
    offlineSince: number | null
  ): DopAlert[] {
    const out: DopAlert[] = [];
    const w1 = Math.floor(now / ALERT_WINDOW);
    for (let w = w1; w > w1 - ALERT_KEEP / ALERT_WINDOW; w--) {
      const alarm = this.alarmAt(v, w);
      if (!alarm) continue;
      const [type, severity] = alarm;
      const raisedAt = fitAlertTime(type, w * ALERT_WINDOW + Math.floor(rnd(v.index, w) * ALERT_WINDOW));
      if (raisedAt > now) continue;
      out.push(this.makeAlert(`${v.id}-${type}-${w}`, v, type, severity, raisedAt));
    }
    if (offlineSince !== null && now - offlineSince > dopSettings().offlineMin * MIN) {
      out.push(
        this.makeAlert(
          `${v.id}-OFFLINE-${offlineSince}`,
          v,
          'OFFLINE',
          'warning',
          offlineSince + dopSettings().offlineMin * MIN
        )
      );
    }

    out.push(...this.tripAlerts(v, cur, now));
    if (cur.state === 'running') {
      const late = cur.stops.find(
        s =>
          s.arrivedAt !== null &&
          s.scheduledArrival !== null &&
          s.arrivedAt - s.scheduledArrival >= 30 * MIN
      );
      if (late) {
        out.push(
          this.makeAlert(`${cur.id}-LATE`, v, 'LATE_TRIP', 'warning', late.arrivedAt as number)
        );
      }
    }
    return out;
  }

  readonly pollSeconds = 15; // the device sends a packet every 10-20 s (measured), so the map refreshes every 15 s
  private clockSkew = 0;
  private readonly auth = inject(AuthService);
private get operator(): string {
    return this.auth.user()?.userName || 'Control room';
  }
  private worldAt = 0;
  private worldSnap: DopSnapshot | null = null;
  private cache = new Map<string, { at: number; value: unknown }>();
  private logEntries: LogEntry[] = this.loadJson<LogEntry[]>('dop.shiftLog', []);
  private installList: InstallRequest[] = this.loadJson<InstallRequest[]>('dop.installRequests.v2', this.sampleInstalls());

  now(): number {
    return Date.now() + this.clockSkew;
  }
private world(): DopSnapshot {
    const t = Date.now();
    if (t >= this.nextDemoAt) {
      this.addDemoAlert(t);
      this.nextDemoAt = t + this.demoGapMs();
      this.worldSnap = null;
    }
    if (!this.worldSnap || t - this.worldAt > 3000) {
      this.worldSnap = this.buildSnapshot(t);
      this.worldAt = t;
    }
    return this.worldSnap;
  }

  private stale(): void {
    this.worldSnap = null;
  }
private reply<T>(work: () => T, ms = 180): Observable<T> {
    return defer(() => of(work())).pipe(delay(ms + Math.round(Math.random() * 160)));
  }
private cached<T>(key: string, ttlMs: number, work: () => T): T {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
    const value = work();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  private slice<T>(rows: T[], q: PageQuery): Page<T> {
    const size = Math.max(1, Math.min(100, q.size));
    const page = Math.max(0, q.page);
    return { rows: rows.slice(page * size, page * size + size), total: rows.length, page, size };
  }

  private matches(text: string[], q: string): boolean {
    const w = q.trim().toLowerCase();
    return !w || text.join(' ').toLowerCase().includes(w);
  }

  private loadJson<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw) as T;
    } catch {
      /* use the fallback */
    }
    return fallback;
  }

  private saveJson(key: string, v: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* the change lasts until the page is reloaded */
    }
  }

  private readonly refresh$ = new Subject<void>();

  readonly fleet$: Observable<FleetState> = // also refreshes the moment another circle is chosen, so the map does not wait for the next poll
  merge(timer(0, this.pollSeconds * 1000), this.scope.circle$.pipe(skip(1)), this.refresh$).pipe(
    filter(() => !document.hidden),
    map(() => this.fleetNow()),
    delay(200),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /** The demo has no live connection: its poll is the whole picture. */
  get fleetSnapshots$(): Observable<FleetState> {
    return this.fleet$;
  }

  get fleetLatest$(): Observable<FleetState | null> {
    return this.fleet$;
  }

  override refreshFleet(): void {
    this.stale();
    this.refresh$.next();
  }

  protected fleetNow(): FleetState {
    const snap = this.world();
    const onRoad = snap.vehicles;
    const counts = { running: 0, idle: 0, halted: 0, offline: 0 } as Record<VehicleStatus, number>;
    onRoad.forEach(v => counts[v.status]++);
    const open = snap.alerts.filter(a => a.acknowledgedAt === null && a.type !== 'LATE_TRIP');
    return {
      serverTime: Date.now(),
      receivedAt: Date.now(),
      vehicles: onRoad,
      counts,
      alerts: {
        open: open.length,
        critical: open.filter(a => a.severity === 'critical').length,
        unacknowledged: open.slice(0, 8).map(a => this.joinAlert(a, snap)),
      },
    };
  }

  private joinAlert(a: DopAlert, snap: DopSnapshot): DopAlert {
    const v = snap.vehicles.find(x => x.id === a.vehicleId);
    return v ? { ...a, routeName: v.routeName, driverName: v.driverName, driverPhone: v.driverPhone } : a;
  }

  routes(): Observable<DopRoute[]> {
    return this.reply(() => this.mergedRoutes());
  }

  private mergedRoutes(): DopRoute[] {
    return [...this.world().routes, ...this.customRoutes].map(r => {
      const base = this.routeStopsOverride.has(r.id) ? { ...r, stops: this.routeStopsOverride.get(r.id)! } : r;
      const ov = this.routeNames.get(r.id);
      const stops = this.zoneEdits.size ? base.stops.map(s => (s.geofenceId && this.zoneEdits.get(s.geofenceId) ? { ...s, ...this.zoneEdits.get(s.geofenceId)! } : s)) : base.stops;
      return { ...base, ...(ov?.name ? { name: ov.name } : {}), ...(ov?.circle ? { circle: ov.circle } : {}), stops };
    });
  }

  private mergedTrips(): DopTrip[] {
    const base = [...this.customTrips, ...this.world().trips];
    return base.map(t => {
      const ov = this.tripOverrides.get(t.id);
      return ov ? { ...t, ...ov } : t;
    });
  }

  routeDetail(routeId: string): Observable<RouteDetail> {
    return this.reply(() => {
      const snap = this.world();
      const route = snap.routes.find(r => r.id === routeId) as DopRoute;
      const vehicles = snap.vehicles.filter(v => v.routeId === routeId);
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      const schedule = snap.trips
        .filter(t => t.routeId === routeId && (t.stops[0].scheduledDeparture ?? 0) >= day.getTime() && (t.stops[0].scheduledDeparture ?? 0) < day.getTime() + 86_400_000)
        .sort((a, b) => (a.stops[0].scheduledDeparture ?? 0) - (b.stops[0].scheduledDeparture ?? 0))
        .slice(0, 24)
        .map(t => ({
          direction: `${t.from} to ${t.to}`,
          vehicleRegNo: t.regNo,
          stops: t.stops.map(x => ({ name: x.name, at: (x.scheduledArrival ?? x.scheduledDeparture ?? 0) as number })),
        }));
      return { route, vehicles, schedule };
    }, 300);
  }

  saveRouteSettings(change: RouteSettingsChange): Observable<void> {
    return this.reply(() => {
      this.doSaveRouteSettings(change);
      this.stale();
    }, 250);
  }

  alerts(q: AlertQuery): Observable<AlertList> {
    return this.reply(() => {
      const snap = this.world();
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      const all = snap.alerts.filter(a => a.type !== 'LATE_TRIP' || q.type === 'LATE_TRIP');
      const fromMs = q.from ? new Date(`${q.from}T00:00:00`).getTime() : null;
      const toMs = q.to ? new Date(`${q.to}T23:59:59.999`).getTime() : null;
      const open = all.filter(a => a.acknowledgedAt === null);
      const rows = all
        .map(a => this.joinAlert(a, snap))
        .filter(
          a =>
            (q.status === 'all' || (q.status === 'open' ? a.acknowledgedAt === null : a.acknowledgedAt !== null)) &&
            (q.severity === 'all' || a.severity === q.severity) &&
            (q.type === 'all' || a.type === q.type) &&
            (fromMs === null || a.raisedAt >= fromMs) &&
            (toMs === null || a.raisedAt <= toMs) &&
            this.matches([a.regNo, a.driverName ?? '', a.routeName ?? ''], q.q)
        )
        .sort((x, y) => (x.acknowledgedAt === null ? 0 : 1) - (y.acknowledgedAt === null ? 0 : 1) || y.raisedAt - x.raisedAt);
      return {
        ...this.slice(rows, q),
        counts: {
          open: open.length,
          critical: open.filter(a => a.severity === 'critical').length,
          ackLate: open.filter(a => Date.now() > a.ackDeadline).length,
          acknowledgedToday: all.filter(a => a.acknowledgedAt !== null && a.acknowledgedAt >= day.getTime()).length,
        },
      };
    });
  }

  acknowledge(alertId: string): Observable<AckResult> {
    return this.reply(() => {
      this.doAcknowledge(alertId);
      this.stale();
      return { alreadyAcknowledged: false };
    }, 150);
  }

  trips(q: TripQuery): Observable<TripList> {
    return this.reply(() => {
      const snap = this.world();
      const allTrips = this.mergedTrips();
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      const lastAt = (t: DopTrip): number => (t.stops[t.stops.length - 1]?.arrivedAt ?? t.stops[0]?.scheduledDeparture ?? 0) as number;
      const doneToday = allTrips.filter(t => t.state === 'completed' && lastAt(t) >= day.getTime());
      const running = allTrips.filter(t => t.state === 'running');
      const counts = {
        ongoing: running.length,
        completedToday: doneToday.length,
        completed: allTrips.filter(t => t.state === 'completed').length,
        scheduled: allTrips.filter(t => t.state === 'scheduled').length,
        late: running.filter(t => t.delayMin >= lateMin()).length,
        deviating: running.filter(t => t.deviationKm !== null).length,
        onTimePct: doneToday.length ? Math.round((doneToday.filter(t => t.delayMin <= onTimeGraceMin()).length / doneToday.length) * 100) : null,
      };
      const order = (t: DopTrip): number => (t.state === 'running' ? 0 : t.state === 'scheduled' ? 1 : 2);
      const fromMs = q.from ? new Date(`${q.from}T00:00:00`).getTime() : null;
      const toMs = q.to ? new Date(`${q.to}T23:59:59.999`).getTime() : null;
      const rows = allTrips
        .filter(t => {
          if (q.state !== 'all' && t.state !== q.state) return false;
          if (q.routeId && t.routeId !== q.routeId) return false;
          if (!this.matches([t.regNo, t.routeName, t.from, t.to, t.it2TripRef ?? ''], q.q)) return false;
          if (fromMs !== null || toMs !== null) {
            const tripTime = t.stops[0]?.expectedDeparture ?? lastAt(t);
            if (fromMs !== null && tripTime < fromMs) return false;
            if (toMs !== null && tripTime > toMs) return false;
          }
          return true;
        })
        .sort((a, b) => order(a) - order(b) || (a.state === 'completed' ? lastAt(b) - lastAt(a) : ((a.stops[0]?.expectedDeparture ?? 0) - (b.stops[0]?.expectedDeparture ?? 0))))
        .map(t => ({ ...t, driverName: snap.vehicles.find(v => v.id === t.vehicleId)?.driverName }));
      return { ...this.slice(rows, q), counts };
    });
  }

  trip(tripId: string): Observable<DopTrip | null> {
    return this.reply(() => this.mergedTrips().find(t => t.id === tripId) ?? null, 150);
  }

  track(tripId: string): Observable<DopTrack | null> {
    return this.reply(() => {
      const t = this.buildTrack(tripId, Date.now());
      if (!t || t.points.length <= 600) return t;
      const step = Math.ceil(t.points.length / 600);
      return { ...t, points: t.points.filter((_, i) => i % step === 0 || i === t.points.length - 1) };
    }, 300);
  }

  hubBoard(hub: string): Observable<HubBoardData> {
    return this.reply(() => {
      const snap = this.world();
      const hubs = hubNames(snap.trips);
      const chosen = hubs.includes(hub) ? hub : (hubs[0] ?? '');
      const b = buildHubBoard(snap.trips, snap.vehicles, chosen, Date.now());
      return { hubs, hub: chosen, arrivals: b.arrivals.slice(0, 40), departures: b.departures.slice(0, 40), counts: b.counts };
    }, 250);
  }

  incidents(q: IncidentQuery): Observable<IncidentList> {
    return this.reply(() => {
      const snap = this.world();
      const now = Date.now();
      const day = new Date(now);
      day.setHours(0, 0, 0, 0);
      const all = snap.incidents.map(i => ({ i, t: incidentTimers(i, now) }));
      const active = all.filter(r => !r.t.closed);
      const doneToday = all.filter(r => r.t.closed && (r.i.resolvedAt as number) >= day.getTime());
      const counts = {
        active: active.length,
        resolved: all.length - active.length,
        escalated: active.filter(r => r.t.level >= 2).length,
        ackLate: active.filter(r => r.t.ackLeftMs !== null && r.t.ackLeftMs < 0).length,
        pastDeadline: active.filter(r => r.t.pastResolveDeadline).length,
        resolvedToday: doneToday.length,
        avgResolveMin: doneToday.length ? Math.round(doneToday.reduce((a, r) => a + ((r.i.resolvedAt as number) - r.i.openedAt), 0) / doneToday.length / 60_000) : null,
      };
      const rows = all
        .filter(
          r =>
            (q.tab === 'all' || (q.tab === 'active' ? !r.t.closed : r.t.closed)) &&
            (!q.escalatedOnly || (!r.t.closed && r.t.level >= 2)) &&
            (q.type === 'all' || r.i.type === q.type) &&
            this.matches([r.i.code, r.i.regNo, r.i.routeName, r.i.driverName], q.q)
        )
        .sort((a, b) => (a.t.closed !== b.t.closed ? (a.t.closed ? 1 : -1) : !a.t.closed ? b.t.level - a.t.level || a.i.openedAt - b.i.openedAt : (b.i.resolvedAt as number) - (a.i.resolvedAt as number)))
        .map(r => r.i);
      return { ...this.slice(rows, q), counts };
    });
  }

  logIncident(input: NewIncident): Observable<DopIncident> {
    return this.reply(() => {
      const id = this.doLogIncident(input, this.operator);
      this.stale();
      return this.world().incidents.find(i => i.id === id) as DopIncident;
    }, 250);
  }

  incidentAction(incidentId: string, kind: Exclude<IncidentActionKind, 'opened'>, text: string): Observable<DopIncident> {
    return this.reply(() => {
      this.doIncidentAction(incidentId, kind, text, this.operator);
      this.stale();
      return this.world().incidents.find(i => i.id === incidentId) as DopIncident;
    }, 250);
  }

  sla(): Observable<SlaSummary> {
    return this.reply(() => this.cached('sla', 60_000, () => this.buildSla()), 500);
  }

  private buildSla(): SlaSummary {
    const now = Date.now();
    const DAY = 86_400_000;
    const sod = (t: number): number => {
      const d = new Date(t);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    };
    const today = sod(now);
    const hist = this.buildReportData(today - 27 * DAY, now, now);
    const live = this.world();
    const inc = new Map<string, DopIncident>();
    hist.incidents.forEach(i => inc.set(i.id, i));
    live.incidents.forEach(i => inc.set(i.id, i));
    const needsAck = (a: DopAlert): boolean => a.type !== 'LATE_TRIP';
    const inTime = (a: DopAlert): boolean => a.acknowledgedAt !== null && a.acknowledgedAt <= a.ackDeadline;
    const pct = (p: number, w: number): number | null => (w === 0 ? null : Math.round((p / w) * 1000) / 10);
    const monthStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
    const alertsToday = live.alerts.filter(a => needsAck(a) && a.raisedAt >= today);
    const monthInc = [...inc.values()].filter(i => i.openedAt >= monthStart).map(i => ({ i, t: incidentTimers(i, now) }));
    const breaches = monthInc.filter(r => r.t.kpiBreach);
    const byType = new Map<string, { incidents: number; late: number; breaches: number }>();
    for (const r of monthInc) {
      const k = INCIDENT_LABEL[r.i.type];
      const row = byType.get(k) ?? { incidents: 0, late: 0, breaches: 0 };
      row.incidents++;
      if (r.t.kpiBreach) row.breaches++;
      if (r.i.acknowledgedAt === null || r.i.acknowledgedAt - r.i.openedAt > 5 * 60_000) row.late++;
      byType.set(k, row);
    }
    const monday = today - ((new Date(now).getDay() + 6) % 7) * DAY;
    const weeks = [0, 1, 2, 3].map(w => {
      const from = monday - w * 7 * DAY;
      const to = from + 7 * DAY;
      const al = hist.alerts.filter(a => needsAck(a) && a.raisedAt >= from && a.raisedAt < to);
      const ic = [...inc.values()].filter(i => i.openedAt >= from && i.openedAt < to);
      const br = ic.filter(i => incidentTimers(i, now).kpiBreach).length;
      return { label: w === 0 ? 'This week' : w === 1 ? 'Last week' : `${w} weeks ago`, alerts: al.length, ackPct: pct(al.filter(inTime).length, al.length), incidents: ic.length, inTimePct: pct(ic.length - br, ic.length), breaches: br };
    });
    const atRisk: SlaSummary['atRisk'] = [];
    live.alerts.filter(a => needsAck(a) && a.acknowledgedAt === null && a.ackDeadline - now < 120_000).forEach(a =>
      atRisk.push({ kind: 'alert', ref: a.id.slice(-8), regNo: a.regNo, what: ALERT_LABEL[a.type], msLeft: a.ackDeadline - now })
    );
    live.incidents.forEach(i => {
      const t = incidentTimers(i, now);
      if (!t.closed && (t.pastResolveDeadline || t.usedPct >= 75 || t.kpiBreach)) {
        atRisk.push({ kind: 'incident', ref: i.code, regNo: i.regNo, what: INCIDENT_LABEL[i.type], msLeft: t.resolveLeftMs });
      }
    });
    atRisk.sort((a, b) => a.msLeft - b.msLeft);
    const tix = live.tickets.filter(t => t.status !== 'resolved');
    return {
      today: { alerts: alertsToday.length, acknowledgedInTime: alertsToday.filter(inTime).length },
      month: { incidents: monthInc.length, breaches: breaches.length, penaltyPct: breaches.length },
      atRisk: atRisk.slice(0, 12),
      byType: [...byType.entries()].map(([type, v]) => ({ type, ...v })).sort((a, b) => b.breaches - a.breaches || b.incidents - a.incidents),
      weeks,
      breaches: breaches.sort((a, b) => b.i.openedAt - a.i.openedAt).slice(0, 15).map(r => ({ code: r.i.code, regNo: r.i.regNo, type: INCIDENT_LABEL[r.i.type], openedAt: r.i.openedAt, tookMs: r.i.resolvedAt === null ? null : r.i.resolvedAt - r.i.openedAt })),
      vendorTicketsPastTarget: tix.filter(t => ticketTimers(t, now).overdue).length,
      vendorTicketsOpen: tix.length,
    };
  }

  shiftLog(range: 'shift' | 'today' | '7d'): Observable<ShiftView> {
    return this.reply(() => {
      const now = Date.now();
      const sod = new Date(now);
      sod.setHours(0, 0, 0, 0);
      const from = range === 'today' ? sod.getTime() : range === '7d' ? sod.getTime() - 6 * 86_400_000 : now - 8 * 3_600_000;
      const snap = this.world();
      const open = snap.incidents.map(i => ({ i, t: incidentTimers(i, now) })).filter(r => !r.t.closed);
      const activeShift = shiftOf(now);
      const shiftStart = new Date(now);
      const hr = shiftStart.getHours();
      if (hr < 6) shiftStart.setDate(shiftStart.getDate() - 1);
      shiftStart.setHours(hr >= 6 && hr < 14 ? 6 : hr >= 14 && hr < 22 ? 14 : 22, 0, 0, 0);
      const shiftStartMs = shiftStart.getTime();
      const lastStatusReviewAt = this.logEntries
        .filter(e => e.kind === 'status-review' && e.at >= shiftStartMs && e.at < shiftStartMs + 8 * HOUR)
        .reduce<number | null>((max, e) => (max === null || e.at > max ? e.at : max), null);
      return {
        shift: activeShift,
        serverTime: now,
        lastStatusReviewAt,
        entries: [...this.logEntries, ...this.sampleLog(from, now)].filter(e => e.at >= from).sort((a, b) => b.at - a.at).slice(0, 200),
        handover: {
          incidents: open.length,
          escalated: open.filter(r => r.t.level >= 2).length,
          alerts: snap.alerts.filter(a => a.acknowledgedAt === null && a.type !== 'LATE_TRIP').length,
          tickets: snap.tickets.filter(t => t.status !== 'resolved').length,
          devices: snap.vehicles.filter(v => healthLevel(deviceIssues(v, now)) === 'critical').length,
          vehiclesOnTrip: this.tripFigures(snap).onTrip,
          delayedOver30Min: this.tripFigures(snap).delayed,
          urgent: open.sort((a, b) => b.t.level - a.t.level || a.i.openedAt - b.i.openedAt).slice(0, 5).map(r => `${r.i.code} ${INCIDENT_LABEL[r.i.type]} ${r.i.regNo} (level ${r.t.level})`),
        },
      };
    });
  }
private sampleLog(from: number, now: number): LogEntry[] {
    const out: LogEntry[] = [];
    const only = this.scope.circle;
    const ops = ['Operator A. Khan', 'Operator S. Iyer', 'Operator P. Das', 'Floor manager R. Sharma'];
    const lines: [LogEntry['kind'], (r: string, d: string) => string][] = [
      ['call', (r, d) => `Called the driver of ${r} (${d}): reached, reason noted.`],
      ['note', (r) => `${r} checked on the map, back on the planned route.`],
      ['issue', (r) => `${r}: device reported late, vendor help desk informed.`],
      ['call', (r, d) => `Driver ${d} of ${r} asked to take a rest break at the next halt.`],
      ['note', (r) => `${r} loading finished at the hub, departure confirmed.`],
      ['issue', (r) => `${r}: halt longer than planned at a checkpoint, driver called.`],
    ];
    this.circleNames.forEach((c, ci) => {
      if (only !== 'all' && only !== c) return;
      const fleet = this.circleFleet.get(c) as VehicleModel[];
      for (let q = Math.floor(from / (20 * MIN)) - 1; q <= Math.floor(now / (20 * MIN)); q++) {
        const at = Math.floor((q + 0.1 + 0.8 * rnd(ci + 3000, q)) * 20 * MIN);
        if (at < from || at > now) continue;
        const v = fleet[Math.floor(rnd(ci + 3100, q) * fleet.length)];
        const [kind, text] = lines[Math.floor(rnd(ci + 3200, q) * lines.length)];
        out.push({ id: `LS-${ci}-${q}`, at, by: ops[Math.floor(rnd(ci + 3300, q) * ops.length)], kind, regNo: v.regNo, text: text(v.regNo, v.driverName) });
      }
    });
    if (only === 'all') {
      for (let h = Math.floor(from / HOUR) - 1; h <= Math.floor(now / HOUR); h++) {
        const at = h * HOUR + 5 * MIN;
        const hour = new Date(at).getHours();
        if (at < from || at > now || ![6, 14, 22].includes(hour)) continue;
        out.push({ id: `LS-H-${h}`, at, by: 'Floor manager R. Sharma', kind: 'handover', regNo: '', text: `Handover to the ${shiftOf(at)} shift. All open incidents and alerts were gone through.` });
      }
    }
    return out;
  }

  private matchOfflineReason(v: DopVehicle): DopVehicle['offlineReason'] {
    if (v.status !== 'offline') return null;
    const key = v.regNo.trim().toUpperCase();
    const match = (this.logEntries ?? []).find(
      e => e.kind === 'offline-reason' && e.regNo.trim().toUpperCase() === key && e.text.trim() && (v.lastUpdate === 0 || e.at >= v.lastUpdate)
    );
    if (!match) return null;
    return {
      category: match.reasonCategory || 'Other',
      text: match.text,
      by: match.by,
      at: match.at,
    };
  }

  private pushLog(
    kind: LogEntry['kind'],
    regNo: string,
    text: string,
    meta?: { reasonCategory?: string; offlineSince?: number }
  ): LogEntry {
    const cleanReg = kind === 'status-review' ? '' : regNo.trim();
    const cleanText = text.trim();
    if (kind === 'offline-reason' && (!cleanReg || !cleanText)) {
      throw new Error('Vehicle and offline reason are required.');
    }
    if (kind === 'status-review' && !cleanText) {
      throw new Error('Status review summary is required.');
    }
    const at = Date.now();
    const e: LogEntry = {
      id: 'L' + at.toString(36) + Math.random().toString(36).slice(2, 5),
      at,
      by: this.operator,
      kind,
      regNo: cleanReg,
      text: cleanText,
      shift: shiftOf(at),
      ...(kind === 'offline-reason'
        ? {
            reasonCategory: meta?.reasonCategory?.trim() || 'Other',
            ...(meta?.offlineSince !== undefined ? { offlineSince: meta.offlineSince } : {}),
          }
        : {}),
    };
    this.logEntries = [e, ...this.logEntries].slice(0, 1000);
    this.saveJson('dop.shiftLog', this.logEntries);
    if (kind === 'offline-reason') {
      this.refreshFleet();
    }
    return e;
  }

  addLogEntry(
    kind: Exclude<LogEntry['kind'], 'handover'>,
    regNo: string,
    text: string,
    meta?: { reasonCategory?: string; offlineSince?: number }
  ): Observable<LogEntry> {
    return this.reply(() => this.pushLog(kind, regNo, text, meta), 150);
  }

  /** The server's hand-over definition: trips that are running, and running trips more than 30 minutes late. */
  private tripFigures(snap: DopSnapshot): { onTrip: number; delayed: number } {
    const running = snap.trips.filter(t => t.state === 'running');
    return { onTrip: running.length, delayed: running.filter(t => t.delayMin > 30).length };
  }

  handOver(note: string): Observable<LogEntry> {
    return this.reply(() => {
      const snap = this.world();
      const now = Date.now();
      const open = snap.incidents.filter(i => !incidentTimers(i, now).closed);
      const parts = [
        `Handover from the ${shiftOf(now)} shift.`,
        `Open incidents: ${open.length}.`,
        `Open alerts: ${snap.alerts.filter(a => a.acknowledgedAt === null && a.type !== 'LATE_TRIP').length}.`,
        `Open vendor tickets: ${snap.tickets.filter(t => t.status !== 'resolved').length}.`,
        `Vehicles on trip: ${this.tripFigures(snap).onTrip}.`,
        `Delayed over 30 min: ${this.tripFigures(snap).delayed}.`,
      ];
      if (note.trim()) parts.push('Note: ' + note.trim());
      return this.pushLog('handover', '', parts.join(' '));
    }, 200);
  }

  devices(q: DeviceQuery): Observable<DeviceList> {
    return this.reply(() => {
      const snap = this.world();
      const now = Date.now();
      const openBy = new Map<string, DopTicket>();
      snap.tickets.forEach(t => {
        if (t.status !== 'resolved' && !openBy.has(t.vehicleId)) openBy.set(t.vehicleId, t);
      });
      const all: DopDevice[] = snap.vehicles.map(v => {
        const issues = deviceIssues(v, now);
        const tk = openBy.get(v.id);
        return {
          vehicleId: v.id,
          regNo: v.regNo,
          routeName: v.routeName,
          circle: v.circle,
          imei: v.deviceImei,
          lastPacketAt: v.lastUpdate,
          level: healthLevel(issues),
          issues,
          gpsFix: v.gpsFix,
          satellites: v.satellites,
          powerConnected: v.powerConnected,
          mainVoltage: v.mainBatteryV,
          internalBatteryV: v.internalBatteryV,
          gsmSignal: v.gsmSignal,
          firmware: v.firmware,
          ignition: v.ignition,
          ticketId: tk?.id,
          ticketCode: tk?.code,
          canRaiseTicket: needsTicket(issues) && !tk,
        };
      });
      const rank = { critical: 0, warning: 1, ok: 2, unassigned: 3 };
      const rows = all
        .filter(d => (q.level === 'all' || (q.level === 'no-ticket' ? d.canRaiseTicket : q.level === 'installed' ? d.level !== 'unassigned' : d.level === q.level)) && (!q.routeId || snap.vehicles.find(v => v.id === d.vehicleId)?.routeId === q.routeId) && this.matches([d.regNo, d.imei, d.routeName, d.circle], q.q))
        .sort((a, b) => rank[a.level] - rank[b.level] || a.regNo.localeCompare(b.regNo));
      return {
        ...this.slice(rows, q),
        counts: { total: all.length, ok: all.filter(d => d.level === 'ok').length, warning: all.filter(d => d.level === 'warning').length, critical: all.filter(d => d.level === 'critical').length, noTicket: all.filter(d => d.canRaiseTicket).length },
      };
    });
  }

  devicePacket(vehicleId: string): Observable<{ field: string; value: string; meaning: string }[]> {
    return this.reply(() => {
      const v = this.world().vehicles.find(x => x.id === vehicleId);
      return v ? lastPacketFields(v) : [];
    }, 300);
  }

  tickets(q: TicketQuery): Observable<TicketList> {
    return this.reply(() => {
      const snap = this.world();
      const now = Date.now();
      const sod = new Date(now);
      sod.setHours(0, 0, 0, 0);
      const all = snap.tickets.map(t => ({ t, k: ticketTimers(t, now) }));
      const open = all.filter(r => !r.k.closed);
      const closed = all.filter(r => r.k.closed);
      const doneToday = closed.filter(r => (r.t.resolvedAt as number) >= sod.getTime());
      const rows = all
        .filter(r => (q.tab === 'all' || (q.tab === 'open' ? !r.k.closed : r.k.closed)) && (q.type === 'all' || r.t.type === q.type) && this.matches([r.t.code, r.t.regNo, r.t.routeName, r.t.vendorRef ?? '', r.t.deviceImei], q.q))
        .sort((a, b) => (a.k.closed !== b.k.closed ? (a.k.closed ? 1 : -1) : !a.k.closed ? (a.k.leftMs as number) - (b.k.leftMs as number) : (b.t.resolvedAt as number) - (a.t.resolvedAt as number)))
        .map(r => r.t);
      return {
        ...this.slice(rows, q),
        counts: {
          open: open.length,
          waiting: open.filter(r => r.t.status === 'open').length,
          withVendor: open.filter(r => r.t.status === 'with-vendor').length,
          overdue: open.filter(r => r.k.overdue).length,
          resolvedToday: doneToday.length,
          avgFixMs: closed.length ? closed.reduce((a, r) => a + r.k.ageMs, 0) / closed.length : null,
          withinTargetPct: closed.length ? Math.round((closed.filter(r => !r.k.lateClose).length / closed.length) * 100) : null,
        },
      };
    });
  }

  raiseTicket(input: NewTicket): Observable<DopTicket> {
    return this.reply(() => {
      const id = this.doRaiseTicket(input, this.operator);
      this.stale();
      return this.world().tickets.find(t => t.id === id) as DopTicket;
    }, 250);
  }

  ticketAction(ticketId: string, kind: Exclude<TicketActionKind, 'opened'>, text: string): Observable<DopTicket> {
    return this.reply(() => {
      this.doTicketAction(ticketId, kind, text, this.operator);
      this.stale();
      return this.world().tickets.find(t => t.id === ticketId) as DopTicket;
    }, 250);
  }

  private sampleInstalls(): InstallRequest[] {
    const now = Date.now();
    const out: InstallRequest[] = [];
    const statuses: InstallRequest['status'][] = ['requested', 'scheduled', 'installed', 'verified'];
    const notes = ['New hired vehicle on the route', 'Device replaced after a fault', 'Spare vehicle added to the route', 'Vehicle returned from workshop'];
    this.circleNames.forEach((c, ci) => {
      const seed = SEEDS.find(x => x.circle === c) as RouteSeed;
      statuses.forEach((status, k) => {
        const age = [1, 3, 5, 9][k] + (ci % 3);
        const regNo = `${seed.prefix}${String(seed.rto[(ci + k) % seed.rto.length]).padStart(2, '0')} ${String.fromCharCode(65 + ((ci * 3 + k) % 26))}${String.fromCharCode(70 + ((ci + k * 5) % 20))} ${4100 + ci * 137 + k * 51}`;
        const sched = status === 'requested' ? null : new Date(now + (status === 'scheduled' ? 1 + (ci % 3) : -(k - 1)) * DAY).toISOString().slice(0, 10);
        const t0 = now - age * DAY;
        const history: InstallRequest['history'] = [{ at: t0, by: 'Circle office', text: `Installation requested: ${notes[(ci + k) % notes.length]}` }];
        if (status !== 'requested') history.push({ at: t0 + 3 * HOUR, by: 'Control room', text: `Visit scheduled for ${sched}` });
        if (status === 'installed' || status === 'verified') history.push({ at: t0 + DAY, by: 'Vendor PMU', text: 'Device installed: fitted and powered on' });
        if (status === 'verified') history.push({ at: t0 + DAY + 2 * HOUR, by: 'Control room', text: 'Verified, data is arriving: positions seen on the map' });
        out.push({ id: `IR-S${ci}-${k}`, code: `IR-${900 + ci * 4 + k}`, regNo, circle: c, contact: '', requestedBy: 'Circle office', requestedAt: t0, status, scheduledFor: sched, history });
      });
    });
    return out.sort((a, b) => b.requestedAt - a.requestedAt);
  }

  contacts(q: ContactQuery): Observable<ContactList> {
    return this.reply(() => {
      // the user's own contacts come first; the seeded directory is cached, so they are merged in on every call
      const all = [...this.customContacts, ...this.cached('contacts:' + this.scope.circle, 60_000, () => this.buildContacts(this.world()))];
      const count = (role: ContactRole): number => all.filter(c => c.role === role).length;
      const rows = all.filter(c => (q.role === 'all' || c.role === q.role) && this.matches([c.name, c.phone ?? '', c.detail, c.circle], q.q));
      return {
        ...this.slice(rows, q),
        counts: { all: all.length, driver: count('driver'), contractor: count('contractor'), mms: count('mms'), circle: count('circle'), vendor: count('vendor') },
      };
    });
  }

  /** Contacts added in this browser: one list for create, list, edit and delete, kept across a reload like the install requests. */
  private customContacts: DopContact[] = this.loadJson<DopContact[]>('dop.customContacts', []);
  private readonly breakdownRows: any[] = [];

  createContact(input: { role: ContactRole; name: string; phone?: string; email?: string; circle: string; detail?: string }): Observable<DopContact> {
    return this.reply(() => {
      const c: DopContact = {
        id: 'CT-' + Date.now(),
        role: input.role,
        name: input.name,
        phone: input.phone || null,
        email: input.email || null,
        circle: input.circle,
        detail: input.detail || input.email || input.role.toUpperCase(),
        editable: true,
      };
      this.customContacts = [c, ...this.customContacts];
      this.saveJson('dop.customContacts', this.customContacts);
      return c;
    });
  }

  updateContact(id: string, input: { role: ContactRole; name: string; phone?: string; email?: string; circle: string; detail?: string }): Observable<DopContact> {
    return this.reply(() => {
      const idx = this.customContacts.findIndex(c => c.id === id);
      const updated: DopContact = {
        id,
        role: input.role,
        name: input.name,
        phone: input.phone || null,
        email: input.email || null,
        circle: input.circle,
        detail: input.detail || input.email || input.role.toUpperCase(),
        editable: true,
      };
      if (idx >= 0) {
        this.customContacts = this.customContacts.map((c, i) => (i === idx ? updated : c));
        this.saveJson('dop.customContacts', this.customContacts);
      }
      return updated;
    });
  }

  deleteContact(id: string): Observable<void> {
    return this.reply(() => {
      const idx = this.customContacts.findIndex(c => c.id === id);
      if (idx >= 0) {
        this.customContacts = this.customContacts.filter((_, i) => i !== idx);
        this.saveJson('dop.customContacts', this.customContacts);
      }
    });
  }

  breakdowns(): Observable<{ rows: any[]; total: number }> {
    return this.reply(() => ({ rows: [...this.breakdownRows], total: this.breakdownRows.length }));
  }

  createBreakdown(input: any): Observable<any> {
    return this.reply(() => {
      const now = Date.now();
      const status = input.alternateRegNo ? 'dispatched' : (input.contractorName ? 'contractor-contacted' : 'reported');
      const row = {
        id: 'BD-' + now,
        vehicleId: input.vehicleId ?? null,
        regNo: input.regNo,
        circle: input.circle ?? 'Delhi',
        reason: input.reason,
        location: input.location ?? null,
        contractorId: input.contractorId ?? null,
        contractorName: input.contractorName ?? null,
        contractorPhone: input.contractorPhone ?? null,
        alternateRegNo: input.alternateRegNo ?? null,
        alternateDriverName: input.alternateDriverName ?? null,
        alternateDriverPhone: input.alternateDriverPhone ?? null,
        status,
        reportedBy: this.operator,
        reportedAt: now,
        dispatchedAt: status === 'dispatched' ? now : null,
        completedAt: null,
        actions: [{ at: now, by: this.operator, status, text: 'Breakdown reported: ' + input.reason }],
      };
      this.breakdownRows.unshift(row);
      return row;
    });
  }

  updateBreakdown(id: string, patch: any): Observable<any> {
    return this.reply(() => {
      const row = this.breakdownRows.find(r => r.id === id);
      if (!row) throw new Error('Breakdown not found');
      Object.assign(row, patch);
      const now = Date.now();
      if (row.status === 'dispatched' && !row.dispatchedAt) row.dispatchedAt = now;
      if (row.status === 'completed' && !row.completedAt) row.completedAt = now;
      row.actions.push({ at: now, by: this.operator, status: row.status, text: patch.note || ('Status updated to ' + row.status) });
      return { ...row };
    });
  }
private buildContacts(snap: DopSnapshot): DopContact[] {
    const phone = (seed: string): string => {
      let h = 7;
      for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 100_000;
      return '+91 90000 ' + String(h).padStart(5, '0');
    };
    const out: DopContact[] = [];
    const circles = [...new Set(snap.vehicles.map(v => v.circle))].sort();
    const officers = ['R. K. Sharma', 'Anita Deshmukh', 'S. Venkatesh', 'Priya Nair', 'Arvind Gupta', 'Meena Iyer', 'Harish Rao', 'Kavita Joshi'];
    circles.forEach((c, i) => {
      out.push({ id: 'cir-' + c, role: 'circle', name: officers[i % officers.length], phone: phone('cir' + c), circle: c, detail: 'Circle office, mail operations' });
      out.push({ id: 'mms-' + c, role: 'mms', name: officers[(i + 3) % officers.length], phone: phone('mms' + c), circle: c, detail: 'Mail Motor Service in-charge' });
    });
    const byContractor = new Map<string, DopVehicle[]>();
    snap.vehicles.forEach(v => {
      if (v.contractor) byContractor.set(v.contractor, [...(byContractor.get(v.contractor) ?? []), v]);
    });
    byContractor.forEach((vs, name) =>
      out.push({ id: 'con-' + name, role: 'contractor', name, phone: phone('con' + name), circle: vs[0].circle, detail: vs.length + (vs.length === 1 ? ' vehicle' : ' vehicles') })
    );
    snap.vehicles.forEach(v => {
      if (v.driverName) out.push({ id: 'drv-' + v.id, role: 'driver', name: v.driverName, phone: v.driverPhone, circle: v.circle, detail: v.regNo + ' · ' + v.routeName });
    });
    out.push({ id: 'vendor', role: 'vendor', name: 'Device vendor help desk', phone: phone('vendor'), circle: 'All circles', detail: 'Open 24 hours, for device faults and tickets' });
    return out;
  }

  installs(): Observable<InstallRequest[]> {
    return this.reply(() => this.installList.filter(r => this.scope.circle === 'all' || r.circle === this.scope.circle).slice(0, 100));
  }

  requestInstall(input: { regNo: string; circle: string; contact: string; note: string }): Observable<InstallRequest> {
    return this.reply(() => {
      const now = Date.now();
      const r: InstallRequest = {
        id: `IR-${now}`, code: `IR-${1000 + this.installList.length + 1}`, regNo: input.regNo.trim().toUpperCase(), circle: input.circle, contact: input.contact.trim(),
        requestedBy: this.operator, requestedAt: now, status: 'requested', scheduledFor: null,
        history: [{ at: now, by: this.operator, text: 'Installation requested' + (input.note.trim() ? `: ${input.note.trim()}` : '') }],
      };
      this.installList = [r, ...this.installList];
      this.saveJson('dop.installRequests.v2', this.installList);
      return r;
    }, 250);
  }

  installAction(id: string, kind: 'schedule' | 'installed' | 'verified' | 'note', text: string, date?: string): Observable<InstallRequest> {
    return this.reply(() => {
      const now = Date.now();
      let out = this.installList[0];
      this.installList = this.installList.map(r => {
        if (r.id !== id) return r;
        const h = [...r.history];
        let status = r.status;
        let scheduledFor = r.scheduledFor;
        if (kind === 'schedule') { status = 'scheduled'; scheduledFor = date ?? null; h.push({ at: now, by: this.operator, text: `Visit scheduled for ${date}${text ? `: ${text}` : ''}` }); }
        else if (kind === 'installed') { status = 'installed'; h.push({ at: now, by: this.operator, text: `Device installed: ${text}` }); }
        else if (kind === 'verified') { status = 'verified'; h.push({ at: now, by: this.operator, text: `Verified, data is arriving: ${text}` }); }
        else h.push({ at: now, by: this.operator, text });
        out = { ...r, status, scheduledFor, history: h };
        return out;
      });
      this.saveJson('dop.installRequests.v2', this.installList);
      return out;
    }, 250);
  }

  report(reportId: string, q: ReportQuery): Observable<ReportResult> {
    const def = reportById(reportId) ?? REPORTS[0];
    return defer(() =>
      of(
        this.cached(`report:${reportId}:${q.from}:${q.to}:${q.routeId}:${q.regNo ?? ''}:${q.zone ?? ''}:${this.scope.circle}`, 120_000, () => {
          const to = Math.min(q.to, q.from + 31 * 86_400_000);
          const res = def.build(this.buildReportData(q.from, to, Date.now()), { routeId: q.routeId, regNo: q.regNo, zone: q.zone });
          const truncated = res.rows.length > 500;
          return { ...res, rows: res.rows.slice(0, 500), truncated };
        })
      )
    ).pipe(delay(450 + Math.round(Math.random() * 500)));
  }

  alertRules(): Observable<DopSettings> {
    return this.reply(() => currentSettings(), 120);
  }

  saveAlertRules(rules: DopSettings): Observable<DopSettings> {
    return this.reply(() => {
      const saved = saveDopSettings(rules);
      this.stale();
      this.cache.clear();
      return saved;
    }, 200);
  }
  kpis(q: KpiQuery): Observable<KpiSet> {
    const fromTime = q.from ? new Date(`${q.from}T00:00:00`).getTime() : periodFrom(q.period, Date.now());
    const toTime = q.to ? new Date(`${q.to}T23:59:59`).getTime() : Date.now();
    return this.reply(() => this.cached(`dash:kpi:${q.period}:${q.from ?? ''}:${q.to ?? ''}:${this.scope.circle}`, 60_000, () => buildKpis(this.buildReportData(fromTime, toTime, Date.now()), q.period, Date.now(), q.from, q.to)), 350);
  }
  delayHeatmap(q: DelayHeatQuery): Observable<DelayHeatmap> {
    const now = Date.now();
    const a = q.from ? new Date(`${q.from}T00:00:00`).getTime() : startOfDay(now) - (q.days - 1) * 86_400_000;
    const b = q.to ? new Date(`${q.to}T23:59:59`).getTime() : now;
    const fromTime = Math.min(a, b);
    const toTime = Math.max(a, b);
    return this.reply(() => this.cached(`dash:delay:${q.columns}:${q.days}:${q.from ?? ''}:${q.to ?? ''}:${this.scope.circle}`, 60_000, () => buildDelayHeat(this.buildReportData(fromTime, toTime, now), q, now)), 350);
  }
  violationHeatmap(q: ViolationQuery): Observable<ViolationHeatmap> {
    const now = Date.now();
    const a = q.from ? new Date(`${q.from}T00:00:00`).getTime() : startOfDay(now) - (q.days - 1) * 86_400_000;
    const b = q.to ? new Date(`${q.to}T23:59:59`).getTime() : now;
    const fromTime = Math.min(a, b);
    const toTime = Math.max(a, b);
    return this.reply(() => this.cached(`dash:viol:${q.dim}:${q.days}:${q.from ?? ''}:${q.to ?? ''}:${this.scope.circle}`, 60_000, () => buildViolationHeat(this.buildReportData(fromTime, toTime, now), q)), 350);
  }
  private customZones: ZoneInfo[] = [];
  private deletedZoneIds = new Set<string>();
  private customRoutes: DopRoute[] = [];
  private routeStopsOverride = new Map<string, DopStop[]>();
  private routeNames = new Map<string, { name: string; circle?: string }>();
  private zoneEdits = new Map<string, { name: string; lat: number; lng: number; circle?: string }>();
  private customTrips: DopTrip[] = [];
  private tripOverrides = new Map<string, Partial<DopTrip>>();

  private buildCurrentZoneMonitor(): ZoneMonitor {
    const mon = this.cached(`dash:zones:${this.scope.circle}`, 20_000, () =>
      buildZoneMonitor(this.buildReportData(startOfDay(Date.now()) - 86_400_000, Date.now(), Date.now()), Date.now())
    );
    const circle = this.scope.circle;
    const extra = circle === 'all' ? this.customZones : this.customZones.filter(z => z.circle.toLowerCase() === circle.toLowerCase());
    return {
      ...mon,
      zones: [...extra, ...mon.zones].filter(z => !this.deletedZoneIds.has(z.id)),
    };
  }

  zoneMonitor(): Observable<ZoneMonitor> {
    return this.reply(() => this.buildCurrentZoneMonitor(), 350);
  }

  private misList: MisTemplate[] | null = null;
  private mis(): MisTemplate[] {
    return (this.misList ??= loadMisTemplates());
  }

  misTemplates(): Observable<MisTemplate[]> {
    return this.reply(() => [...this.mis()].sort((a, b) => b.updatedAt - a.updatedAt), 150);
  }

  saveMisTemplate(t: MisTemplate): Observable<MisTemplate> {
    return defer(() => {
      const problem = misProblem(t);
      if (problem) return throwError(() => new Error(problem));
      const saved: MisTemplate = { ...t, name: t.name.trim(), description: t.description.trim(), id: t.id || `mis-${Date.now()}`, createdBy: t.createdBy || this.operator, updatedAt: Date.now() };
      this.misList = [...this.mis().filter(x => x.id !== saved.id), saved];
      storeMisTemplates(this.misList);
      return of(saved);
    }).pipe(delay(200));
  }

  deleteMisTemplate(id: string): Observable<void> {
    return this.reply(() => {
      this.misList = this.mis().filter(x => x.id !== id);
      storeMisTemplates(this.misList);
    }, 150);
  }

  runMisTemplate(t: MisTemplate | string, q: ReportQuery): Observable<ReportResult> {
    return defer(() => {
      const tpl = typeof t === 'string' ? this.mis().find(x => x.id === t) : t;
      if (!tpl) return throwError(() => new Error('This template no longer exists.'));
      const to = Math.min(q.to, q.from + 31 * 86_400_000);
      const data = this.cached(`mis:${q.from}:${to}:${this.scope.circle}`, 120_000, () => this.buildReportData(q.from, to, Date.now()));
      const { total, ...res } = buildMisResult(tpl, data, q);
      return of({ ...res, note: res.truncated ? `Only the first 500 of ${total} rows are shown. ${res.note ?? ''}` : res.note } as ReportResult);
    }).pipe(delay(350 + Math.round(Math.random() * 400)));
  }

  auditLog(q: AuditQuery): Observable<AuditList> {
    return this.reply(() => mockAudit(q), 220);
  }
  privacySettings(): Observable<PrivacySettings> {
    return this.reply(() => mockPrivacy(), 120);
  }
  savePrivacySettings(s: PrivacySettings): Observable<PrivacySettings> {
    return this.reply(() => mockSavePrivacy(s), 200);
  }
  consents(q: ConsentQuery): Observable<ConsentList> {
    return this.reply(() => mockConsents(q), 150);
  }
  recordConsent(id: string, status: 'given' | 'withdrawn'): Observable<ConsentRecord> {
    return this.reply(() => mockRecordConsent(id, status), 200);
  }
  dataRequests(): Observable<DataRequest[]> {
    return this.reply(() => mockDataRequests(), 120);
  }
  deliveryRules(): Observable<DeliveryRules> {
    return this.reply(() => mockDelivery(), 120);
  }
  saveDeliveryRules(r: DeliveryRules): Observable<DeliveryRules> {
    return this.reply(() => mockSaveDelivery(r), 200);
  }
  escalationSettings(): Observable<EscalationRule[]> {
    return this.reply(() => [], 80); // demo: one level timer for every alert (the delivery rules)
  }
  availableVehicles(q: AvailableQuery): Observable<AvailableList> {
    return this.reply(() => mockAvailable(this.world().trips, this.world().vehicles, q, this.now()), 200);
  }
  shareRequests(): Observable<ShareRequest[]> {
    return this.reply(() => (seedShareRequests(this.world().vehicles, this.now()), mockShareRequests()), 150);
  }
  createShareRequest(input: NewShareRequest): Observable<ShareRequest> {
    return this.reply(() => (seedShareRequests(this.world().vehicles, this.now()), mockCreateShareRequest(input, this.world().trips, this.world().vehicles, this.now(), this.operator)), 250);
  }
  shareRequestAction(id: string, kind: ShareActionKind, text: string): Observable<ShareRequest> {
    return this.reply(() => (seedShareRequests(this.world().vehicles, this.now()), mockShareAction(id, kind, text, this.now(), this.operator)), 250);
  }

  createZone(input: NewZoneInput): Observable<ZoneInfo> {
    return this.reply(() => {
      const pts = input.points && input.points.length >= 3 ? input.points : null;
      const lat = pts ? pts.reduce((s, p) => s + p.lat, 0) / pts.length : (input.lat ?? 28.6139);
      const lng = pts ? pts.reduce((s, p) => s + p.lng, 0) / pts.length : (input.lng ?? 77.209);
      const zone: ZoneInfo = {
        id: `custom:${Date.now()}`,
        name: input.name.trim(),
        type: input.type,
        shape: pts ? 'polygon' : 'circle',
        circle: input.circle || 'Delhi',
        centre: { lat, lng },
        radiusM: pts ? null : Math.max(50, input.radiusM ?? 200),
        polygon: pts,
        insideNow: 0,
      };
      this.customZones = [zone, ...this.customZones];
      return zone;
    }, 200);
  }

  deleteZone(zoneId: string): Observable<void> {
    return this.reply(() => {
      this.deletedZoneIds.add(zoneId);
      this.customZones = this.customZones.filter(z => z.id !== zoneId);
    }, 150);
  }

  updateZone(zoneId: string, patch: { name: string; lat: number; lng: number; circle?: string }): Observable<void> {
    return this.reply(() => void this.zoneEdits.set(zoneId, patch), 150);
  }

  renameRoute(routeId: string, name: string, circle?: string): Observable<void> {
    return this.reply(() => void this.routeNames.set(routeId, { name, circle }), 150);
  }

  private resolveStops(stops: NewRouteStopInput[]): DopStop[] {
    const zones = this.buildCurrentZoneMonitor().zones;
    return stops.map((s, i) => {
      const z = zones.find(x => x.id === s.geofenceId || x.name === s.geofenceId);
      return {
        geofenceId: s.geofenceId,
        name: z?.name ?? `Stop ${i + 1}`,
        lat: z?.centre.lat ?? 28.6139,
        lng: z?.centre.lng ?? 77.209,
        radiusM: z?.radiusM ?? 200,
        plannedArrival: s.plannedArrival ?? null,
        plannedDeparture: s.plannedDeparture ?? null,
        day: s.day ?? 1,
      };
    });
  }

  createRoute(input: NewRouteInput): Observable<DopRoute> {
    return this.reply(() => {
      const route: DopRoute = {
        id: `r-custom-${Date.now()}`,
        name: input.name.trim(),
        color: '#2563eb',
        circle: input.circle || 'Delhi',
        kind: input.kind,
        distanceKm: Math.max(1, input.distanceKm ?? 120),
        avgSpeedKmph: 40,
        haltMin: 15,
        stops: this.resolveStops(input.stops ?? []),
      };
      this.customRoutes = [route, ...this.customRoutes];
      return route;
    }, 200);
  }

  saveRouteStops(routeId: string, stops: NewRouteStopInput[]): Observable<DopRoute> {
    return this.reply(() => {
      const resolved = this.resolveStops(stops);
      this.routeStopsOverride.set(routeId, resolved);
      return this.mergedRoutes().find(r => r.id === routeId)!;
    }, 200);
  }

  saveRoutePath(_routeId: string, _path: LatLng[], _distanceKm: number): Observable<void> {
    return this.reply(() => undefined, 200);
  }

  createTrip(input: NewTripInput): Observable<DopTrip> {
    return this.reply(() => {
      const snap = this.world();
      const v = snap.vehicles.find(x => x.id === input.vehicleId);
      const r = this.mergedRoutes().find(x => x.id === input.routeId);
      const now = Date.now();
      const stops: TripStop[] = (r?.stops ?? []).map((st, idx, arr) => ({
        name: st.name,
        scheduledArrival: idx === 0 ? null : now + idx * HOUR,
        scheduledDeparture: idx === arr.length - 1 ? null : now + idx * HOUR + 15 * MIN,
        arrivedAt: input.startNow && idx === 0 ? now : null,
        departedAt: input.startNow && idx === 0 ? now : null,
        expectedArrival: idx === 0 ? null : now + idx * HOUR,
        expectedDeparture: idx === arr.length - 1 ? null : now + idx * HOUR + 15 * MIN,
      }));
      const trip: DopTrip = {
        id: `trip-custom-${Date.now()}`,
        vehicleId: input.vehicleId,
        regNo: v?.regNo ?? 'VAN-NEW',
        routeId: input.routeId,
        routeName: r?.name ?? 'Custom Route',
        from: stops[0]?.name ?? r?.circle ?? 'Origin',
        to: stops.length > 1 ? stops[stops.length - 1].name : (r?.name ?? 'Destination'),
        state: input.startNow ? 'running' : 'scheduled',
        delayMin: 0,
        distanceKm: r?.distanceKm ?? 120,
        deviationKm: null,
        loadKg: input.loadKg ?? null,
        it2TripRef: input.it2TripRef ?? null,
        capacityKg: v?.capacityKg ?? 1500,
        driverName: v?.driverName,
        stops,
      };
      this.customTrips = [trip, ...this.customTrips];
      return trip;
    }, 200);
  }

  updateTrip(tripId: string, patch: TripPatch): Observable<DopTrip> {
    return this.reply(() => {
      this.tripOverrides.set(tripId, { ...this.tripOverrides.get(tripId), ...patch });
      return this.mergedTrips().find(t => t.id === tripId)!;
    }, 150);
  }

  startTrip(tripId: string): Observable<DopTrip> {
    return this.reply(() => {
      this.tripOverrides.set(tripId, { state: 'running' });
      return this.mergedTrips().find(t => t.id === tripId)!;
    }, 150);
  }

  endTrip(tripId: string): Observable<DopTrip> {
    return this.reply(() => {
      this.tripOverrides.set(tripId, { state: 'completed' });
      return this.mergedTrips().find(t => t.id === tripId)!;
    }, 150);
  }
}

export interface DemoAccessStore {
  roles: { roleId: number; roleName: string; roleDesc: string; managedBy: string; createdBy?: string }[];
  sites: { id: number; name: string; type: string; parentSite?: number }[];
  permsByRole: Record<number, Record<string, 'NONE' | 'READ' | 'WRITE' | 'DELETE'>>;
  users: {
    id: number;
    userName: string;
    firstName: string;
    lastName: string;
    email: string;
    mobile: string;
    isActive: boolean;
    mappedRoles: number[];
    mappedSites: { id: number; name: string; type: string; parentSite?: number }[];
    primaryRoleName?: string;
    lastLoggedIn?: string | null;
  }[];
  catalog: { id: number; name: string; category: string; desc: string }[];
}

export function createDemoAccessStore(): DemoAccessStore {
  const sites = [
    { id: 101, name: 'Delhi', type: 'Circle' },
    { id: 102, name: 'Maharashtra', type: 'Circle' },
    { id: 103, name: 'Karnataka', type: 'Circle' },
    { id: 104, name: 'Tamil Nadu', type: 'Circle' },
    { id: 105, name: 'West Bengal', type: 'Circle' },
    { id: 106, name: 'Telangana', type: 'Circle' },
  ];
  return {
    roles: [
      { roleId: 1, roleName: 'HQ Admin', roleDesc: 'Full access across all India Post circles and system configuration', managedBy: 'India Post', createdBy: 'system' },
      { roleId: 2, roleName: 'Circle Officer', roleDesc: 'Operational monitoring, reports and alert action within assigned Circle', managedBy: 'India Post', createdBy: 'hq.admin' },
      { roleId: 3, roleName: 'Division Officer', roleDesc: 'Division-level fleet tracking, trip adherence and reports', managedBy: 'India Post', createdBy: 'hq.admin' },
      { roleId: 4, roleName: 'Control Room Operator', roleDesc: '24x7 live dispatch, alerts acknowledgement, incidents & shift log', managedBy: 'India Post', createdBy: 'hq.admin' },
      { roleId: 5, roleName: 'Auditor', roleDesc: 'Read-only access to fleet telemetry, reports and immutable audit logs', managedBy: 'India Post', createdBy: 'hq.admin' },
      { roleId: 6, roleName: 'Viewer', roleDesc: 'Read-only visibility of dashboard and trip statuses', managedBy: 'India Post', createdBy: 'hq.admin' },
    ],
    sites,
    permsByRole: {
      1: { Fleet: 'DELETE', Map: 'DELETE', Alert: 'DELETE', Asset: 'DELETE', Shift: 'DELETE', User: 'DELETE', Role: 'DELETE' },
      2: { Fleet: 'READ', Map: 'READ', Alert: 'WRITE', Asset: 'READ', Shift: 'READ', User: 'READ', Role: 'NONE' },
      3: { Fleet: 'READ', Map: 'READ', Alert: 'WRITE', Asset: 'READ', Shift: 'READ', User: 'NONE', Role: 'NONE' },
      4: { Fleet: 'WRITE', Map: 'WRITE', Alert: 'WRITE', Asset: 'WRITE', Shift: 'WRITE', User: 'READ', Role: 'NONE' },
      5: { Fleet: 'READ', Map: 'READ', Alert: 'READ', Asset: 'READ', Shift: 'READ', User: 'READ', Role: 'READ' },
      6: { Fleet: 'READ', Map: 'READ', Alert: 'READ', Asset: 'READ', Shift: 'READ', User: 'NONE', Role: 'NONE' },
    },
    users: [
      { id: 1, userName: 'rajesh.hq', firstName: 'Rajesh', lastName: 'Sharma', email: 'rajesh.sharma@indiapost.gov.in', mobile: '9810011223', isActive: true, mappedRoles: [1], mappedSites: sites, primaryRoleName: 'HQ Admin', lastLoggedIn: '2026-11-23T08:15:00Z' },
      { id: 2, userName: 'anita.dl', firstName: 'Anita', lastName: 'Verma', email: 'anita.verma@indiapost.gov.in', mobile: '9811144556', isActive: true, mappedRoles: [2], mappedSites: [sites[0]], primaryRoleName: 'Circle Officer', lastLoggedIn: '2026-11-23T07:40:00Z' },
      { id: 3, userName: 'cro.shift1', firstName: 'Vikram', lastName: 'Patel', email: 'vikram.patel@indiapost.gov.in', mobile: '9820033445', isActive: true, mappedRoles: [4], mappedSites: [sites[0], sites[1]], primaryRoleName: 'Control Room Operator', lastLoggedIn: '2026-11-23T06:05:00Z' },
      { id: 4, userName: 'audit.hq', firstName: 'Meera', lastName: 'Nair', email: 'meera.nair@indiapost.gov.in', mobile: '9845066778', isActive: true, mappedRoles: [5], mappedSites: sites, primaryRoleName: 'Auditor', lastLoggedIn: '2026-11-22T14:20:00Z' },
      { id: 5, userName: 'viewer.ka', firstName: 'Suresh', lastName: 'Rao', email: 'suresh.rao@indiapost.gov.in', mobile: '9845099887', isActive: true, mappedRoles: [6], mappedSites: [sites[2]], primaryRoleName: 'Viewer', lastLoggedIn: '2026-11-21T11:10:00Z' },
    ],
    catalog: [
      { id: 10, name: 'Fleet', category: 'Operations', desc: 'Dashboard KPIs, Heat-maps, Hub & Trips, MIS Builder & Standard Reports' },
      { id: 11, name: 'Map', category: 'Operations', desc: 'Live Control Room Map, Zone & Geofence Monitoring, Route Settings' },
      { id: 12, name: 'Alert', category: 'Operations', desc: 'Live Alerts Queue, Incident Register, SLA Scorecard & Vendor Tickets' },
      { id: 13, name: 'Asset', category: 'Hardware', desc: 'Device Health Diagnostics, Raw Packet Viewer & Installation Requests' },
      { id: 14, name: 'Shift', category: 'Control Room', desc: 'Shift Handover Log entries and 8-hour shift sign-off' },
      { id: 15, name: 'User', category: 'Administration', desc: 'Contact Directory & User Account Management' },
      { id: 16, name: 'Role', category: 'Administration', desc: 'Roles & Module Matrix, Alert/Delivery Rules, Audit Log & DPDP Privacy' },
    ],
  };
}
