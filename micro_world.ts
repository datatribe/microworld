const MAX_ENERGY = 10;
const HUNGER_ENERGY_THRESHOLD = 5;
const FOOD_ENERGY_GAIN = 5;
const FOOD_EXPERIENCE_GAIN = 1;
const MOVES_PER_ENERGY_LOSS = 30;
const ENERGY_LOSS_PER_INTERVAL = 1;
const MAX_VISITED_CELLS = 100;
const SIGHT_RANGE = 10;
const REPRODUCTION_EXPERIENCE_THRESHOLD = 6;
const REPRODUCTION_ENERGY_COST = 2;
const REPRODUCTION_EXPERIENCE_COST = 2;
const POPULATION_BREEDING_TARGET = 400;
const MATERIALS_PER_RESOURCE = 1;
const MATERIALS_PER_MACHINE = 2;
const FOODS_PER_MATERIAL_SPAWN = 2;
const EXPERIENCE_PER_BONUS_MATERIAL = 5;
const MINIMUM_MATERIALS_PER_SPAWN = 1;
const MACHINE_FOOD_INTERVAL = 30;
const MACHINE_FOOD_PER_PRODUCTION = 1;
const MACHINE_PRODUCTION_COUNT = 5;
const INITIAL_RESOURCE_COUNT = 10;
const INITIAL_FOOD_COUNT = 5;
const INITIAL_MAX_AGENTS = 10;
const INITIAL_MAX_EXTRA_RESOURCES = 10;
const INITIAL_WORLD_WIDTH = 40;
const INITIAL_WORLD_HEIGHT = 40;
const RANDOM_FOOD_PROBABILITY = 0.5;
const SIMULATION_STEP_DELAY_MS = 100;
const WEB_SERVER_PORT = 8000;

type World = {
    agents: Agent[],
    resources: Resource[],
    machines: Machine[],
    foodMessages: FoodMessage[],
    xSize: number,
    ySize: number,
    turn: number,
}

type Resource = {
    x: number,
    y: number,
    resourceType: "food" | "material"
}

type FoodMessage = {
    x: number,
    y: number,
}

type Machine = {
    x: number,
    y: number,
    turnsUntilFood: number,
    productionsRemaining: number,
    owner: Agent,
}

type Position = {
    x: number,
    y: number,
}

function distanceBetween(first: Position, second: Position): number {
    return Math.hypot(first.x - second.x, first.y - second.y);
}

function isWithinSight(origin: Position, target: Position): boolean {
    return Math.abs(target.x - origin.x) <= SIGHT_RANGE &&
        Math.abs(target.y - origin.y) <= SIGHT_RANGE;
}

function getVisibleResources(world: World, resourceType: Resource["resourceType"], origin: Position): Resource[] {
    return world.resources.filter(resource =>
        resource.resourceType === resourceType && isWithinSight(origin, resource),
    );
}

function nearestPosition<T extends Position>(positions: T[], origin: Position): T | undefined {
    return positions.reduce<T | undefined>((nearest, candidate) =>
        !nearest || distanceBetween(candidate, origin) < distanceBetween(nearest, origin)
            ? candidate
            : nearest,
    undefined);
}

function hasFoodAt(world: World, position: Position): boolean {
    return world.resources.some(resource =>
        resource.resourceType === "food" &&
        resource.x === position.x &&
        resource.y === position.y,
    );
}

function hasPosition(positions: Position[], position: Position): boolean {
    return positions.some(candidate => candidate.x === position.x && candidate.y === position.y);
}

function randomPosition(world: Pick<World, "xSize" | "ySize">): Position {
    return {
        x: Math.floor(Math.random() * world.xSize),
        y: Math.floor(Math.random() * world.ySize),
    };
}

class Agent {
    energy: number;
    x: number;
    y: number;
    materials: number;
    experience: number;
    movementSinceEnergyCost: number;
    private exploredCells: Set<string>;
    private visitedCellHistory: string[];
    private searchTarget: { x: number; y: number } | undefined;
    private foodTarget: { x: number; y: number } | undefined;

    constructor(x: number, y: number) {
        this.energy = MAX_ENERGY;
        this.x = x;
        this.y = y;
        this.materials = 0;
        this.experience = 0;
        this.movementSinceEnergyCost = 0;
        const startingCell = this.cellKey(x, y);
        this.exploredCells = new Set([startingCell]);
        this.visitedCellHistory = [startingCell];
    }

