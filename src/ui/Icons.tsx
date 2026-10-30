import type { SVGProps } from 'react';
import type { IconName } from '../lessons/types';

type P = SVGProps<SVGSVGElement> & { size?: number };

const base = (size = 18): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
});

export const Icon = {
  home: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /><path d="M10 19.5v-5h4v5" /></svg>
  ),
  book: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v15H5.5C4.7 19 4 18.3 4 17.5z" /><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v15h5.5c.8 0 1.5-.7 1.5-1.5z" /></svg>
  ),
  chip: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><rect x="6.5" y="6.5" width="11" height="11" rx="1.5" /><rect x="9.5" y="9.5" width="5" height="5" rx=".5" /><path d="M9 3v3.5M12 3v3.5M15 3v3.5M9 17.5V21M12 17.5V21M15 17.5V21M3 9h3.5M3 12h3.5M3 15h3.5M17.5 9H21M17.5 12H21M17.5 15H21" /></svg>
  ),
  play: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" /></svg>
  ),
  stop: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="currentColor" stroke="none" /></svg>
  ),
  gear: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
  ),
  info: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.5v.01" /></svg>
  ),
  chevronRight: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="m9.5 6 6 6-6 6" /></svg>
  ),
  chevronLeft: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="m14.5 6-6 6 6 6" /></svg>
  ),
  rotateLeft: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M4 12a8 8 0 1 0 2.3-5.7" /><path d="M4 4v4h4" /></svg>
  ),
  rotateRight: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M20 12a8 8 0 1 1-2.3-5.7" /><path d="M20 4v4h-4" /></svg>
  ),
  minus: ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M5 12h14" /></svg>),
  plus: ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M12 5v14M5 12h14" /></svg>),
  target: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2" fill="currentColor" /></svg>
  ),
  tag: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z" /><circle cx="8" cy="8" r="1.4" /></svg>
  ),
  flow: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M3 12h4l2.5-5 5 10 2.5-5h4" /></svg>
  ),
  schematic: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M2 12h4l1.5-3 3 6 3-6 3 6 1.5-3H22" /></svg>
  ),
  copy: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></svg>
  ),
  check: ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>),
  expand: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
  ),
  collapse: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>
  ),
  undo: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
  ),
  close: ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M6 6l12 12M18 6 6 18" /></svg>),
  external: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
  ),
  bulb: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2V16h5v0c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" /></svg>
  ),
  flashlight: ({ size, ...p }: P) => (
    <svg {...base(size)} {...p}><path d="M8 3h8v4l-2 3v11h-4V10L8 7z" /><path d="M12 13v2" /></svg>
  ),
};

export function TopicIcon({ name, size = 18 }: { name: IconName; size?: number }) {
  const b = base(size);
  switch (name) {
    case 'chip': return <Icon.chip size={size} />;
    case 'bolt': return <svg {...b}><path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" /></svg>;
    case 'wave': return <svg {...b}><path d="M3 15h3V8h3v8h3V8h3v8h3V9h3" /></svg>;
    case 'clock': return <svg {...b}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>;
    case 'cursor': return <svg {...b}><path d="M5 3.5 18 11l-6 1.5L9.5 19z" /></svg>;
    case 'knob': return <svg {...b}><circle cx="12" cy="13" r="6.5" /><path d="M12 13 9 9" /><path d="M4.5 6.5 3 5M19.5 6.5 21 5M12 3.5V2" /></svg>;
    case 'palette': return <svg {...b}><circle cx="8.5" cy="9.5" r="4.5" /><circle cx="15.5" cy="9.5" r="4.5" /><circle cx="12" cy="15.5" r="4.5" /></svg>;
    case 'sun': return <svg {...b}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3 7 7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7" /></svg>;
    case 'cloud': return <svg {...b}><path d="M7 18.5h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18.5z" /></svg>;
    case 'serial': return <svg {...b}><rect x="3" y="4.5" width="18" height="15" rx="2" /><path d="m7 9.5 3 2.5-3 2.5M12.5 15h4.5" /></svg>;
    case 'resistor': return <svg {...b}><path d="M2 12h4l1.5-3 3 6 3-6 3 6 1.5-3H22" /></svg>;
    case 'led': return <svg {...b}><path d="M9 21v-6M15 21v-6M7 15h10v-5a5 5 0 0 0-10 0z" /></svg>;
    case 'button': return <svg {...b}><rect x="4" y="9" width="16" height="10" rx="2" /><path d="M8 9V7a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /></svg>;
    case 'loop': return <svg {...b}><path d="M17 3l3 3-3 3" /><path d="M20 6H9a5 5 0 0 0 0 10h1" /><path d="M7 21l-3-3 3-3" /><path d="M4 18h11a5 5 0 0 0 0-10h-1" /></svg>;
    case 'warning': return <svg {...b}><path d="M12 4 2.5 20h19z" /><path d="M12 10v4.5M12 17.5v.01" /></svg>;
    case 'math': return <svg {...b}><path d="M5 7h5M7.5 4.5v5M14 7h5M5 16.5l4 4M9 16.5l-4 4M14 16h5M14 20h5" /></svg>;
    case 'wifi': return <svg {...b}><path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.8 16a5 5 0 0 1 6.4 0" /><circle cx="12" cy="19.2" r="1" fill="currentColor" /></svg>;
    case 'usb': return <svg {...b}><path d="M12 3v14" /><path d="m9 6 3-3 3 3" /><path d="M12 13 7.5 10.5V8M12 15l4.5-2.5V10" /><circle cx="12" cy="19" r="2" /></svg>;
    case 'battery': return <svg {...b}><rect x="3" y="7.5" width="16" height="9" rx="1.8" /><path d="M21 10.5v3M6 10.5v3M9 10.5v3" /></svg>;
  }
}
