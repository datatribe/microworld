# resources/

Static assets served by the simulation server at `http://localhost:8000/resources/*`.

The HTTP handler in `micro_world.ts` (`serveStaticAsset`) resolves any
`/resources/<path>` request to a file under this directory, rejecting path
traversal (`..`) and serving known audio content types.

## audio/

Sound samples for event cues live in `audio/`. The client (`micro_world.html`)
maps each simulation event type to one file via the `EVENT_SOUNDS` table and,
once a sample exists, plays it through a lazily-created `AudioContext`.

**Naming convention** — the file an event type expects, relative to this folder:

| Event type           | File (under `audio/`)        |
| -------------------- | ---------------------------- |
| `food_eaten`         | `food_eaten.mp3`             |
| `material_picked_up` | `material_picked_up.mp3`     |
| `producer_spawned`   | `producer_spawned.mp3`       |
| `producer_explosion` | `producer_explosion.mp3`     |
| `agent_sighting`     | `agent_sighting.mp3`         |
| `agent_mate`         | `agent_mate.mp3`             |
| `agent_dies`         | `agent_dies.mp3`             |
| `food_produced`      | `food_appears.mp3`           |

Supported formats: `mp3`, `wav`, `ogg`, `flac`, `m4a` (see
`STATIC_CONTENT_TYPES` in `micro_world.ts`).

## Wiring a real sample in

Samples are not yet acquired. Until one exists at the path above,
`playEventSound()` in `micro_world.html` logs the cue to the console as a
stand-in. To activate a sound:

1. Drop the file at `resources/audio/<name>.mp3`.
2. In `playEventSound()`, replace the `console.log(...)` stub body with a
   `BufferSourceNode` (or `HTMLAudioElement`) that loads
   `${SOUND_ASSET_BASE}${EVENT_SOUNDS[type].file}` and plays it on the
   already-resumed `audioContext`.