    get readyToReproduce(): boolean {
        return this.energy > HUNGER_ENERGY_THRESHOLD &&
            this.experience > REPRODUCTION_EXPERIENCE_THRESHOLD;
    }

    decide(world: World): void {
        this.collectResources(world);
        const existingFoodTarget = this.foodTarget;
        if (existingFoodTarget && !hasFoodAt(world, existingFoodTarget)) {
            this.foodTarget = undefined;
        }

        if (this.energy <= HUNGER_ENERGY_THRESHOLD && !this.foodTarget) {
            // Ignore stale reports and follow the nearest available food.
            const availableMessages = world.foodMessages.filter(message => hasFoodAt(world, message));
            const message = nearestPosition(availableMessages, this);
            if (message) {
                this.foodTarget = { x: message.x, y: message.y };
            }
        }

        if (this.energy > HUNGER_ENERGY_THRESHOLD) {
            this.foodTarget = undefined;
        }

        if (this.energy === MAX_ENERGY) {
            // Share sightings once; reports remain valid only while the food exists.
            const visibleFood = getVisibleResources(world, "food", this);
            for (const food of visibleFood) {
                if (!hasPosition(world.foodMessages, food)) {
                    world.foodMessages.push({
                        x: food.x,
                        y: food.y,
                    });
                }
            }
        }

        const nearbyAgents = world.agents.filter(agent =>
            agent !== this && distanceBetween(agent, this) <= SIGHT_RANGE,
        );
        const availableMoves = [
            { x: this.x, y: this.y - 1 },
            { x: this.x + 1, y: this.y },
            { x: this.x, y: this.y + 1 },
            { x: this.x - 1, y: this.y },
        ].filter(move => move.x >= 0 && move.x < world.xSize && move.y >= 0 && move.y < world.ySize);
        const unexploredMoves = this.getUnexploredMoves(availableMoves);

        let nextMove: { x: number; y: number } | undefined;
        if (this.energy <= 0) {
            // agent has run out of fuel
            return;
        }
        const nearbyMate = this.readyToReproduce
            ? nearbyAgents.find(agent => agent.readyToReproduce)
            : undefined;

        // Hungry agents prioritize food over breeding or keeping distance from others.
        const visibleFood = this.energy <= HUNGER_ENERGY_THRESHOLD
            ? nearestPosition(getVisibleResources(world, "food", this), this)
            : undefined;

        const foodTarget = visibleFood ?? this.foodTarget;
        if (foodTarget) {
            const currentDistance = Math.abs(foodTarget.x - this.x) + Math.abs(foodTarget.y - this.y);
            const movesTowardFood = availableMoves.filter(move =>
                Math.abs(foodTarget.x - move.x) + Math.abs(foodTarget.y - move.y) < currentDistance,
            );
            nextMove = this.randomChoice(movesTowardFood);
        } else if (nearbyMate) {
            if (nearbyMate.x === this.x && nearbyMate.y === this.y) {
                return;
            }

            const currentDistance = distanceBetween(nearbyMate, this);
            const movesTowardMate = availableMoves.filter(move =>
                distanceBetween(nearbyMate, move) < currentDistance,
            );
            nextMove = this.randomChoice(this.getUnexploredMoves(movesTowardMate));
            if (!nextMove) {
                nextMove = this.randomChoice(unexploredMoves);
            }
        } else if (nearbyAgents.length > 0) {
            const nearestAgent = nearestPosition(nearbyAgents, this);
            if (nearestAgent) {
                const currentDistance = distanceBetween(nearestAgent, this);
                const movesAway = availableMoves.filter(move =>
                    distanceBetween(nearestAgent, move) > currentDistance,
                );
                const unexploredMovesAway = this.getUnexploredMoves(movesAway);
                nextMove = this.randomChoice(unexploredMovesAway.length > 0 ? unexploredMovesAway : unexploredMoves);
            }
        } else {
            const targetType = this.energy > HUNGER_ENERGY_THRESHOLD ? "material" : "food";
            const target = nearestPosition(getVisibleResources(world, targetType, this), this);

            if (target) {
                const currentDistance = distanceBetween(target, this);
                const movesToward = availableMoves.filter(move =>
                    distanceBetween(target, move) < currentDistance,
                );
                nextMove = this.randomChoice(this.getUnexploredMoves(movesToward));
                if (!nextMove) {
                    nextMove = this.randomChoice(unexploredMoves);
                }
            } else {
                nextMove = this.moveTowardUnexploredCell(availableMoves, world);
            }
        }

        if (!nextMove) {
            nextMove = this.leastRecentlyVisitedMove(availableMoves);
        }

        if (nextMove) {
            this.x = nextMove.x;
            this.y = nextMove.y;
            this.movementSinceEnergyCost += 1;
            if (this.movementSinceEnergyCost >= MOVES_PER_ENERGY_LOSS) {
                this.energy = Math.max(0, this.energy - ENERGY_LOSS_PER_INTERVAL);
                this.movementSinceEnergyCost -= MOVES_PER_ENERGY_LOSS;
            }
            this.rememberCurrentCell();
            this.collectResources(world);
        }
    }

