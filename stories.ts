import { PICA } from './picA.ts';
import { PICB } from './picB.ts';
import { PICC } from './picC.ts';
import { DIGA } from './digA.ts';
import { DIGB } from './digB.ts';
import { DIGC } from './digC.ts';
import { DIGD } from './digD.ts';
export type Badge = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';
export const REGION_COLOR: Record<string,string> = {'E. ASIA':'#b91c1c','S. ASIA':'#c2410c','OCEANIA':'#0f766e','SE ASIA':'#1d4ed8','E. EUR':'#6d28d9','M. EAST':'#a16207','LATAM':'#15803d','N. AMER':'#1e3a8a','W. EUR':'#9d174d','S.S. AFR':'#4d7c0f','N. AFR':'#b45309','GLOBAL':'#0e7490'};
const fix = (s:string)=>s.replace('families wedding','families\u2019 wedding').replace('MACY S','MACY\u2019S').replace('Macy s 100th','Macy\u2019s 100th');
export const PIC = ([...PICA,...PICB,...PICC] as any[]).map(p=>({...p,city:fix(p.city),head:fix(p.head),body:fix(p.body)}));
export const DIG = [...DIGA,...DIGB,...DIGC,...DIGD] as any[];
export const TOTAL = PIC.length + DIG.length;
export const STATS = [{num:'1,246',lab:'DRONES CLAIMED DOWN'},{num:'110',lab:'HURT IN KUNAR BLAST'},{num:'~20',lab:'KILLED AT MYANMAR WEDDING'},{num:'12 YRS',lab:'OF LABOR RULE ENDS'},{num:'M6.7',lab:'KAMCHATKA QUAKE 13:15 UTC'}];
export const UTC = ['\u224805:30 Kunar blast','08:00 Taiwan polls close','09:30 Victoria concession','13:30 Macy\u2019s parade','17:30 LA quake','20:00 Libertadores kick-off'];
export function regionCounts(){const m:Record<string,number>={};for(const s of PIC)m[s.region]=(m[s.region]||0)+1;for(const s of DIG)m[s.region]=(m[s.region]||0)+1;return m;}
export function badgeCounts(){const m:Record<string,number>={OFFICIAL:0,CONFIRMED:0,REPORTED:0,CLAIM:0};for(const s of PIC)m[s.badge]++;return m;}
export function beatCounts(){const m:Record<string,number>={};for(const s of PIC)m[s.beat]=(m[s.beat]||0)+1;return m;}
