import { MAX_SIGNAL } from './dop-device-rules';
import { DopVehicle } from './dop.models';

/**
 * What the ATL-440 really sends, as a list for the screen. The names are the fields of the location
 * packet as they are saved (checked against real packets of IMEI 863917087590403 on 16 Nov 2026).
 * Everything the screens show about a device comes from these fields, plus India Post records
 * (timetable, drivers, routes).
 *
 * The device does NOT send: a battery percentage, vehicle load, driver, speed-limit alerts.
 */

export interface PacketField {
  /** The field name as saved from the device packet (Timestream column). */
  field: string;
  value: string;
  /** What it means, in plain words. */
  meaning: string;
}

export function lastPacketFields(v: DopVehicle): PacketField[] {
  const f = (n: number, d = 1): string => n.toFixed(d);
  return [
    { field: 'IMEI_NUMBER', value: v.deviceImei || 'Not reported', meaning: 'Which device' },
    {
      field: 'time',
      value: v.lastUpdate > 0 ? new Date(v.lastUpdate).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : 'Never reported',
      meaning: 'GPS time of the packet',
    },
    {
      field: 'Id_COMMAND_CODE',
      value: v.powerConnected ? 'NR' : 'BD',
      meaning: v.powerConnected
        ? 'Normal reading'
        : 'BD = vehicle battery disconnected (the power cut alert)',
    },
    {
      field: 'Latitude / Longitude',
      value: v.position ? `${v.position.lat.toFixed(5)}, ${v.position.lng.toFixed(5)}` : 'No GPS fix',
      meaning: 'Position',
    },
    { field: 'Speed', value: `${f(v.speedKmph)} km/h`, meaning: 'Speed' },
    { field: 'Head_Degree', value: `${Math.round(v.heading)} deg`, meaning: 'Direction of travel' },
    { field: 'Altitude', value: v.altitudeM == null ? 'Not reported' : `${v.altitudeM} m`, meaning: 'Height above sea level' },
    {
      field: 'GPS_Fix',
      value: v.gpsFix ? '1' : '0',
      meaning: v.gpsFix ? 'GPS position is valid' : 'No GPS fix',
    },
    { field: 'Number_Of_Satellites', value: String(v.satellites), meaning: 'Satellites in view' },
    { field: 'HDOP', value: v.hdop == null ? 'Not reported' : f(v.hdop), meaning: 'GPS accuracy, lower is better' },
    {
      field: 'Vehicle_Status',
      value: v.ignition ? 'A' : 'N',
      meaning: v.ignition ? 'Ignition on' : 'Ignition off',
    },
    {
      field: 'Main_Power_Status',
      value: v.powerConnected ? '1' : '0',
      meaning: v.powerConnected ? 'Vehicle power connected' : 'Vehicle power cut',
    },
    { field: 'Mains_Voltage', value: `${f(v.mainBatteryV)} V`, meaning: 'Vehicle battery voltage' },
    {
      field: 'Battery_Voltage',
      value: `${f(v.internalBatteryV, 2)} V`,
      meaning: 'The internal battery of the device (volts, not a percentage)',
    },
    {
      field: 'GSM_Signal_Strength',
      value: `${v.gsmSignal} of ${MAX_SIGNAL}`,
      meaning: 'Mobile network signal',
    },
    { field: 'Network_Operator_Name', value: v.operator || 'Not reported', meaning: 'Mobile operator' },
    { field: 'Software_Version', value: v.firmware || 'Not reported', meaning: 'Firmware' },
    {
      field: 'Emergency_Status / Tamper_Alert',
      value: '0 / C',
      meaning: 'No panic press, cabinet closed',
    },
  ];
}
