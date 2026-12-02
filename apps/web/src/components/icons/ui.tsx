import { circle, createIcon } from "./create-icon";
import { Dot, Hole } from "./shapes";

// Interface icons, solid rounded. A shape is filled and its details are hollowed out
// (`cut`); only what is a line by nature stays a stroke (arrows, chevrons, crosses).
// Stay on the 24px grid with ~2px of padding.

const gear =
  "M9.24 5.17Q9.84 4.92 9.99 4.3L10.18 3.5Q10.47 2.32 11.68 2.32L12.32 2.32Q13.53 2.32 13.82 3.5L14.01 4.3Q14.16 4.92 14.76 5.17L14.88 5.22Q15.47 5.47 16.02 5.13L16.72 4.71Q17.76 4.07 18.62 4.93L19.07 5.38Q19.93 6.24 19.29 7.28L18.87 7.98Q18.53 8.53 18.78 9.12L18.83 9.24Q19.08 9.84 19.7 9.99L20.5 10.18Q21.68 10.47 21.68 11.68L21.68 12.32Q21.68 13.53 20.5 13.82L19.7 14.01Q19.08 14.16 18.83 14.76L18.78 14.88Q18.53 15.47 18.87 16.02L19.29 16.72Q19.93 17.76 19.07 18.62L18.62 19.07Q17.76 19.93 16.72 19.29L16.02 18.87Q15.47 18.53 14.88 18.78L14.76 18.83Q14.16 19.08 14.01 19.7L13.82 20.5Q13.53 21.68 12.32 21.68L11.68 21.68Q10.47 21.68 10.18 20.5L9.99 19.7Q9.84 19.08 9.24 18.83L9.12 18.78Q8.53 18.53 7.98 18.87L7.28 19.29Q6.24 19.93 5.38 19.07L4.93 18.62Q4.07 17.76 4.71 16.72L5.13 16.02Q5.47 15.47 5.22 14.88L5.17 14.76Q4.92 14.16 4.3 14.01L3.5 13.82Q2.32 13.53 2.32 12.32L2.32 11.68Q2.32 10.47 3.5 10.18L4.3 9.99Q4.92 9.84 5.17 9.24L5.22 9.12Q5.47 8.53 5.13 7.98L4.71 7.28Q4.07 6.24 4.93 5.38L5.38 4.93Q6.24 4.07 7.28 4.71L7.98 5.13Q8.53 5.47 9.12 5.22Z";
const hexagon =
  "M10.41 3.34Q12 2.5 13.59 3.34L18.91 6.16Q20.5 7 20.5 8.8L20.5 15.2Q20.5 17 18.91 17.84L13.59 20.66Q12 21.5 10.41 20.66L5.09 17.84Q3.5 17 3.5 15.2L3.5 8.8Q3.5 7 5.09 6.16Z";
const triangle = "M10.76 5.29Q12 3 13.24 5.29L20.26 18.21Q21.5 20.5 18.9 20.5L5.1 20.5Q2.5 20.5 3.74 18.21Z";
const pin =
  "M9.5 3h5v4.9c0 .38.1.75.3 1.08L17 12.6c.4.66-.08 1.9-.85 1.9h-8.3c-.77 0-1.25-1.24-.85-1.9l2.2-3.62c.2-.33.3-.7.3-1.08z";

// — Actions & status

export const CheckIcon = createIcon("check", { line: <path d="M5 13.5l3.8 3.8L19 7" /> });

export const CheckCircleIcon = createIcon("check-circle", {
  fill: <circle cx="12" cy="12" r="10" />,
  cut: <path d="M8 12.5l2.7 2.7L16 9.5" />,
});

/** An empty ring: something still to do (a task not started). */
export const CircleIcon = createIcon("circle", { line: <circle cx="12" cy="12" r="9" /> });

export const CloseIcon = createIcon("close", { line: <path d="M18 6L6 18M6 6l12 12" /> });
export const MinusIcon = createIcon("minus", { line: <path d="M5 12h14" /> });

export const CloseCircleIcon = createIcon("close-circle", {
  fill: <circle cx="12" cy="12" r="10" />,
  cut: <path d="M14.5 9.5l-5 5m0-5l5 5" />,
});

export const PlusIcon = createIcon("plus", { line: <path d="M12 4.5v15M4.5 12h15" /> });

export const MoreIcon = createIcon("more", {
  solid: (
    <>
      <Dot cx={5.5} cy={12} r={1.75} />
      <Dot cx={12} cy={12} r={1.75} />
      <Dot cx={18.5} cy={12} r={1.75} />
    </>
  ),
});

export const SearchIcon = createIcon("search", {
  fill: <circle cx="11" cy="11" r="8" />,
  line: <path d="M17.5 17.5L21 21" />,
});

export const CopyIcon = createIcon("copy", {
  fill: <rect x="2.5" y="2.5" width="13" height="13" rx="3.5" />,
  cut: <rect x="8.5" y="8.5" width="13" height="13" rx="3.5" strokeWidth={3.5} />,
  solid: <rect x="8.5" y="8.5" width="13" height="13" rx="3.5" />,
});

export const DownloadIcon = createIcon("download", {
  line: (
    <>
      <path d="M12 3.5V16M7.5 11.5s3.3 4.5 4.5 4.5 4.5-4.5 4.5-4.5" />
      <path d="M3.5 16v1a3.5 3.5 0 0 0 3.5 3.5h10a3.5 3.5 0 0 0 3.5-3.5v-1" />
    </>
  ),
});

