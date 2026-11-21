import { HI_COMMON } from './common';
import { HI_DASHBOARD } from './dashboard';
import { HI_CONTROLROOM } from './control-room';
import { HI_TRIPS } from './trips';
import { HI_ALERTS } from './alerts';
import { HI_DEVICES } from './devices';
import { HI_REPORTS } from './reports';
import { HI_SETTINGS } from './settings';
import { HI_HELP } from './help';
import { HI_DATA } from './data';
import { HI_REPORTDEFS } from './reportdefs';
import { HiDict } from './types';
export { HI_RULES } from './rules';
export { HI_PLACES } from './places';

const ALL: HiDict = {
  ...HI_REPORTDEFS,
  ...HI_DASHBOARD,
  ...HI_CONTROLROOM,
  ...HI_TRIPS,
  ...HI_ALERTS,
  ...HI_DEVICES,
  ...HI_REPORTS,
  ...HI_SETTINGS,
  ...HI_HELP,
  ...HI_DATA,
  ...HI_COMMON,
};

/** Sentences with {} are patterns; everything else is an exact match. */
export const HI_EXACT: HiDict = Object.fromEntries(Object.entries(ALL).filter(([k]) => !k.includes('{}')));
export const HI_PATTERNS: HiDict = Object.fromEntries(Object.entries(ALL).filter(([k]) => k.includes('{}')));
