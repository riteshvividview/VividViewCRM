import { GameScreen } from "@/components/game/game-screen";

// Access (only people the game is switched on for) is checked by the dashboard layout.
export default function DrawGuessPage() {
  return <GameScreen />;
}
