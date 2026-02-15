# Showdown! Duel and Standoff System

A Foundry VTT module for cinematic spaghetti western duels. PC vs NPC standoffs with tension building, opposed draw rolls, auto-crit damage, and dramatic audio/visual flair.

Designed for Foundry VTT v13+.

## Installation

1. Copy the `showdown-duel-system` folder into your Foundry VTT `Data/modules/` directory
2. Add the required sound files (see below)
3. Launch Foundry VTT and enable the module in your world settings

## How It Works

1. Create a combat encounter with exactly 1 PC token and 1 NPC token
2. The module asks if you want to start a Showdown
3. Three phases play out:
   - **Staredown**: Both sides choose Hold (build Nerve bonus) or Draw (trigger the draw). Nerve checks escalate each round.
   - **The Draw**: Opposed rolls determine who shoots first. Higher Nerve = bigger bonus.
   - **The Shot**: Auto-critical hits with tiered bonus damage from the draw roll. First shooter fires before the opponent can react.

The GM controls the NPC's decisions. The player cannot see the NPC's Nerve meter. Other players are spectators.

## Required Sound Files

Place these `.ogg` files in the `sounds/` folder:

| Filename | What It Is | Duration |
|----------|-----------|----------|
| `clock-tick.ogg` | Clock/metronome tick | Less than 1 second |
| `tension-loop.ogg` | Suspenseful looping music | 15-30 seconds |
| `sting-draw.ogg` | Sharp dramatic hit for the DRAW moment | 1-2 seconds |
| `gunshot.ogg` | Single revolver shot | About 1 second |
| `ricochet.ogg` | Bullet ricochet for misses | About 1 second |
| `whistle.ogg` | Morricone-style western whistle | 3-5 seconds |
| `flinch.ogg` | Tense sting when someone flinches | 1-2 seconds |

The module works without sounds (disable audio in settings), but they add a lot to the experience.

### Where to find sounds (free)

- freesound.org (CC0 / Creative Commons)
- pixabay.com/sound-effects (royalty-free)
- mixkit.co/free-sound-effects

### Converting to .ogg

```bash
ffmpeg -i input.mp3 -c:a libvorbis -q:a 6 output.ogg
```

## Settings

All configurable in the module settings:

- **Max Tension Rounds** (default 5) — rounds before forced draw
- **Nerve DC Base** (default 10) — starting DC for nerve checks
- **Nerve DC Increment** (default 2) — DC increase per round
- **Nerve Bonus Per Round** (default 2) — bonus gained per Hold
- **Draw Advantage Threshold** (default 5) — draw gap for advantage on shot
- **Auto-Crit** (default on) — all hits are automatic crits
- **Draw Bonus Tiers** (18/20/25) — draw roll thresholds for +1d4/+1d6/+1d8
- **Base Weapon Damage** (default 1d10) — fallback damage dice
- **Enable Audio** — per-client toggle
- **Enable Canvas Zoom** — per-client toggle
- **Enable Letterbox** — per-client toggle

## Font

The module loads "Rye" and "Special Elite" from Google Fonts. If your server has no internet access, download these fonts and update the CSS to use local `@font-face` declarations instead of the `@import`.

## License

Do whatever you want with this. Go roll some dice.