    refreshSearchMemory(x: number, y: number, radius: number): void {
        this.searchTarget = undefined;
        this.visitedCellHistory = this.visitedCellHistory.filter(cell => {
            const [cellX, cellY] = cell.split(",").map(Number);
            return Math.hypot(cellX - x, cellY - y) > radius;
        });
        this.exploredCells = new Set(this.visitedCellHistory);
    }

    private rememberCurrentCell(): void {
        const cell = this.cellKey(this.x, this.y);
        this.visitedCellHistory.push(cell);
        if (this.visitedCellHistory.length > MAX_VISITED_CELLS) {
            this.visitedCellHistory.shift();
        }
        this.exploredCells = new Set(this.visitedCellHistory);
    }

    private leastRecentlyVisitedMove(moves: { x: number; y: number }[]): { x: number; y: number } | undefined {
        return moves.reduce<{ x: number; y: number } | undefined>((oldest, move) => {
            if (!oldest) {
                return move;
            }

            const moveLastVisited = this.visitedCellHistory.lastIndexOf(this.cellKey(move.x, move.y));
            const oldestLastVisited = this.visitedCellHistory.lastIndexOf(this.cellKey(oldest.x, oldest.y));
            return moveLastVisited < oldestLastVisited ? move : oldest;
        }, undefined);
    }

    private moveTowardUnexploredCell(
        availableMoves: { x: number; y: number }[],
        world: World,
    ): { x: number; y: number } | undefined {
        if (!this.searchTarget || this.exploredCells.has(this.cellKey(this.searchTarget.x, this.searchTarget.y))) {
            let nearestUnexploredCells: { x: number; y: number }[] = [];
            let nearestDistance = Infinity;

            for (let y = 0; y < world.ySize; y += 1) {
                for (let x = 0; x < world.xSize; x += 1) {
                    if (this.exploredCells.has(this.cellKey(x, y))) {
                        continue;
                    }

                    const distance = Math.abs(x - this.x) + Math.abs(y - this.y);
                    if (distance < nearestDistance) {
                        nearestDistance = distance;
                        nearestUnexploredCells = [{ x, y }];
                    } else if (distance === nearestDistance) {
                        nearestUnexploredCells.push({ x, y });
                    }
                }
            }

            this.searchTarget = this.randomChoice(nearestUnexploredCells);
        }

        const target = this.searchTarget;
        if (!target) {
            return undefined;
        }

        // Prefer unvisited steps that make Manhattan-distance progress toward the search target.
        const distanceToTarget = Math.abs(target.x - this.x) + Math.abs(target.y - this.y);
        const movesTowardTarget = this.getUnexploredMoves(availableMoves).filter(move =>
            Math.abs(target.x - move.x) + Math.abs(target.y - move.y) < distanceToTarget,
        );
        if (movesTowardTarget.length > 0) {
            return this.randomChoice(movesTowardTarget);
        }

        const unexploredMoves = this.getUnexploredMoves(availableMoves);
        if (unexploredMoves.length === 0) {
            return undefined;
        }

        const closestMoves = unexploredMoves.sort((a, b) =>
            Math.abs(target.x - a.x) + Math.abs(target.y - a.y) -
            Math.abs(target.x - b.x) - Math.abs(target.y - b.y),
        );
        return closestMoves[0];
    }

