/** Outline icons for the staff screens: one 24px grid, one stroke width. Decorative: the text beside them names them. */
const PATHS = {
  home: "M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z",
  people:
    "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.3a3.5 3.5 0 010 6.4M18 14.7c1.9.8 3.1 2.7 3.5 5.3",
  attendance: "M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4",
  assignments: "M9 4h6v3H9zM9 5H6v16h12V5h-3M9 12h6M9 16h4",
  qbank: "M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5zM4 20.5A2.5 2.5 0 006.5 23H20v-5M9 8h7M9 12h5",
  practice: "M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4l2.5 2M9 2h6",
  books: "M12 6c-2-1.5-4.6-2-8-2v14c3.400 0 6 .5 8 2 2-1.500 4.600-2 8-2V4c-3.400 0-6 .5-8 2zM12 6v14",
  recordings: "M12 21a9 9 0 100-18 9 9 0 000 18zM10 8.500l5.500 3.500-5.500 3.500z",
  finance: "M4 7h15a1 1 0 011 1v11a1 1 0 01-1 1H5a1 1 0 01-1-1V6a2 2 0 012-2h11v3M16 13.500h.01",
  inbox: "M4 5h16v11H9.500L4 20z M8 9h8M8 12h5",
  key: "M14.500 14a5.500 5.500 0 10-5-3.200L3 17.300V21h4v-2.500h2.500V16h2l1.300-1.400c.5.300 1.100.400 1.700.400zM16 8h.01",
  bell: "M18 9a6 6 0 10-12 0c0 6-2.500 7-2.500 8.500h17C20.500 16 18 15 18 9zM10 21h4",
  more: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z",
  panel: "M4 4h16v16H4zM9.500 4v16",
  close: "M6 6l12 12M18 6L6 18",
  down: "M6 9l6 6 6-6",
  right: "M9 6l6 6-6 6",
  refresh: "M20 12a8 8 0 11-2.400-5.700M20 4v4.500h-4.500",
  plus: "M12 5v14M5 12h14",
  chart: "M4 4v16h16M8 16v-4M12 16V8M16 16v-6",
  flag: "M5 21V4h11l-1.500 4L16 12H5",
  up: "M3 17l6-6 4 4 8-8M15 7h6v6",
  fall: "M3 7l6 6 4-4 8 8M15 17h6v-6",
  moon: "M20 14.500A8 8 0 019.500 4 8 8 0 1020 14.500z",
  alert:
    "M12 9v4.500M12 17h.01M10.300 4.300L2.800 18a2 2 0 001.700 3h15a2 2 0 001.700-3L13.700 4.300a2 2 0 00-3.400 0z",
  target: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 16a4 4 0 100-8 4 4 0 000 8zM12 12h.01",
  calendar: "M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM4 10h16M8 3v4M16 3v4",
  award: "M12 14a6 6 0 100-12 6 6 0 000 12zM8.500 13L7 22l5-3 5 3-1.500-9",
  star: "M12 3l2.700 5.600 6.100.8-4.500 4.200 1.200 6.100L12 16.700l-5.500 3 1.200-6.100-4.500-4.200 6.100-.8z",
  check: "M5 12.500l4.500 4.500L19 7.500",
  card: "M3 6h18v12H3zM3 10h18M7 15h3",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  minus: "M12 21a9 9 0 100-18 9 9 0 000 18zM8 12h8",
  left: "M15 6l-6 6 6 6",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  folder: "M3 6a1 1 0 011-1h5l2 2.500h8a1 1 0 011 1V18a1 1 0 01-1 1H4a1 1 0 01-1-1z",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  move: "M3 6a1 1 0 011-1h5l2 2.500h8a1 1 0 011 1V18a1 1 0 01-1 1H4a1 1 0 01-1-1zM9 13h6M12.500 10.500L15 13l-2.500 2.500",
  upload: "M12 16V5M7 9l5-5 5 5M5 20h14",
  play: "M8 5.500l11 6.500-11 6.500z",
  clip: "M20 11.500l-8 8a5 5 0 01-7-7l8.500-8.500a3.300 3.300 0 014.700 4.700L9.700 17.200a1.700 1.700 0 01-2.400-2.400L15 7",
  smile: "M12 21a9 9 0 100-18 9 9 0 000 18zM8.500 14a4.500 4.500 0 007 0M9 9.500h.01M15 9.500h.01",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