export const ExternalLinkIcon = createIcon("external-link", {
  fill: <rect x="2.5" y="5.5" width="16" height="16" rx="4" />,
  cut: <path d="M12.5 11.5L21 3M14.5 3H21v6.5" strokeWidth={5} />,
  line: <path d="M12.5 11.5L21 3M14.5 3H21v6.5" />,
});

export const TrashIcon = createIcon("trash", {
  fill: (
    <path d="M19 6.5l-.6 9.3c-.2 2.6-.2 3.9-.9 4.8a3.9 3.9 0 0 1-1.2 1.1c-.9.5-2.2.5-4.8.5s-3.9 0-4.8-.5a3.9 3.9 0 0 1-1.2-1.1c-.7-.9-.7-2.2-.9-4.8L4.9 6.5z" />
  ),
  cut: <path d="M9.5 16.5v-5M14.5 16.5v-5" />,
  line: <path d="M3 5h18M8.5 5l.8-1.8a2 2 0 0 1 1.8-1.2h1.8a2 2 0 0 1 1.8 1.2l.8 1.8" />,
});

export const ReplyIcon = createIcon("reply", {
  line: <path d="M9 5.5s-5.5 4.2-5.5 5.5 5.5 5.5 5.5 5.5M4 11h9a7 7 0 0 1 7 7v1.5" />,
});

export const ForwardIcon = createIcon("forward", {
  line: <path d="M15 5.5s5.5 4.2 5.5 5.5-5.5 5.5-5.5 5.5M20 11h-9a7 7 0 0 0-7 7v1.5" />,
});

export const UndoIcon = createIcon("undo", { line: <path d="M4 3.5v4.5h4.5M4.6 8A9 9 0 1 1 3 12" /> });

export const RedoIcon = createIcon("redo", { line: <path d="M20 3.5v4.5h-4.5M19.4 8A9 9 0 1 0 21 12" /> });

export const RefreshIcon = createIcon("refresh", {
  line: <path d="M3.5 12a8.5 8.5 0 0 1 15-5.5l2 2.5M20.5 4v5h-5M20.5 12a8.5 8.5 0 0 1-15 5.5l-2-2.5M3.5 20v-5h5" />,
});

export const LoaderIcon = createIcon("loader", { line: <path d="M21 12a9 9 0 1 1-6.2-8.56" /> });

export const PinIcon = createIcon("pin", {
  fill: <path d={pin} />,
  line: <path d="M8 3h8M12 14.5v6.5" />,
});

export const PinOffIcon = createIcon("pin-off", {
  fill: <path d={pin} />,
  cut: <path d="M3.5 3.5l17 17" strokeWidth={5} />,
  line: <path d="M8 3h8M12 17v4M3.5 3.5l17 17" />,
});

export const LogOutIcon = createIcon("log-out", {
  fill: <path d="M15 4.5A2.5 2.5 0 0 0 12.5 2H7a3.5 3.5 0 0 0-3.5 3.5v13A3.5 3.5 0 0 0 7 22h5.5a2.5 2.5 0 0 0 2.5-2.5z" />,
  cut: <path d="M9.5 12H21M18 8.5s3 2.6 3 3.5-3 3.5-3 3.5" strokeWidth={5} />,
  line: <path d="M9.5 12H21M18 8.5s3 2.6 3 3.5-3 3.5-3 3.5" />,
});

export const PencilIcon = createIcon("pencil", {
  fill: (
    <path d="M21.17 6.81a2.82 2.82 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z" />
  ),
  cut: <path d="M15 5l4 4" />,
});

/** Write something new (a conversation): a pen over a page, as Mail's and Linear's « new » button. */
export const ComposeIcon = createIcon("square-pen", {
  line: (
    <>
      <path d="M12 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V12" />
      <path d="M18.4 3.6a2.1 2.1 0 0 1 3 3L12.5 15.5 9 16.5l1-3.5z" />
    </>
  ),
});

