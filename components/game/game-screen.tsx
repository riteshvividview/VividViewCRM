"use client";

import { useGameOn } from "@/lib/game/off";
import { DrawGuess } from "./draw-guess";
import { GameGuard } from "./game-guard";

/** The game page. Switched off: the game is gone at once, also in the middle of a round. */
export function GameScreen() {
  return useGameOn() ? <GameGuard><DrawGuess /></GameGuard> : null;
}
