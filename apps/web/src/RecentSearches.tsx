import { matchingSearches } from "./remember.ts";

export function RecentSearches({ searches, typed, onPick, onClear }: { searches: string[]; typed: string; onPick: (text: string) => void; onClear: () => void }) {
  const shown = matchingSearches(searches, typed);
  if (!shown.length) return null;
  return (
    <div className="recent" role="group" aria-label="Recent searches">
      {!typed && <p>Recent searches <button className="clear" onClick={onClear}>Clear</button></p>}
      {shown.map((s) => <button key={s} className="quiet" onClick={() => onPick(s)}>{s}</button>)}
    </div>
  );
}
