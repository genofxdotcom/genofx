import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { VolumeHighIcon, VolumeOffIcon } from "@hugeicons/core-free-icons";
import { sfxIsEnabled, sfxSetEnabled } from "@/lib/sfx";

/** Turns the interface sounds on or off. Off until the visitor turns them on (the choice is kept in this browser). */
export const SoundToggle = () => {
  const [on, setOn] = useState<boolean>(() => sfxIsEnabled());
  const toggle = () => {
    const next = !on;
    sfxSetEnabled(next);
    setOn(next);
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={on ? "Turn interface sounds off" : "Turn interface sounds on"}
      title={on ? "Sounds on" : "Sounds off"}
      data-sfx="off"
      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-foreground/70 hover:text-foreground hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
    >
      <HugeiconsIcon icon={on ? VolumeHighIcon : VolumeOffIcon} className="h-4 w-4" />
    </button>
  );
};
