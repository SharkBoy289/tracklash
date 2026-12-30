/**
 * What the host "says", shown as captions on the TV. No voice.
 * Rules: tease the songs and the situation, never a person. Safe for family games. Short enough for one line on a TV.
 */
export const lines = {
  prompt: [
    "Think fast. Then think worse.",
    "There are no wrong answers. There will be wrong answers.",
    "Go with your gut. Your gut has terrible taste, and that's fine.",
    "Somewhere out there is the perfect song. Good luck.",
    "First idea, best idea. Second idea, actual idea.",
    "Remember: everyone will hear this out loud.",
    "Trust yourself. Nobody else is going to.",
    "Take your time. Not that much time.",
  ],
  final: [
    "Final round. Triple points. No pressure, except all of it.",
    "This is the one that counts. Three times.",
    "Last song of the night. Make it a problem for everybody.",
    "Anyone can still win this. That's not kindness, that's math.",
  ],
  listen: [
    "Let's hear it.",
    "Somebody in this room chose this on purpose.",
    "Volume up. Judgement on.",
    "Watch everyone's face. One of them knows.",
    "Bold. Let's see if it was wise.",
    "Listen closely. Or loudly.",
    "A real song, picked by a real person, for a real reason. Probably.",
    "No talking. Fine, some talking.",
    "Act surprised, even if it's yours.",
    "And now, evidence.",
  ],
  reveal: [
    "And the room has spoken.",
    "The votes are in, and so are the feelings.",
    "Every vote has a name on it. That's the fun part.",
    "Democracy, but with a beat.",
    "Remember who voted for you. Remember who didn't.",
    "Numbers don't lie. Friends sometimes do.",
  ],
  guesses: [
    "Some of you know this person far too well.",
    "Good ears. Or a very good guess.",
    "Suspicion, confirmed. For some.",
    "Now you know something new about your friend.",
  ],
  sweep: [
    "Every single vote. Frame it.",
    "Nobody else needed to show up.",
    "Total agreement. It may never happen again.",
    "That wasn't a round. That was a concert.",
  ],
  silence: [
    "Zero votes. The song did nothing wrong.",
    "No votes, but it had heart.",
    "Ahead of its time. By a lot.",
    "Somebody's favorite song. Not anybody's here, tonight.",
  ],
  scores: [
    "Here's where everyone stands. Some of you may want to sit.",
    "Plenty of game left. Plenty of songs, too.",
    "The scoreboard has no opinions. It just knows.",
    "If you're behind, that's called a storyline.",
  ],
  winner: [
    "Gets to pick the music on the ride home.",
    "Excellent taste, or excellent luck. Both count.",
    "Please hold your applause. No, actually, don't.",
    "Hand over the speaker. It's only fair.",
  ],
} as const satisfies Record<string, readonly string[]>;

export type Moment = keyof typeof lines;

/** Steps through a moment's lines in order from a starting point that depends on the room, so none repeats early. */
export function lineFor(moment: Moment, room: string, step: number): string {
  let start = 0;
  for (const c of room) start = start * 26 + c.charCodeAt(0);
  const pool = lines[moment];
  return pool[(start + step) % pool.length]!;
}
