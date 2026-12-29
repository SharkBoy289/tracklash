const PATHS = {
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  play: "M8 5.5v13l10.5-6.5z",
  stop: "M7 7h10v10H7z",
  computer: "M5 5.5h14v10H5zM2.5 19h19",
  phone: "M7.5 3h9v18h-9zM11 18h2",
  tv: "M3 5h18v11.5H3zM8.5 20h7",
  console: "M7.5 7.5h9a5 5 0 0 1 5 5c0 5-3.5 5.5-5 2.5h-9c-1.5 3-5 2.5-5-2.5a5 5 0 0 1 5-5zM7.5 10v3M6 11.5h3M16 11.5h.01",
  speaker: "M6.5 3h11v18h-11zM12 10.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 6.5h.01",
} as const;
const FILLED = new Set<string>(["play", "stop"]);

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill={FILLED.has(name) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Spotify's own names for kinds of devices. Anything it doesn't name is most likely a speaker. */
const DEVICES: Record<string, keyof typeof PATHS> = {
  Computer: "computer", Smartphone: "phone", Tablet: "phone", TV: "tv", CastVideo: "tv", STB: "tv", GameConsole: "console",
};
export const DeviceIcon = ({ type }: { type?: string }) => <Icon name={DEVICES[type ?? ""] ?? "speaker"} />;
