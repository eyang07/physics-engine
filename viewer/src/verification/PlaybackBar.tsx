import { useEffect, useState } from "react";
import type { PlaybackClock } from "./playback";

interface PlaybackBarProps {
  clock: PlaybackClock;
}

export function PlaybackBar({ clock }: PlaybackBarProps): JSX.Element {
  const [phase, setPhase] = useState(clock.currentPhase);
  const [playing, setPlaying] = useState(clock.playing);

  useEffect(() => {
    const unsub = clock.subscribe((p) => {
      setPhase(p);
      setPlaying(clock.playing);
    });
    setPlaying(clock.playing);
    return unsub;
  }, [clock]);

  function handleScrub(e: React.ChangeEvent<HTMLInputElement>) {
    clock.pause();
    clock.setPhase(Number(e.target.value));
  }

  function handleToggle() {
    clock.toggle();
    setPlaying(clock.playing);
  }

  return (
    <div className="v-playback-bar">
      <button
        className="v-playback-bar__btn"
        type="button"
        onClick={handleToggle}
        aria-label={playing ? "Pause" : "Play"}
      >
        {playing ? "⏸" : "▶"}
      </button>
      <input
        className="v-playback-bar__scrubber"
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={phase}
        onChange={handleScrub}
        aria-label="Playback position"
      />
    </div>
  );
}
