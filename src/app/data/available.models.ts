import { Page, PageQuery } from './dop.models';

export type AvailableStatus = 'available' | 'requested' | 'booked';

/** A vehicle that is empty or carries little on a leg (tender 2.3 D(9): sharing with third party logistics). */
export interface AvailableVehicle {
  /** The trip (leg) that has room. */
  tripId: string;
  vehicleId: string;
  regNo: string;
  routeId: string;
  routeName: string;
  from: string;
  to: string;
  vehicleType: string;
  capacityKg: number;
  /** Mail load from IT 2.0 (sample); null = not received yet, shown as empty. */
  loadKg: number | null;
  freeKg: number;
  /** Epoch ms: when the room starts and ends (the leg's departure and arrival). */
  freeFrom: number;
  freeUntil: number;
  circle: string;
  /** Who to talk to: the MMS in-charge of the circle. The phone is added at go-live. */
  mmsContact: string;
  status: AvailableStatus;
}

export interface AvailableQuery extends PageQuery {
  routeId: string;
  circle: string;
  minFreeKg: number;
}

export interface AvailableList extends Page<AvailableVehicle> {
  counts: { vehicles: number; freeKg: number; openRequests: number };
  circles: string[];
}

export type ShareStatus = 'requested' | 'approved' | 'booked' | 'rejected';
export type ShareActionKind = 'approve' | 'reject' | 'book' | 'note';

export interface ShareHistory {
  at: number;
  by: string;
  text: string;
}

export interface ShareRequest {
  id: string;
  code: string;
  tripId: string;
  vehicleId: string;
  regNo: string;
  routeName: string;
  from: string;
  to: string;
  customer: string;
  contactPerson: string;
  phone: string;
  loadKg: number;
  pickup: string;
  drop: string;
  /** Required date and time, local, yyyy-mm-ddThh:mm. */
  needBy: string;
  note: string;
  status: ShareStatus;
  requestedAt: number;
  history: ShareHistory[];
}

export interface NewShareRequest {
  tripId: string;
  customer: string;
  contactPerson: string;
  phone: string;
  loadKg: number;
  pickup: string;
  drop: string;
  needBy: string;
  note: string;
}
