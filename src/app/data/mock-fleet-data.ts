/**
 * Sample fleet for the DoP screens: real AIRTN schedule numbers, stops and planned times from the
 * tender (NIT, "AIRTN Forward Route" and "AIRTN Reverse Route" tables), with the names spelt
 * correctly. Only the vehicles, drivers, contractors and device numbers are made up.
 *
 * Choices made when reading the tender tables (please check with India Post):
 *  - In some forward rows the "Origin-Destination" label is the wrong way round compared with the
 *    stops and times in the same row. The stops and times are followed here.
 *  - The tender's "capacity of vehicle" (3 to 14) is taken as TONNES. ASSUMPTION.
 *  - Rows that are incomplete in the tender (10009, 1053, 2063, 20008 ...) are not used.
 *  - A forward and a reverse schedule that run the same road are one "route" here: the same
 *    vehicles run the forward schedule, rest at the hub, then run the reverse schedule.
 *  - City-centre coordinates are approximate.
 */

export type CityName = string;

export const CITY: Record<CityName, [number, number]> = {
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

/** Big hubs get their hub name on every screen (the same name wherever a route touches them). */
export const HUB_NAME: Record<CityName, string> = {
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

/** One schedule: origin, departure time, then [stop, arrival, departure] ..., destination, arrival. */
export interface Sched {
  no: string;
  from: CityName;
  dep: string;
  via: [CityName, string, string][];
  to: CityName;
  arr: string;
}

export interface PairDef {
  circle: string;
  /** Number plate prefix (state code) and the RTO numbers used for the sample plates. */
  state: string;
  rto: number[];
  km: number;
  /** Tender capacity number, taken as tonnes. ASSUMPTION. */
  tonnes: number;
  vehicles: number;
  fwd: Sched;
  rev: Sched;
}

const s = (no: string, from: CityName, dep: string, via: [CityName, string, string][], to: CityName, arr: string): Sched => ({ no, from, dep, via, to, arr });

export const PAIRS: PairDef[] = [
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
  // ---- Added for the demo (sample schedules, not tender rows): a second route in each circle so every circle has several hubs and routes ----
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

// ---- people and companies (all made up) -----------------------------------------------------------

type Region = 'north' | 'west' | 'south' | 'east' | 'northeast';

export const CIRCLE_REGION: Record<string, Region> = {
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

export function driverNames(region: Region): { first: string[]; last: string[] } {
  return { first: FIRST[region], last: LAST[region] };
}

/** Made-up transport companies that run hired vehicles, by circle. */
export const CONTRACTORS: Record<string, string[]> = {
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

export const VEHICLE_BY_TONNES = (t: number): string =>
  t <= 3 ? 'Tata 407 (closed van)'
  : t <= 5 ? 'Eicher Pro 2059 (closed van)'
  : t <= 7 ? 'Tata 1109 (closed container)'
  : t <= 10 ? 'Ashok Leyland 1920 (container)'
  : 'Tata Signa 1923 (container)';
