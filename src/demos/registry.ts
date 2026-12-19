import type { DemoDef } from './types';
import { fusionDemo } from './fusion';
import { holidayDemo } from './holiday';
import { gizaDemo } from './giza';

export const DEMOS: DemoDef[] = [fusionDemo, gizaDemo, holidayDemo];
export const demoById = (id: string) => DEMOS.find((d) => d.id === id);
