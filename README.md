# 🐈‍⬛ Ninja Cat: Tree Climber

An endless vertical climbing game built with vanilla HTML/CSS/JS canvas — no
frameworks, no build step, no assets (all graphics are drawn procedurally and
all sound is generated with WebAudio).

## Run it

Open `index.html` directly in a browser, or serve the folder:

```sh
python3 -m http.server 8000
# then visit http://localhost:8000
```

## How to play

| Input | Action |
|---|---|
| **Hold** (mouse / touch / Space / ↑ / W) | Run up the tree |
| **Tap** (release in under 200 ms) | Leap to the other tree |
| Stand still too long | You start **slipping** — fall off-screen and the run ends |
| `P` | Pause |
| `M` | Mute |
| `R` | Retry after a game over |

Climb as high as you can. The score is your altitude in meters (plus bonuses).

## Mechanics

- **Traps** on the trunks end the run on contact: thorn branches 🌵, snakes 🐍,
  and beehives 🐝. Generation guarantees one tree is always passable
  (opposite-side traps are never within one jump's clearance of each other).
- **Power-ups**: 🛡️ shield (absorbs one trap hit), 🍃 catnip (4.5 s speed burst,
  immune to slipping), 🐟 golden fish (+25 m bonus).
- **Difficulty ramps with altitude**: traps spawn closer together, climb speed
  rises, the slip grace period shrinks.
- The sky shifts day → sunset → dusk → night → starfield as you climb; every
  100 m there's a wooden altitude sign.
- **Leaderboard**: local top-10 stored in `localStorage`. (An online
  leaderboard needs a small backend — see roadmap.)

## Code map

Everything lives in three files:

- `index.html` — canvas + menu/game-over overlays
- `style.css` — overlay styling
- `game.js` — the whole game; gameplay constants are the `Tunables` block at
  the top (climb speed, slip acceleration, trap density, jump height, etc.)

`window.__nc` exposes game state in the console for debugging.

## Roadmap ideas

- Online leaderboard (tiny serverless endpoint + fetch; local board already
  abstracts add/sort/render)
- More trap types (falling branches, owls that swoop between trees)
- More power-ups (magnet, double-jump feather, score multiplier)
- Daily-seed mode so everyone competes on the same trap layout