    private getUnexploredMoves(moves: { x: number; y: number }[]): { x: number; y: number }[] {
        return moves.filter(move => !this.exploredCells.has(this.cellKey(move.x, move.y)));
    }

    private cellKey(x: number, y: number): string {
        return `${x},${y}`;
    }

    private randomChoice<T>(choices: T[]): T | undefined {
        return choices.length > 0 ? choices[Math.floor(Math.random() * choices.length)] : undefined;
    }

    private collectResources(world: World): void {
        const collected = world.resources.filter(resource => resource.x === this.x && resource.y === this.y);
        world.resources = world.resources.filter(resource => resource.x !== this.x || resource.y !== this.y);

        for (const resource of collected) {
            if (resource.resourceType === "food") {
                this.energy = Math.min(MAX_ENERGY, this.energy + FOOD_ENERGY_GAIN);
                this.experience += FOOD_EXPERIENCE_GAIN;
                if (this.experience % FOODS_PER_MATERIAL_SPAWN === 0) {
                    const materialCount = MINIMUM_MATERIALS_PER_SPAWN +
                        Math.floor(this.experience / EXPERIENCE_PER_BONUS_MATERIAL);
                    for (let i = 0; i < materialCount; i += 1) {
                        world.resources.push({
                            ...randomPosition(world),
                            resourceType: "material",
                        });
                    }
                }
            } else {
                this.materials += MATERIALS_PER_RESOURCE;
                if (this.materials >= MATERIALS_PER_MACHINE) {
                    this.materials -= MATERIALS_PER_MACHINE;
                    world.machines.push({
                        x: this.x,
                        y: this.y,
                        turnsUntilFood: MACHINE_FOOD_INTERVAL,
                        productionsRemaining: MACHINE_PRODUCTION_COUNT,
                        owner: this,
                    });
                }
            }
        }
    }
}

function initializeWorld(maxAgents: number, maxResources: number, width: number, height: number): World {
    const validatePositiveInteger = (name: string, value: number): void => {
        if (!Number.isInteger(value) || value < 1) {
            throw new RangeError(`${name} must be a positive integer`);
        }
    };

    validatePositiveInteger("maxAgents", maxAgents);
    validatePositiveInteger("maxResources", maxResources);
    validatePositiveInteger("width", width);
    validatePositiveInteger("height", height);

    const randomInteger = (maxExclusive: number): number => Math.floor(Math.random() * maxExclusive);
    const bounds = { xSize: width, ySize: height };
    const agentCount = randomInteger(maxAgents) + 1;
    const agents = Array.from({ length: agentCount }, () => {
        const position = randomPosition(bounds);
        return new Agent(position.x, position.y);
    });
    const resources: Resource[] = Array.from({ length: INITIAL_RESOURCE_COUNT }, (_, index) => ({
        ...randomPosition(bounds),
        resourceType: index < INITIAL_FOOD_COUNT ? "food" : "material",
    }));
    const extraResourceCount = randomInteger(maxResources + 1);
    for (let i = 0; i < extraResourceCount; i += 1) {
        resources.push({
            ...randomPosition(bounds),
            resourceType: Math.random() < RANDOM_FOOD_PROBABILITY ? "food" : "material",
        });
    }

    return { agents, resources, machines: [], foodMessages: [], xSize: width, ySize: height, turn: 0 };
}

function createInitialWorld(): World {
    return initializeWorld(
        INITIAL_MAX_AGENTS,
        INITIAL_MAX_EXTRA_RESOURCES,
        INITIAL_WORLD_WIDTH,
        INITIAL_WORLD_HEIGHT,
    );
}