/** A place: a map pin. */
export const MapPinIcon = createIcon("map-pin", {
  line: (
    <>
      <path d="M20 10c0 4.99-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 14.99 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
});

/** A web address: two links of a chain. */
export const LinkIcon = createIcon("link", {
  line: <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />,
});

/** A phone number: a handset. */
export const PhoneIcon = createIcon("phone", {
  line: (
    <path d="M13.83 16.57a1 1 0 0 0 1.21-.3l.36-.47A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.47.35a1 1 0 0 0-.29 1.23 14 14 0 0 0 6.39 6.39" />
  ),
});

/** A video call: a camera. */
export const VideoIcon = createIcon("video", {
  line: (
    <>
      <path d="m16 13 5.22 3.48a.5.5 0 0 0 .78-.42V7.87a.5.5 0 0 0-.75-.43L16 10.5" />
      <rect x="2" y="6" width="14" height="12" rx="2" />
    </>
  ),
});

/** A channel: the hash. */
export const HashIcon = createIcon("hash", { line: <path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" /> });

/** Fullscreen: four corners pushed out. */
export const MaximizeIcon = createIcon("maximize", {
  line: <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />,
});

/** Media controls, solid like StopIcon. */
export const PlayIcon = createIcon("play", {
  solid: <path d="M7 5.6v12.8a1.6 1.6 0 0 0 2.45 1.36l10.2-6.4a1.6 1.6 0 0 0 0-2.72L9.45 4.24A1.6 1.6 0 0 0 7 5.6z" />,
});

export const PauseIcon = createIcon("pause", {
  solid: (
    <>
      <rect x="5.5" y="4.5" width="5" height="15" rx="2" />
      <rect x="13.5" y="4.5" width="5" height="15" rx="2" />
    </>
  ),
});

export const ArchiveIcon = createIcon("archive", {
  fill: <path d="M3.5 10h17v6.5a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4z" />,
  cut: <path d="M10 14h4" />,
  solid: <rect x="2" y="3.5" width="20" height="5" rx="2" />,
});

/** Recurrence: two arrows chasing each other. */
export const RepeatIcon = createIcon("repeat", {
  line: (
    <path d="M3.5 11.5V10a4 4 0 0 1 4-4h13M17 2.5s3.5 2.6 3.5 3.5-3.5 3.5-3.5 3.5M20.5 12.5V14a4 4 0 0 1-4 4h-13M7 14.5s-3.5 2.6-3.5 3.5 3.5 3.5 3.5 3.5" />
  ),
});

// — Arrows & chevrons

export const ArrowUpIcon = createIcon("arrow-up", { line: <path d="M12 20V4.5M6 10s4.4-6 6-6 6 6 6 6" /> });

export const BranchIcon = createIcon("branch", {
  fill: (
    <>
      <circle cx="6" cy="5" r="2.75" />
      <circle cx="6" cy="19" r="2.75" />
      <circle cx="18" cy="7" r="2.75" />
    </>
  ),
  line: <path d="M6 7.5v9M18 9.5c0 5.5-12 2.5-12 7" />,
});

/** A merge commit: a branch joining the line it came from. */
export const MergeIcon = createIcon("merge", {
  fill: (
    <>
      <circle cx="6" cy="5" r="2.75" />
      <circle cx="6" cy="19" r="2.75" />
      <circle cx="18" cy="13" r="2.75" />
    </>
  ),
  line: <path d="M6 7.75v8.5M6 7.75c0 3.5 3.5 5.25 9.25 5.25" />,
});

/** Squash: the commits pressed into one. */
export const SquashIcon = createIcon("squash", {
  fill: <circle cx="12" cy="16.5" r="3.5" />,
  line: <path d="M12 20v1.5M8.5 3s2.6 3 3.5 3 3.5-3 3.5-3M8.5 8s2.6 3 3.5 3 3.5-3 3.5-3" />,
});

/** A pull request: the branch's commits proposed to the target, GitHub's mark. */
export const PullRequestIcon = createIcon("pull-request", {
  fill: (
    <>
      <circle cx="6" cy="5" r="2.75" />
      <circle cx="6" cy="19" r="2.75" />
      <circle cx="18" cy="19" r="2.75" />
    </>
  ),
  line: <path d="M6 7.75v8.5M18 16.25V9a3 3 0 0 0-3-3h-4M13 3.5 10.5 6 13 8.5" />,
});

/** Rebase: the branch's commits replayed on top of the target. */
export const RebaseIcon = createIcon("rebase", {
  fill: (
    <>
      <circle cx="6" cy="19" r="2.75" />
      <circle cx="18" cy="5" r="2.75" />
      <circle cx="18" cy="14" r="2.75" />
    </>
  ),
  line: <path d="M18 7.75v3.5M6 16.25V9a4 4 0 0 1 4-4h5.25" />,
});

export const StopIcon = createIcon("stop", { solid: <rect x="6" y="6" width="12" height="12" rx="3" /> });

export const ChevronDownIcon = createIcon("chevron-down", { line: <path d="M18 9s-4.4 6-6 6-6-6-6-6" /> });
export const ChevronUpIcon = createIcon("chevron-up", { line: <path d="M18 15s-4.4-6-6-6-6 6-6 6" /> });
export const ChevronLeftIcon = createIcon("chevron-left", { line: <path d="M15 6s-6 4.4-6 6 6 6 6 6" /> });
export const ChevronRightIcon = createIcon("chevron-right", { line: <path d="M9 6s6 4.4 6 6-6 6-6 6" /> });

export const ChevronsLeftIcon = createIcon("chevrons-left", {
  line: <path d="M11.5 18s-6-4.4-6-6 6-6 6-6M18.5 18s-6-4.4-6-6 6-6 6-6" />,
});

export const ChevronsRightIcon = createIcon("chevrons-right", {
  line: <path d="M12.5 18s6-4.4 6-6-6-6-6-6M5.5 18s6-4.4 6-6-6-6-6-6" />,
});

// — Objects & places

export const ClockIcon = createIcon("clock", {
  fill: <circle cx="12" cy="12" r="10" />,
  cut: <path d="M12 7.5V12l3 2" />,
});

export const SunIcon = createIcon("sun", {
  fill: <circle cx="12" cy="12" r="4.5" />,
  line: <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />,
});

/** A screen on its stand: follow the system (theme). */
export const MonitorIcon = createIcon("monitor", {
  fill: <rect x="2" y="3" width="20" height="14" rx="4" />,
  line: <path d="M12 17v4M8 21h8" />,
});

// A calendar page: rings detached from the body, header hollowed out; each variant marks its days below.
const page = <rect x="3" y="4.5" width="18" height="16.5" rx="4.5" />;
const rings = "M8 2.5v4M16 2.5v4";

export const CalendarIcon = createIcon("calendar", {
  fill: page,
  cut: (
    <>
      <path d={rings} strokeWidth={4.5} />
      <path d="M3 10h18" />
    </>
  ),
  line: <path d={rings} />,
});

/** One day picked out. */
export const CalendarDayIcon = createIcon("calendar-day", {
  fill: page,
  cut: (
    <>
      <path d={rings} strokeWidth={4.5} />
      <path d="M3 10h18" />
      <Hole d="M7 14.3a1.3 1.3 0 0 1 1.3-1.3h2.4a1.3 1.3 0 0 1 1.3 1.3v2.4a1.3 1.3 0 0 1-1.3 1.3H8.3A1.3 1.3 0 0 1 7 16.7z" />
    </>
  ),
  line: <path d={rings} />,
});

/** A whole week picked out. */
export const CalendarWeekIcon = createIcon("calendar-week", {
  fill: page,
  cut: (
    <>
      <path d={rings} strokeWidth={4.5} />
      <path d="M3 10h18" />
      <Hole d="M6.5 15a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
    </>
  ),
  line: <path d={rings} />,
});

/** Away on leave. */
export const PlaneIcon = createIcon("plane", {
  solid: (
    <path
      transform="rotate(45 12 12) translate(0.5 -1)"
      d="M12 2.5c-1 0-1.75 1-1.75 2.25V9.2L3.4 13.3c-.55.33-.9.9-.9 1.55v.35c0 .55.55.95 1.1.78l6.65-1.68v3.3l-2.1 1.55c-.3.22-.4.5-.4.8v.3c0 .45.45.78.9.65L12 20.1l3.35.8c.45.13.9-.2.9-.65v-.3c0-.3-.1-.58-.4-.8l-2.1-1.55v-3.3l6.65 1.68c.55.17 1.1-.23 1.1-.78v-.35c0-.65-.35-1.22-.9-1.55l-6.85-4.1V4.75C13.75 3.5 13 2.5 12 2.5z"
    />
  ),
});

/** Sick leave. */
export const ThermometerIcon = createIcon("thermometer", {
  fill: <path d="M15 12.9V5.5a3 3 0 0 0-6 0v7.4a5 5 0 1 0 6 0z" />,
  cut: (
    <>
      <path d="M12 8.5v6.5" />
      <Hole d={circle(12, 16.9, 2.1)} />
    </>
  ),
});

/** Do not disturb. */
export const MoonIcon = createIcon("moon", {
  solid: <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a.6.6 0 0 0-.8-.7A9.5 9.5 0 1 0 21.2 15a.6.6 0 0 0-.7-.8Z" />,
});

export const PlugIcon = createIcon("plug", {
  fill: <path d="M6 8.5A1.5 1.5 0 0 1 7.5 7h9A1.5 1.5 0 0 1 18 8.5V11a6 6 0 0 1-12 0z" />,
  line: <path d="M9.5 7V2.5M14.5 7V2.5M12 16.5v5" />,
});

export const PackageIcon = createIcon("package", {
  fill: <path d={hexagon} />,
  cut: <path d="M3.8 7.3L12 12l8.2-4.7M12 12v9.2M7.8 4.8l8.4 4.6" />,
});

export const LayersIcon = createIcon("layers", {
  fill: (
    <path d="M10.6 3.2a3.2 3.2 0 0 1 2.8 0l6.3 3.1c1 .5 1 1.9 0 2.4l-6.3 3.1a3.2 3.2 0 0 1-2.8 0L4.3 8.7c-1-.5-1-1.9 0-2.4z" />
  ),
  line: <path d="M3.5 12.5l7.1 3.5a3.2 3.2 0 0 0 2.8 0l7.1-3.5M3.5 17l7.1 3.5a3.2 3.2 0 0 0 2.8 0l7.1-3.5" />,
});

export const BookOpenIcon = createIcon("book-open", {
  fill: <path d="M12 6.5C10.5 5 8 4 3 4v14c5 0 7.5 1 9 2.5 1.5-1.5 4-2.5 9-2.5V4c-5 0-7.5 1-9 2.5z" />,
  cut: <path d="M12 6.5v14" />,
});

export const PuzzleIcon = createIcon("puzzle", {
  solid: (
    <path d="M4 9.5A2.5 2.5 0 0 1 6.5 7h3.2a2.4 2.4 0 1 1 4.6 0h2.2A2.5 2.5 0 0 1 19 9.5v2.7a2.4 2.4 0 1 1 0 4.6v1.7a2.5 2.5 0 0 1-2.5 2.5h-10A2.5 2.5 0 0 1 4 18.5z" />
  ),
});

export const TaskListIcon = createIcon("task-list", {
  fill: (
    <>
      <rect x="2.5" y="3.5" width="6.5" height="6.5" rx="2" />
      <rect x="2.5" y="14" width="6.5" height="6.5" rx="2" />
    </>
  ),
  cut: (
    <>
      <path d="M4.3 6.9l1.2 1.2 1.9-2.2" strokeWidth={1.5} />
      <Hole d="M4.5 17a1 1 0 0 1 1-1h.5a1 1 0 0 1 1 1v.5a1 1 0 0 1-1 1h-.5a1 1 0 0 1-1-1z" />
    </>
  ),
  line: <path d="M12.5 6.75h8.5M12.5 17.25h8.5" />,
});

export const KeyboardIcon = createIcon("keyboard", {
  fill: <rect x="2" y="4.5" width="20" height="15" rx="4" />,
  cut: (
    <>
      <path d="M7.5 15h9" />
      <Hole d={circle(6.5, 9.5, 1)} />
      <Hole d={circle(10.2, 9.5, 1)} />
      <Hole d={circle(13.8, 9.5, 1)} />
      <Hole d={circle(17.5, 9.5, 1)} />
    </>
  ),
});

export const CommandIcon = createIcon("command", {
  line: <path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />,
});

export const FileTextIcon = createIcon("file-text", {
  fill: <path d="M14 2H8a4.5 4.5 0 0 0-4.5 4.5v11A4.5 4.5 0 0 0 8 22h8a4.5 4.5 0 0 0 4.5-4.5V8.5z" />,
  cut: <path d="M14 2.5V6a2.5 2.5 0 0 0 2.5 2.5H20M8 13h8M8 17h5" />,
});

export const FilesIcon = createIcon("files", {
  fill: <rect x="8.5" y="2" width="12" height="15.5" rx="3.5" />,
  cut: <rect x="3.5" y="6.5" width="12" height="15.5" rx="3.5" strokeWidth={3.5} />,
  solid: <rect x="3.5" y="6.5" width="12" height="15.5" rx="3.5" />,
});

// A sheet with its folded corner; each kind of file hollows its sign out of the lower half.
const sheet = "M14 2H8a4.5 4.5 0 0 0-4.5 4.5v11A4.5 4.5 0 0 0 8 22h8a4.5 4.5 0 0 0 4.5-4.5V8.5z";
const fold = "M14 2.5V6a2.5 2.5 0 0 0 2.5 2.5H20";

export const FileIcon = createIcon("file", { fill: <path d={sheet} />, cut: <path d={fold} /> });

export const FileImageIcon = createIcon("file-image", {
  fill: <path d={sheet} />,
  cut: (
    <>
      <path d={fold} />
      <path d="M7 18.5l2.6-2.8a1.3 1.3 0 0 1 1.9 0L15 19.5" />
      <Hole d={circle(14.8, 13.3, 1.4)} />
    </>
  ),
});

export const FileVideoIcon = createIcon("file-video", {
  fill: <path d={sheet} />,
  cut: (
    <>
      <path d={fold} />
      <Hole d="M10 12.6v5.3a.9.9 0 0 0 1.35.78l4.2-2.65a.9.9 0 0 0 0-1.56l-4.2-2.65A.9.9 0 0 0 10 12.6z" />
    </>
  ),
});

export const FileAudioIcon = createIcon("file-audio", {
  fill: <path d={sheet} />,
  cut: (
    <>
      <path d={fold} />
      <path d="M11.5 17.5v-5.8l3.5-1" />
      <Hole d={circle(9.9, 17.6, 1.7)} />
    </>
  ),
});

export const FileTableIcon = createIcon("file-table", {
  fill: <path d={sheet} />,
  cut: <path d={`${fold}M7.5 12h9v6.5h-9zM7.5 15.25h9M11.5 12v6.5`} />,
});

export const FileSlidesIcon = createIcon("file-slides", {
  fill: <path d={sheet} />,
  cut: <path d={`${fold}M7.5 12h9v5h-9zM10.5 19h3`} />,
});

export const FileCodeIcon = createIcon("file-code", {
  fill: <path d={sheet} />,
  cut: <path d={`${fold}M9.5 12.5l-2 2.25 2 2.25M14.5 12.5l2 2.25-2 2.25`} />,
});

export const FileArchiveIcon = createIcon("file-archive", {
  fill: <path d={sheet} />,
  cut: (
    <>
      <path d={`${fold}M10 3.5v1M12 6v1M10 8.5v1M12 11v1`} />
      <Hole d="M9.6 14h2.8v2.8a1.4 1.4 0 0 1-2.8 0z" />
    </>
  ),
});

export const FolderIcon = createIcon("folder", {
  fill: <path d="M2.5 7.5A3.5 3.5 0 0 1 6 4h2.6a2.5 2.5 0 0 1 1.9.9l1 1.2a2.5 2.5 0 0 0 1.9.9H18a3.5 3.5 0 0 1 3.5 3.5v6A3.5 3.5 0 0 1 18 20H6a3.5 3.5 0 0 1-3.5-3.5z" />,
  cut: <path d="M2.5 10.5h19" />,
});

export const InboxIcon = createIcon("inbox", {
  fill: <rect x="2.5" y="3.5" width="19" height="17" rx="4.5" />,
  cut: <path d="M2.5 13.5h4.2a1.3 1.3 0 0 1 1.2.8l.3.8a2 2 0 0 0 1.9 1.4h3.8a2 2 0 0 0 1.9-1.4l.3-.8a1.3 1.3 0 0 1 1.2-.8h4.2" />,
});

export const KeyIcon = createIcon("key", {
  fill: <circle cx="8" cy="15.5" r="5.5" />,
  cut: <Hole d={circle(6.8, 16.7, 1.5)} />,
  line: <path d="M12 11.5L20.5 3M18 5.5L20.5 8M15 8.5l2 2" />,
});

export const LockIcon = createIcon("lock", {
  fill: <rect x="3.5" y="9.5" width="17" height="12" rx="4" />,
  cut: <path d="M12 14.5v2.5" />,
  line: <path d="M7.5 9.5V7.5a4.5 4.5 0 0 1 9 0v2" />,
});

export const MailIcon = createIcon("mail", {
  fill: <rect x="2" y="4" width="20" height="16" rx="4.5" />,
  cut: <path d="M6.5 9l4.2 2.8a2.3 2.3 0 0 0 2.6 0L17.5 9" />,
});

export const MicIcon = createIcon("mic", {
  fill: <rect x="8" y="2" width="8" height="13" rx="4" />,
  line: <path d="M5 11a7 7 0 0 0 14 0M12 18v3.5" />,
});

export const WaveformIcon = createIcon("waveform", { line: <path d="M3 10.5v3M7.5 7v10M12 3.5v17M16.5 7v10M21 10.5v3" /> });

export const AtIcon = createIcon("at", {
  line: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M16 8v5.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1" />
    </>
  ),
});

export const PaletteIcon = createIcon("palette", {
  fill: (
    <path d="M12 22A10 10 0 1 1 22 12c0 2.4-2 3.9-4.2 3.9h-1.7c-1.3 0-2.1 1.4-1.4 2.5l.3.5c.9 1.4-.3 3.1-3 3.1z" />
  ),
  cut: (
    <>
      <Hole d={circle(7.5, 12, 1.4)} />
      <Hole d={circle(9, 7.5, 1.4)} />
      <Hole d={circle(14.5, 7.5, 1.4)} />
    </>
  ),
});

export const ChartIcon = createIcon("chart", {
  fill: <rect x="2.5" y="2.5" width="19" height="19" rx="5" />,
  cut: <path d="M8 16.5v-4M12 16.5v-9M16 16.5v-6" />,
});

export const ServerIcon = createIcon("server", {
  fill: (
    <>
      <rect x="2.5" y="3" width="19" height="8" rx="3" />
      <rect x="2.5" y="13" width="19" height="8" rx="3" />
    </>
  ),
  cut: (
    <>
      <path d="M6.5 7h5M6.5 17h5" />
      <Hole d={circle(17, 7, 1.25)} />
      <Hole d={circle(17, 17, 1.25)} />
    </>
  ),
});

export const GridIcon = createIcon("grid", {
  fill: (
    <>
      <rect x="13" y="2.5" width="8.5" height="8.5" rx="2.75" />
      <rect x="2.5" y="13" width="8.5" height="8.5" rx="2.75" />
    </>
  ),
  solid: (
    <>
      <rect x="2.5" y="2.5" width="8.5" height="8.5" rx="2.75" />
      <rect x="13" y="13" width="8.5" height="8.5" rx="2.75" />
    </>
  ),
});

/** Two lines, the top one longer: opens the mobile app's drawer (ChatGPT's menu button). */
export const MenuIcon = createIcon("menu", {
  line: (
    <>
      <path d="M4 9h16" />
      <path d="M4 15h10" />
    </>
  ),
});

/** An arrow pointing left: back to where you came from. */
export const ArrowLeftIcon = createIcon("arrow-left", {
  line: (
    <>
      <path d="M19 12H5" />
      <path d="m12 19-7-7 7-7" />
    </>
  ),
});

/** Two speech bubbles, one behind the other: the discussions. */
export const ChatsIcon = createIcon("chats", {
  fill: <path d="M3 5.5A2.5 2.5 0 0 1 5.5 3h7A2.5 2.5 0 0 1 15 5.5v4a2.5 2.5 0 0 1-2.5 2.5H8l-3.5 3v-3A2.5 2.5 0 0 1 3 9.5z" />,
  line: <path d="M18 9h.5A2.5 2.5 0 0 1 21 11.5v4a2.5 2.5 0 0 1-2.5 2.5V21L15 18h-3.5A2.5 2.5 0 0 1 9 15.5V15" />,
});

export const PanelLeftIcon = createIcon("panel-left", {
  fill: <rect x="2" y="3" width="20" height="18" rx="4.5" />,
  cut: <path d="M9 3v18" />,
});

/** The pane on the right: shows or hides an item's properties. */
export const PanelRightIcon = createIcon("panel-right", {
  fill: <rect x="2" y="3" width="20" height="18" rx="4.5" />,
  cut: <path d="M15 3v18" />,
});

/** A paper clip: attach a file. */
export const PaperclipIcon = createIcon("paperclip", {
  line: <path d="m16 6-8.4 8.6a2 2 0 0 0 2.8 2.8l8.5-8.6a4 4 0 0 0-5.7-5.6l-8.4 8.6a6 6 0 0 0 8.5 8.4L21 13" />,
});

/** Two panes side by side: split view, opening beside. */
export const SplitIcon = createIcon("split", {
  fill: <rect x="2" y="3" width="20" height="18" rx="4.5" />,
  cut: <path d="M12 3v18" />,
});

export const SettingsIcon = createIcon("settings", {
  fill: <path d={gear} />,
  cut: <Hole d={circle(12, 12, 3.25)} />,
});

export const SlidersIcon = createIcon("sliders", {
  fill: (
    <>
      <circle cx="15" cy="7" r="3" />
      <circle cx="10" cy="17" r="3" />
    </>
  ),
  line: <path d="M3 7h9.5M17.5 7H21M3 17h4.5M12.5 17H21" />,
});

// — People & agents

export const SmartphoneIcon = createIcon("smartphone", {
  fill: <rect x="5.5" y="2" width="13" height="20" rx="3.5" />,
  cut: <path d="M10.5 18.5h3" />,
});

export const TabletIcon = createIcon("tablet", {
  fill: <rect x="3.5" y="2" width="17" height="20" rx="3" />,
  cut: <path d="M10.5 18.5h3" />,
});

export const CameraIcon = createIcon("camera", {
  fill: (
    <path d="M9.2 3.5h5.6c.9 0 1.6.5 2 1.3l.6 1.2h1.1c2 0 3.5 1.6 3.5 3.5v7.5c0 2-1.6 3.5-3.5 3.5H5.5C3.6 20.5 2 19 2 17V9.5C2 7.6 3.6 6 5.5 6h1.1l.6-1.2c.4-.8 1.1-1.3 2-1.3z" />
  ),
  cut: <circle cx="12" cy="13" r="4.25" strokeWidth={2} />,
  solid: <circle cx="12" cy="13" r="2.25" />,
});

export const UserIcon = createIcon("user", {
  fill: <path d="M4 20.5c0-4.3 3.6-7 8-7s8 2.7 8 7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" />,
  solid: <circle cx="12" cy="7.5" r="4.5" />,
});

const person = (
  <>
    <circle cx="9" cy="7.5" r="4" />
    <path d="M2 20c0-3.8 3.1-6.5 7-6.5s7 2.7 7 6.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" />
  </>
);

export const UsersIcon = createIcon("users", {
  fill: (
    <>
      <circle cx="16.5" cy="7.5" r="3.5" />
      <path d="M12.5 14.2c1-.5 2.2-.7 3.5-.7 3.4 0 6 2.4 6 5.8a1 1 0 0 1-1 1.2h-9z" />
    </>
  ),
  cut: <g strokeWidth={3}>{person}</g>,
  solid: person,
});

/** Nobody: the two people of UsersIcon, crossed out (access removed from everyone). */
export const UsersSlashIcon = createIcon("users-slash", {
  fill: (
    <>
      <circle cx="16.5" cy="7.5" r="3.5" />
      <path d="M12.5 14.2c1-.5 2.2-.7 3.5-.7 3.4 0 6 2.4 6 5.8a1 1 0 0 1-1 1.2h-9z" />
      {person}
    </>
  ),
  cut: <path d="M3 3l18 18" strokeWidth={4.5} />,
  line: <path d="M3 3l18 18" />,
});

export const InfoIcon = createIcon("info", {
  fill: <circle cx="12" cy="12" r="10" />,
  cut: (
    <>
      <path d="M12 11v5.5" />
      <Hole d={circle(12, 7.7, 1.1)} />
    </>
  ),
});

export const UserPlusIcon = createIcon("user-plus", {
  fill: <path d="M2 20c0-3.8 3.1-6.5 7-6.5s7 2.7 7 6.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" />,
  solid: <circle cx="9" cy="7.5" r="4" />,
  line: <path d="M19 8v6M16 11h6" />,
});

/** Not allowed: a disc crossed by a hollow bar. */
export const BanIcon = createIcon("ban", {
  fill: <circle cx="12" cy="12" r="10" />,
  cut: <path d="M6.5 6.5l11 11" />,
});

export const BuildingIcon = createIcon("building", {
  fill: <path d="M6.5 3h11A2.5 2.5 0 0 1 20 5.5V21H4V5.5A2.5 2.5 0 0 1 6.5 3z" />,
  cut: <path d="M8.5 7.5h1.5m4 0h1.5m-7 4h1.5m4 0h1.5M10.5 21v-3.5h3V21" />,
});

export const BotIcon = createIcon("bot", {
  fill: <rect x="3.5" y="7" width="17" height="14" rx="5" />,
  cut: <path d="M9 12.5v2M15 12.5v2" strokeWidth={2} />,
  solid: <Dot cx={12} cy={3.5} r={1.5} />,
  line: <path d="M12 5v2M1.5 12.5v3.5M22.5 12.5v3.5" />,
});

export const BrainIcon = createIcon("brain", {
  fill: (
    <>
      <path d="M12 5.5A3 3 0 0 0 6.5 4.2 3 3 0 0 0 4.3 8.3a3.5 3.5 0 0 0-.1 6 3.2 3.2 0 0 0 3 5.2A2.8 2.8 0 0 0 12 20z" />
      <path d="M12 5.5a3 3 0 0 1 5.5-1.3 3 3 0 0 1 2.2 4.1 3.5 3.5 0 0 1 .1 6 3.2 3.2 0 0 1-3 5.2A2.8 2.8 0 0 1 12 20z" />
    </>
  ),
  cut: (
    <path
      d="M12 5v15.5M5 9c.9.6 2 .8 3.2.6M19 9c-.9.6-2 .8-3.2.6M5 14.3c1-.6 2.2-.7 3.3-.3M19 14.3c-1-.6-2.2-.7-3.3-.3"
      strokeWidth={1.5}
    />
  ),
});

/** A speedometer: how hard a model thinks. */
export const GaugeIcon = createIcon("gauge", {
  fill: <path d="M3 15.5a9 9 0 0 1 18 0 3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 3 15.5z" />,
  cut: <path d="M12 15.5l3.5-4.5" strokeWidth={2} />,
  solid: <Dot cx={12} cy={15.5} r={1.75} />,
});

/** A lightning bolt: a fast mode. */
export const FlashIcon = createIcon("flash", {
  fill: <path d="M13.5 2.5 5 13.5h6l-1.5 8 8.5-11h-6z" />,
});

export const SparklesIcon = createIcon("sparkles", {
  fill: <path d="M10 4.5c.5 4.6 3.4 7.5 8 8-4.6.5-7.5 3.4-8 8-.5-4.6-3.4-7.5-8-8 4.6-.5 7.5-3.4 8-8z" />,
  solid: (
    <>
      <path d="M18.5 2c.25 1.6 1 2.35 2.5 2.5-1.5.25-2.25 1-2.5 2.5-.25-1.5-1-2.25-2.5-2.5 1.5-.15 2.25-.9 2.5-2.5z" />
    </>
  ),
});

// — Alerts

export const WarningIcon = createIcon("warning", {
  fill: <path d={triangle} />,
  cut: (
    <>
      <path d="M12 9.5v4" />
      <Hole d={circle(12, 16.8, 1.1)} />
    </>
  ),
});

export const ShieldCheckIcon = createIcon("shield-check", {
  fill: (
    <path d="M12 22c-5.3-1.9-8.5-5.6-8.5-11V5.7c0-.7.5-1.3 1.1-1.5l6.7-2a2.2 2.2 0 0 1 1.4 0l6.7 2c.6.2 1.1.8 1.1 1.5V11c0 5.4-3.2 9.1-8.5 11z" />
  ),
  cut: <path d="M8.5 12.2l2.3 2.3 4.7-4.7" />,
});

export const ShieldAlertIcon = createIcon("shield-alert", {
  fill: (
    <path d="M12 22c-5.3-1.9-8.5-5.6-8.5-11V5.7c0-.7.5-1.3 1.1-1.5l6.7-2a2.2 2.2 0 0 1 1.4 0l6.7 2c.6.2 1.1.8 1.1 1.5V11c0 5.4-3.2 9.1-8.5 11z" />
  ),
  cut: (
    <>
      <path d="M12 7.5v5" />
      <Hole d={circle(12, 15.8, 1.1)} />
    </>
  ),
});

// — Text formatting (the document editor's toolbar): letters and lines, so they stay strokes.

export const BoldIcon = createIcon("bold", { line: <path d="M7 4.5h6a3.75 3.75 0 0 1 0 7.5H7zM7 12h7a3.75 3.75 0 0 1 0 7.5H7z" strokeWidth={2.5} /> });

export const ItalicIcon = createIcon("italic", { line: <path d="M10 4.5h8M6 19.5h8M14.5 4.5l-5 15" /> });

export const UnderlineIcon = createIcon("underline", { line: <path d="M7 4v6.5a5 5 0 0 0 10 0V4M5 20h14" /> });

export const StrikeIcon = createIcon("strike", { line: <path d="M4 12h16M16.5 7.5C16 5.6 14.3 4.5 12 4.5c-2.5 0-4.5 1.3-4.5 3.4 0 1.3.8 2.3 2.5 3M7.5 16.5c.5 1.9 2.2 3 4.5 3 2.6 0 4.5-1.3 4.5-3.4 0-.9-.3-1.6-.9-2.1" /> });

export const ListIcon = createIcon("list", {
  solid: (
    <>
      <circle cx="4.5" cy="6" r="1.5" />
      <circle cx="4.5" cy="12" r="1.5" />
      <circle cx="4.5" cy="18" r="1.5" />
    </>
  ),
  line: <path d="M9 6h11M9 12h11M9 18h11" />,
});

export const ListOrderedIcon = createIcon("list-ordered", { line: <path d="M10 6h10M10 12h10M10 18h10M4 4.5h1.5V9M4 9h3M4 14.5c.3-.6.9-1 1.6-1 .8 0 1.4.5 1.4 1.2 0 1.3-3 2-3 3.8h3" /> });

export const QuoteIcon = createIcon("quote", { line: <path d="M4 5v14M9 7h11M9 12h11M9 17h7" /> });

export const TextIcon = createIcon("text", { line: <path d="M5 6.5V5h14v1.5M12 5v14M9.5 19h5" /> });

export const Heading1Icon = createIcon("heading-1", { line: <path d="M4 6v12M12 6v12M4 12h8M17 10.5l2.5-1.5v9" /> });

export const Heading2Icon = createIcon("heading-2", { line: <path d="M4 6v12M12 6v12M4 12h8M16.5 11a2.25 2.25 0 0 1 4.5.3c0 1.7-4.5 3.4-4.5 6.7H21" /> });

export const Heading3Icon = createIcon("heading-3", { line: <path d="M4 6v12M12 6v12M4 12h8M16.5 9.5h4l-2.25 3a2.4 2.4 0 1 1-2 3.7" /> });

export const ListTodoIcon = createIcon("list-todo", {
  fill: (
    <>
      <rect x="3" y="4" width="6" height="6" rx="1.5" />
      <rect x="3" y="14" width="6" height="6" rx="1.5" />
    </>
  ),
  line: <path d="M13 7h8M13 17h8M4.5 7l1.2 1.2L8 5.8" />,
});

export const ToggleListIcon = createIcon("toggle-list", { line: <path d="M4 5.5l3 2.5-3 2.5M11 8h10M11 13h10M11 18h7" /> });

export const CodeBlockIcon = createIcon("code-block", {
  fill: <rect x="3" y="3" width="18" height="18" rx="4.5" />,
  cut: <path d="M10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5" />,
});

export const TableIcon = createIcon("table", {
  fill: <rect x="3" y="4" width="18" height="16" rx="4" />,
  cut: <path d="M3 9.5h18M3 14.5h18M10 9.5V20" />,
});

export const CalloutIcon = createIcon("callout", {
  fill: <rect x="3" y="4" width="18" height="16" rx="4" />,
  cut: <path d="M8 10h8M8 14h5" />,
});

export const DividerIcon = createIcon("divider", { line: <path d="M3 12h18M7 7.5h10M7 16.5h10" strokeOpacity={0.4} /> });

export const GripIcon = createIcon("grip", {
  solid: (
    <>
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </>
  ),
});

export const HighlighterIcon = createIcon("highlighter", { line: <path d="M9 11l-5 5v3h6l5-5M14 6l4 4-6.5 6.5-4-4zM16 4l4 4" /> });

export const AlignLeftIcon = createIcon("align-left", { line: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" /> });

export const AlignCenterIcon = createIcon("align-center", { line: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" /> });

export const AlignRightIcon = createIcon("align-right", { line: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" /> });

export const ArrowDownIcon = createIcon("arrow-down", { line: <path d="M12 4.5v15M6 13.5l6 6 6-6" /> });

export const InlineCodeIcon = createIcon("inline-code", { line: <path d="M9 7l-5 5 5 5M15 7l5 5-5 5" /> });
