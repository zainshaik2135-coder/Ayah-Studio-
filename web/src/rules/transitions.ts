// How one clip changes into the next: videos, pictures and stock clips alike (web only). The pictures are mixed in
// render/mixer.ts. Ids are stored in projects: never rename. Our own drawings, nothing taken over from another app.
import { MediaKind, clipEnd, findMedia, type ProjectDocument, type TimelineClip } from '../model/document.ts';
import { clamp } from './timeline.ts';

export interface TransitionDef { id: string; name: string; group: string; /** It has a colour the user may choose. */ colour?: string }
const g = (group: string, list: string): TransitionDef[] => list.split(',').map(x => { const [id, name] = x.trim().split(':') as [string, string]; return { id, name, group }; });
export const MIXES: readonly TransitionDef[] = [
  ...g('Basic', 'melt:Melt, black:Through black, white:Through white, throughcolour:Through a colour, light:Light melt, luma:Bright parts first, film:Grain melt, cinema:Cinema bars').map(t => (t.id === 'throughcolour' ? { ...t, colour: '#2D2824' } : t)),
  ...g('Slide', 'slide:Push left, right:Push right, up:Push up, down:Push down, cover:Slide over, coverup:Slide up over, reveal:Pull away, parallax:Parallax, stack:Card stack, doors:Open doors, doorsclose:Close doors, stripes:Stripes, columns:Columns'),
  ...g('Camera', 'zoom:Zoom in, zoomout:Zoom out, whip:Whip left, whipright:Whip right, whipup:Whip up, spin:Spin, shake:Shake, cube:Cube, flip:Flip, swing:Door swing, fall:Fall away, page:Page turn'),
  ...g('Shapes', 'wipe:Wipe right, wipeleft:Wipe left, wipeup:Wipe up, wipedown:Wipe down, diagonal:Diagonal, circle:Circle opens, circleclose:Circle closes, star:Eight-point star, arch:Arch, diamond:Diamond, heart:Heart, clock:Clock, blinds:Blinds, checker:Checkerboard, tiles:Squares'),
  ...g('Blur', 'blur:Blur, sideblur:Side blur, zoomblur:Zoom blur, whirl:Whirl blur'),
  ...g('Light', 'whiteflash:Flash, leak:Light leak, burn:Film burn, glow:Glow, sweep:Light sweep, golddust:Gold dust').map(t => (t.id === 'golddust' ? { ...t, colour: '#F2C65A' } : t.id === 'leak' ? { ...t, colour: '#FF7A20' } : t)),
  ...g('Glitch', 'digital:Digital glitch, rgb:Colour split, pixels:Pixels, static:TV noise, scan:Scan line'),
  ...g('Nature', 'ripple:Ripple, drop:Water drop, wave:Wave, swirl:Swirl, ink:Ink, smoke:Clouds, wind:Wind, glass:Broken glass, kaleido:Kaleidoscope'),
];
export const MIX_GROUPS: readonly string[] = [...new Set(MIXES.map(t => t.group))];
export const mixOf = (id: string): TransitionDef | undefined => MIXES.find(t => t.id === id);
export const EASES = [{ value: '', label: 'Smooth' }, { value: 'even', label: 'Even' }, { value: 'fast', label: 'Fast, then slow' }, { value: 'slow', label: 'Slow, then fast' }] as const;
export const eased = (p: number, ease = ''): number => (ease === 'even' ? p : ease === 'fast' ? 1 - (1 - p) ** 3 : ease === 'slow' ? p ** 3 : p * p * (3 - 2 * p));
export const LONGEST = 3;

export interface Mix { id: string; /** 0..1, already eased. */ p: number; colour: string }
/** A change between two of the person's own clips: it starts at the cut, while the clip before goes on behind it. */
export function mixInto(doc: ProjectDocument, c: TimelineClip): { before: TimelineClip; length: number } | null {
  const i = doc.videoClips.indexOf(c), before = doc.videoClips[i - 1];
  if (i < 1 || !before || !mixOf(c.transition) || Math.abs(clipEnd(before) - c.timelineStart) > 0.02) return null;
  return { before, length: Math.min(clamp(c.transitionLength, 0.1, LONGEST), (clipEnd(c) - c.timelineStart) * 0.9) };
}
export function mixAt(doc: ProjectDocument, t: number): { before: TimelineClip; /** Second of its file. */ at: number; mix: Mix } | null {
  const c = doc.videoClips.find(x => t >= x.timelineStart && t < clipEnd(x)), m = c && mixInto(doc, c), since = c ? t - c.timelineStart : 0;
  if (!c || !m || since >= m.length) return null;
  const media = findMedia(doc, m.before.mediaAssetId), most = media?.kind === MediaKind.Video ? media.durationSeconds - 0.04 : Infinity;
  return { before: m.before, at: Math.max(m.before.sourceIn, Math.min(m.before.sourceOut + since, Math.max(m.before.sourceOut - 0.04, most))), mix: { id: c.transition, p: eased(since / m.length, c.transitionEase), colour: c.transitionColour ?? mixOf(c.transition)!.colour ?? '#000000' } };
}
