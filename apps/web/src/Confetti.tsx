/** Drawn with CSS only. Fixed positions, so it looks the same every time and needs no randomness while rendering. */
export function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 48 }, (_, i) => (
        <i key={i} className={`c${i % 8}`} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${((i * 53) % 30) / 10}s`, animationDuration: `${3 + ((i * 29) % 20) / 10}s` }} />
      ))}
    </div>
  );
}
