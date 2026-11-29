import { SCENES_A } from './scenes-a.ts';
import { SCENES_B } from './scenes2.ts';
export const SCENES: Record<string, () => string> = { ...SCENES_A, ...SCENES_B };
export const SCENE_ORDER = ['taipei','kunar','victoria','myanmar','russia','falklands','tbilisi','crete','southafrica','macys'];
