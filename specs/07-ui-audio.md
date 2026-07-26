# 07: UI, audio, and presentation

## HUD (DOM overlay, not in-canvas; crisp at any resolution)

- Bottom left: circular minimap (specs/02) with heat stars above it.
- Top right: money with count-up tick animation; below it health and armor bars; weapon name + ammo when armed.
- Top left: mission objective text; timers center-top when active.
- Bottom center: subtitles (speaker name in accent color). Contextual "E: Enter Taxi" style prompts near crosshair. First-minute control hints that fade permanently once used.
- Style: warm sunset accent `#FF8C42`, dark translucent panels (rgba(12,12,16,0.72)), 8 px radius, `Inter` or system-ui, generous letter-spacing on headers. Everything readable over a bright sky.

## Menus

- **Title**: game logo (styled text is fine), New Game, Continue (if save exists), Settings. Sunset gradient + slow city silhouette parallax.
- **Pause** (Esc): Resume, Save, Load, Settings, Quit to title. Game world frozen and blurred behind.
- **Settings**: music volume, SFX volume, mouse sensitivity, invert Y, quality (high/low), aim assist toggle. Persist in localStorage separate from saves.
- Full keyboard + mouse navigation; no dead-end screens.

## Screen effects (`ui/screenFx.ts`)

Damage vignette pulse; low-HP heartbeat vignette; grayscale wipe + big text for WASTED/BUSTED; letterbox bars for dialog; white flash on explosion nearby; fade-through-black on respawn and save/load.

## Audio (Web Audio, all synthesized: zero audio asset files required)

- Graph: master -> `music` and `sfx` buses (settings volumes). Simple linear distance attenuation + stereo pan for positional SFX; doppler on sirens (pitch by relative radial velocity).
- **Engine**: per-vehicle voice: 2 detuned saw oscillators + filtered noise through a lowpass; pitch and filter track a speed-based RPM proxy with a fake 4-gear sawtooth so revs rise and drop. Idle wobble at rest. Player car always audible; nearest 6 traffic cars quieter.
- **Driving SFX**: tire skid (filtered noise gated by lateral slip), crash impacts (thump + noise burst scaled by impulse), horn per archetype (detuned square chord, bus is deeper).
- **World**: ambient bed per district (filtered brown noise + sparse random events: distant horn downtown, gulls at beach, clanks in port), ped chatter blips near idle pairs, footsteps by surface.
- **Combat/police**: gunshot (noise burst + sine thump), ricochet ping, siren (two-tone LFO square, doppler), arrest sting.
- **Mission stingers**: success arpeggio (major), fail sting (minor second), star-gained blip, bridge-unlock fanfare.

## Radio

- R cycles stations while driving; toast shows station name.
- Stations from `/public/radio/<station-name>/*.mp3`: any folders the player drops in become stations (scanned via `import.meta.glob`), shuffled, resume position per station. Ship no music files.
- **SunFM fallback** so radio is never empty: a generated synthwave loop (Web Audio sequencer: bass line, pad chords, hat noise, ~8 bars at 96 bpm, seeded variations) plus an occasional synthesized DJ-style jingle chime. Original composition only.

## Loading and errors

- Boot screen with progress (chunk queue fraction) until `WORLD_READY`, then fade in.
- If WebGL or WASM init fails, show a friendly full-screen message naming the requirement instead of a blank page.
