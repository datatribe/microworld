# Micro World

Micro World is a small agent-based simulation written in TypeScript. It runs a
world simulation in Deno and displays the live state in a browser canvas.
<img width="1366" height="815" alt="image" src="https://github.com/user-attachments/assets/41b8d2ac-3ed7-4499-8ec7-2ff9dfda998b" />


## Requirements

* [Deno](https://deno.com/) installed and available on `PATH`
* A modern browser

## Run

From Git Bash, run the launcher from the project directory:

``` bash
./run_micro_world.sh
```

Or start the server directly:

``` bash
deno run --allow-net --allow-read micro_world.ts
```

Open [http://localhost:8000](http://localhost:8000) in your browser. The
simulation server prints this address when it starts. Keep the terminal running
while using the page; press `Ctrl+C` there to stop the server.

The server uses port `8000` by default. Change `WEB_SERVER_PORT` near the top of
`micro_world.ts` to use another port.

## Browser controls and display

* The canvas shows the world grid in an isometric view, scales to fit within
  95% of the window, and animates agents as they move between cells.
* Agent circles show remaining energy with a clockwise-clearing fill.
* A red heart above the circle marks agents ready to reproduce; hearts disappear
  when the population reaches its breeding cap.
* The header shows the current turn. Three canvas graphs track population,
  producer count, and agents currently ready to mate over the last 240 turns.
  Each graph displays its current, minimum, and maximum values.
* The legend maps agent energy and world entities to their colored markers.
* Select **Reset** to start a new randomly populated world. This also works
after the current population has died out.
* Each new world starts with at least 2 agents.

## Simulation rules

* Agents start with 10 energy. They gain 5 energy and 1 experience when they
collect food; energy is capped at 10.
* When resources are stacked on one cell, only the top resource can be collected
  from that cell per turn.
* Agents with 5 or less energy prioritize visible food. Agents can see resources
within 10 cells horizontally and vertically.
* Full-energy agents share sightings of visible food. Hungry agents can pursue
those reports; reports are removed when the food is collected.
* Agents lose 1 energy for every 30 moves.
* Agents with more than 5 energy and more than 6 experience can seek a nearby
reproduction partner. Partners must occupy the same cell to reproduce.
Reproduction becomes less likely as the population approaches 400 and stops
at that target.
* Every second food experience, an agent produces material resources. The amount
increases with experience: at least 1, plus 1 for every 5 experience.
* Collecting 2 materials builds a producer. A producer creates food every 30
turns for up to 4 production cycles.
* Touching or stacked producers overheat: both are removed after 10 turns, with
a five-frame explosion displayed between them.
* Dead-agent markers fade over 100 turns and then disappear.
* The simulation pauses when no living agents remain or every grid cell has an
indicator; reset starts another run.

## Tuning

Simulation settings are global constants at the top of `micro_world.ts`.
These include energy and experience values, sight range, reproduction settings,
resource and producer rates, initial world dimensions and population limits,
agent circle size, simulation tick interval, and server port.

## About This Project
I used the free tokens available via github to vibe-code this over a couple of days.  It started small with fairly dumb agents that just roamed and happened upon food.  Gradually the rules for behavior and the world were developed, reaching the pincale of cooperating agents.  This is laying the ground work for future efforts with small, cooperative agents that are given a defined problem space and set of rules to follow to further explore cooperative processing of tasks.

## License

This project is released under a custom [Free / No-Commercial-Use license](./LICENSE): it is free for personal, educational, and entertainment use, but may not be sold or distributed for a fee. See LICENSE for full terms, including an "for entertainment purposes only" notice and an indemnity for the author.
