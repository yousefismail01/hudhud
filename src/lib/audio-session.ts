/**
 * Whether the recitation holds the audio session (lib/ayah-player: from Play until Stop, paused included). While
 * it does, the session is the recitation's own (heard with the ringer off, not mixing), so an interface sound
 * played through it would be heard on a silenced phone and would interrupt another app's audio: ui/sound.ts asks
 * here and stays silent. Its own small module so the sounds never load the player.
 */
let held = false;

export const holdSession = (value: boolean): void => {
  held = value;
};

export const sessionHeld = (): boolean => held;