function updateWorld(world: World): void {
    world.turn += 1;

    for (const machine of world.machines) {
        machine.turnsUntilFood -= 1;
        if (machine.turnsUntilFood > 0) {
            continue;
        }

        for (let i = 0; i < MACHINE_FOOD_PER_PRODUCTION; i += 1) {
            const position = randomPosition(world);
            world.resources.push({ ...position, resourceType: "food" });
            machine.owner.refreshSearchMemory(position.x, position.y, SIGHT_RANGE);
        }
        machine.productionsRemaining -= 1;
        machine.turnsUntilFood = MACHINE_FOOD_INTERVAL;
    }
    world.machines = world.machines.filter(machine => machine.productionsRemaining > 0);

    const agentsAtTurnStart = [...world.agents];
    agentsAtTurnStart.forEach(agent => agent.decide(world));
    // Keep cooperative reports only while their food remains in the world.
    world.foodMessages = world.foodMessages.filter(message => hasFoodAt(world, message));

    const pairedAgents = new Set<Agent>();
    let livingPopulation = agentsAtTurnStart.filter(agent => agent.energy > 0).length;
    for (let i = 0; i < agentsAtTurnStart.length; i += 1) {
        const first = agentsAtTurnStart[i];
        if (!first.readyToReproduce || pairedAgents.has(first)) {
            continue;
        }

        const second = agentsAtTurnStart.slice(i + 1).find(agent =>
            !pairedAgents.has(agent) &&
            agent.readyToReproduce &&
            agent.x === first.x &&
            agent.y === first.y,
        );
        if (!second) {
            continue;
        }

        // Linear population pressure reaches zero breeding chance at the configured target.
        const breedingChance = Math.max(0, 1 - livingPopulation / POPULATION_BREEDING_TARGET);
        if (Math.random() >= breedingChance) {
            continue;
        }

        first.energy -= REPRODUCTION_ENERGY_COST;
        first.experience -= REPRODUCTION_EXPERIENCE_COST;
        second.energy -= REPRODUCTION_ENERGY_COST;
        second.experience -= REPRODUCTION_EXPERIENCE_COST;
        world.agents.push(new Agent(first.x, first.y));
        livingPopulation += 1;
        pairedAgents.add(first);
        pairedAgents.add(second);
    }
}

type RenderState = {
    xSize: number;
    ySize: number;
    turn: number;
    population: number;
    animationDurationMs: number;
    agents: { x: number; y: number; energy: number }[];
    resources: Resource[];
    machines: { x: number; y: number }[];
    finished: boolean;
}

function getRenderState(world: World): RenderState {
    const population = world.agents.filter(agent => agent.energy > 0).length;
    return {
        xSize: world.xSize,
        ySize: world.ySize,
        turn: world.turn,
        population,
        animationDurationMs: SIMULATION_STEP_DELAY_MS,
        agents: world.agents.map(({ x, y, energy }) => ({ x, y, energy })),
        resources: world.resources,
        machines: world.machines.map(({ x, y }) => ({ x, y })),
        finished: population === 0,
    };
}

function resetWorld(world: World): void {
    // Replace every simulation collection and counter while retaining the shared World object.
    Object.assign(world, createInitialWorld());
}

async function runWorld(world: World): Promise<void> {
    const clients = new Set<WebSocket>();
    const broadcastWorldState = (): void => {
        const state = JSON.stringify(getRenderState(world));
        for (const client of clients) {
            if (client.readyState === WebSocket.OPEN) {
                client.send(state);
            }
        }
    };

    Deno.serve({ port: WEB_SERVER_PORT }, async request => {
        const url = new URL(request.url);
        if (url.pathname === "/ws") {
            const { socket, response } = Deno.upgradeWebSocket(request);
            clients.add(socket);
            socket.addEventListener("open", () => socket.send(JSON.stringify(getRenderState(world))));
            socket.addEventListener("message", event => {
                if (event.data === "reset") {
                    resetWorld(world);
                    broadcastWorldState();
                }
            });
            socket.addEventListener("close", () => clients.delete(socket));
            socket.addEventListener("error", () => clients.delete(socket));
            return response;
        }
        if (url.pathname === "/") {
            return new Response(await Deno.readTextFile(new URL("./micro_world.html", import.meta.url)), {
                headers: { "content-type": "text/html; charset=utf-8" },
            });
        }
        return new Response("Not found", { status: 404 });
    });

    console.log(`Open http://localhost:${WEB_SERVER_PORT} to view the simulation.`);
    while (true) {
        if (world.agents.some(agent => agent.energy > 0)) {
            updateWorld(world);
        }
        broadcastWorldState();
        await new Promise(resolve => setTimeout(resolve, SIMULATION_STEP_DELAY_MS));
    }
}

const world = createInitialWorld();
runWorld(world);