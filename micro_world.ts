// Simulation settings live here; render-related values are sent to the browser with each state.
const MAX_ENERGY = 10;
const AGENT_CIRCLE_RADIUS_CELL_FACTOR = 0.3;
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
const MACHINE_FOOD_INTERVAL = 40;
const MACHINE_FOOD_PER_PRODUCTION = 4;
const PRODUCER_OVERHEAT_TURNS = 10;
const DEAD_AGENT_MARKER_LIFETIME_TURNS = 100;
const INITIAL_RESOURCE_COUNT = 10;
const INITIAL_FOOD_COUNT = 5;
const INITIAL_MIN_AGENTS = 2;
const INITIAL_MAX_AGENTS = 10;
const INITIAL_MAX_EXTRA_RESOURCES = 10;
const INITIAL_WORLD_WIDTH = 20;
const INITIAL_WORLD_HEIGHT = 20;
const RANDOM_FOOD_PROBABILITY = 0.5;
const SIMULATION_STEP_DELAY_MS = 200;
const WEB_SERVER_PORT = 8000;
const NOT_FOUND_STATUS = 404;
const RESET_REQUEST = 'reset';
const PAUSE_REQUEST = 'pause';
const RESUME_REQUEST = 'resume';
const PLAY_REQUEST = 'play';
const RESOURCE_TYPES = {
    food: 'food',
    material: 'material',
} as const;

type LocalEvent = {
    type:
        | 'food_eaten'
        | 'material_picked_up'
        | 'agent_sighting'
        | 'agent_mate'
        | 'agent_dies'
        | 'food_produced'
        | 'producer_explosion'
        | 'producer_spawned';
    x: number;
    y: number;
    sourceAgentId?: number; // Optional ID for tracing
    turn: number;
};

type ResourceType = typeof RESOURCE_TYPES[keyof typeof RESOURCE_TYPES];

export type World = {
    agents: Agent[];
    resources: Resource[];
    machines: Machine[];
    producerOverheats: ProducerOverheat[];
    explosions: LocalEvent[];
    foodMessages: FoodMessage[];
    eventLog: LocalEvent[];
    xSize: number;
    ySize: number;
    turn: number;
};

type Resource = {
    x: number;
    y: number;
    resourceType: ResourceType;
};

type FoodMessage = {
    x: number;
    y: number;
};

type Machine = {
    x: number;
    y: number;
    turnsUntilFood: number;
    productionsRemaining: number;
    owner: Agent;
};

type ProducerOverheat = {
    first: Machine;
    second: Machine;
    turnsRemaining: number;
};

type Position = {
    x: number;
    y: number;
};

type ActionLog = {
    turn: number;
    actionType: string;
    details: Record<string, unknown>; // e.g., target position, consumed resource
};

// Movement uses straight-line distance; visibility uses the square range below.
function distanceBetween(first: Position, second: Position): number {
    return Math.hypot(first.x - second.x, first.y - second.y);
}

function isWithinSight(origin: Position, target: Position): boolean {
    // Sight extends this far along each axis, forming a square rather than a circle.
    return Math.abs(target.x - origin.x) <= SIGHT_RANGE &&
        Math.abs(target.y - origin.y) <= SIGHT_RANGE;
}

function getVisibleResources(
    world: World,
    resourceType: ResourceType,
    origin: Position,
): Resource[] {
    return world.resources.filter((resource) =>
        resource.resourceType === resourceType &&
        isWithinSight(origin, resource)
    );
}

function nearestPosition<T extends Position>(
    positions: T[],
    origin: Position,
): T | undefined {
    return positions.reduce<T | undefined>(
        (nearest, candidate) =>
            !nearest ||
                distanceBetween(candidate, origin) <
                    distanceBetween(nearest, origin)
                ? candidate
                : nearest,
        undefined,
    );
}

// A remembered food location is useful only while the resource is still present.
function hasFoodAt(world: World, position: Position): boolean {
    return world.resources.some((resource) =>
        resource.resourceType === RESOURCE_TYPES.food &&
        resource.x === position.x &&
        resource.y === position.y
    );
}

function hasPosition(positions: Position[], position: Position): boolean {
    return positions.some((candidate) =>
        candidate.x === position.x && candidate.y === position.y
    );
}

function randomPosition(world: Pick<World, 'xSize' | 'ySize'>): Position {
    // Multiplying by the dimension and flooring produces coordinates from 0 to size - 1.
    return {
        x: Math.floor(Math.random() * world.xSize),
        y: Math.floor(Math.random() * world.ySize),
    };
}

export class Agent {
    energy: number;
    x: number;
    y: number;
    materials: number;
    experience: number;
    exploredCells: Set<string>;
    movementSinceEnergyCost: number;
    hasReachedReproductionReadiness: boolean;
    deadAtTurn: number | undefined;
    actions: ActionLog[]; // New: Log of executed actions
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
        this.hasReachedReproductionReadiness = false;
        this.deadAtTurn = undefined;
        this.actions = []; // New: Log memory of actions taken

        // Calculate initial cell key using instance properties.
        this.exploredCells = new Set([this.cellKey(this.x, this.y)]);
        this.visitedCellHistory = [this.cellKey(this.x, this.y)];
    }

    get readyToReproduce(): boolean {
        return this.energy > HUNGER_ENERGY_THRESHOLD &&
            this.experience > REPRODUCTION_EXPERIENCE_THRESHOLD;
    }

    decide(
        world: World,
        canReproduce: boolean,
        collectedResourceCells = new Set<string>(),
    ): void {
        // Collect on the current cell before choosing a move, then again after moving.
        this.collectResources(world, collectedResourceCells);
        if (this.readyToReproduce) {
            this.hasReachedReproductionReadiness = true;
        }
        const existingFoodTarget = this.foodTarget;
        if (existingFoodTarget && !hasFoodAt(world, existingFoodTarget)) {
            this.foodTarget = undefined;
        }

        if (this.energy <= HUNGER_ENERGY_THRESHOLD && !this.foodTarget) {
            // Ignore stale reports and follow the nearest available food.
            const availableMessages = world.foodMessages.filter((message) =>
                hasFoodAt(world, message)
            );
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
            const visibleFood = getVisibleResources(
                world,
                RESOURCE_TYPES.food,
                this,
            );
            for (const food of visibleFood) {
                if (!hasPosition(world.foodMessages, food)) {
                    world.foodMessages.push({
                        x: food.x,
                        y: food.y,
                    });
                }
            }
        }

        const availableMoves = [
            { x: this.x, y: this.y - 1 },
            { x: this.x + 1, y: this.y },
            { x: this.x, y: this.y + 1 },
            { x: this.x - 1, y: this.y },
        ].filter((move) =>
            move.x >= 0 && move.x < world.xSize && move.y >= 0 &&
            move.y < world.ySize
        );
        const unexploredMoves = this.getUnexploredMoves(availableMoves);

        let nextMove: { x: number; y: number } | undefined;
        if (this.energy <= 0) {
            // Dead agents stay in the world for display, but no longer act.
            this.deadAtTurn ??= world.turn;
            return;
        }
        const nearbyMate = canReproduce && this.readyToReproduce
            ? world.agents.find((agent) =>
                agent !== this &&
                agent.readyToReproduce &&
                distanceBetween(agent, this) <= SIGHT_RANGE
            )
            : undefined;

        // Decision priority: visible/reported food, a nearby mate, preferred resources, exploration.
        const visibleFood = this.energy <= HUNGER_ENERGY_THRESHOLD
            ? nearestPosition(
                getVisibleResources(world, RESOURCE_TYPES.food, this),
                this,
            )
            : undefined;

        const foodTarget = visibleFood ?? this.foodTarget;
        if (foodTarget) {
            // Food movement uses Manhattan distance because agents move one grid edge at a time.
            const currentDistance = Math.abs(foodTarget.x - this.x) +
                Math.abs(foodTarget.y - this.y);
            const movesTowardFood = availableMoves.filter((move) =>
                Math.abs(foodTarget.x - move.x) +
                        Math.abs(foodTarget.y - move.y) < currentDistance
            );
            nextMove = this.randomChoice(movesTowardFood);
        } else if (nearbyMate) {
            const currentDistance = distanceBetween(nearbyMate, this);
            if (currentDistance === 0) {
                return;
            }
            const movesTowardMate = availableMoves.filter((move) =>
                distanceBetween(nearbyMate, move) < currentDistance
            );
            nextMove = this.randomChoice(movesTowardMate);
            if (!nextMove) {
                nextMove = this.randomChoice(unexploredMoves);
            }
        } else {
            const targetType = this.energy > HUNGER_ENERGY_THRESHOLD
                ? RESOURCE_TYPES.material
                : RESOURCE_TYPES.food;
            const target = nearestPosition(
                getVisibleResources(world, targetType, this),
                this,
            );

            if (target) {
                const currentDistance = distanceBetween(target, this);
                const movesToward = availableMoves.filter((move) =>
                    distanceBetween(target, move) < currentDistance
                );
                nextMove = this.randomChoice(
                    this.getUnexploredMoves(movesToward),
                );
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
                this.energy = Math.max(
                    0,
                    this.energy - ENERGY_LOSS_PER_INTERVAL,
                );
                this.movementSinceEnergyCost -= MOVES_PER_ENERGY_LOSS;
                if (this.energy === 0) {
                    this.deadAtTurn = world.turn;
                    // Log the death so the client can fire its cue.
                    world.eventLog.push({
                        type: 'agent_dies',
                        x: this.x,
                        y: this.y,
                        sourceAgentId: 0, // Placeholder
                        turn: world.turn,
                    });
                }
            }
            this.rememberCurrentCell();
            this.collectResources(world, collectedResourceCells);
            if (this.readyToReproduce) {
                this.hasReachedReproductionReadiness = true;
            }
        }
    }

    refreshSearchMemory(x: number, y: number, radius: number): void {
        // A new food source makes nearby cells worth exploring again.
        this.searchTarget = undefined;
        this.visitedCellHistory = this.visitedCellHistory.filter((cell) => {
            const [cellX, cellY] = cell.split(',').map(Number);
            return Math.hypot(cellX - x, cellY - y) > radius;
        });
        this.exploredCells = new Set(this.visitedCellHistory);
    }

    private rememberCurrentCell(): void {
        const cell = this.cellKey(this.x, this.y);
        this.visitedCellHistory.push(cell);
        // Keep only recent exploration so agents can revisit old areas instead of looping forever.
        if (this.visitedCellHistory.length > MAX_VISITED_CELLS) {
            this.visitedCellHistory.shift();
        }
        this.exploredCells = new Set(this.visitedCellHistory);
    }

    private leastRecentlyVisitedMove(
        moves: { x: number; y: number }[],
    ): { x: number; y: number } | undefined {
        return moves.reduce<{ x: number; y: number } | undefined>(
            (oldest, move) => {
                if (!oldest) {
                    return move;
                }

                const moveLastVisited = this.visitedCellHistory.lastIndexOf(
                    this.cellKey(move.x, move.y),
                );
                const oldestLastVisited = this.visitedCellHistory.lastIndexOf(
                    this.cellKey(oldest.x, oldest.y),
                );
                return moveLastVisited < oldestLastVisited ? move : oldest;
            },
            undefined,
        );
    }

    private moveTowardUnexploredCell(
        availableMoves: { x: number; y: number }[],
        world: World,
    ): { x: number; y: number } | undefined {
        if (
            !this.searchTarget ||
            this.exploredCells.has(
                this.cellKey(this.searchTarget.x, this.searchTarget.y),
            )
        ) {
            // Choose randomly among equally near unexplored cells to avoid a fixed search bias.
            const nearestUnexploredCells: { x: number; y: number }[] = [];
            const maxDistance = Math.max(
                Math.abs(this.x),
                Math.abs(world.xSize - 1 - this.x),
            ) + Math.max(
                Math.abs(this.y),
                Math.abs(world.ySize - 1 - this.y),
            );

            // Search outward by Manhattan distance; stop once the nearest ring has candidates.
            for (let distance = 0; distance <= maxDistance; distance += 1) {
                const minY = Math.max(0, this.y - distance);
                const maxY = Math.min(world.ySize - 1, this.y + distance);
                for (let y = minY; y <= maxY; y += 1) {
                    const horizontalDistance = distance - Math.abs(y - this.y);
                    if (horizontalDistance < 0) {
                        continue;
                    }
                    const minX = Math.max(0, this.x - horizontalDistance);
                    const maxX = Math.min(
                        world.xSize - 1,
                        this.x + horizontalDistance,
                    );
                    for (let x = minX; x <= maxX; x += 1) {
                        if (this.exploredCells.has(this.cellKey(x, y))) {
                            continue;
                        }

                        nearestUnexploredCells.push({ x, y });
                    }
                }
                if (nearestUnexploredCells.length > 0) {
                    break;
                }
            }

            this.searchTarget = this.randomChoice(nearestUnexploredCells);
        }

        const target = this.searchTarget;
        if (!target) {
            return undefined;
        }

        // Prefer unvisited steps that make Manhattan-distance progress toward the search target.
        const distanceToTarget = Math.abs(target.x - this.x) +
            Math.abs(target.y - this.y);
        const movesTowardTarget = this.getUnexploredMoves(availableMoves)
            .filter((move) =>
                Math.abs(target.x - move.x) + Math.abs(target.y - move.y) <
                    distanceToTarget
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
            Math.abs(target.x - b.x) - Math.abs(target.y - b.y)
        );
        return closestMoves[0];
    }

    private getUnexploredMoves(
        moves: { x: number; y: number }[],
    ): { x: number; y: number }[] {
        return moves.filter((move) =>
            !this.exploredCells.has(this.cellKey(move.x, move.y))
        );
    }

    private cellKey(x: number, y: number): string {
        return `${x},${y}`;
    }

    private randomChoice<T>(choices: T[]): T | undefined {
        return choices.length > 0
            ? choices[Math.floor(Math.random() * choices.length)]
            : undefined;
    }

    private collectResources(
        world: World,
        collectedResourceCells: Set<string>,
    ): void {
        if (!world.eventLog) {
            // Defensive safety net for runtime initialization race conditions.
            world.eventLog = [];
        }
        const cellKey = `${this.x},${this.y}`;
        // At most one resource can be taken from a cell during a turn, even with multiple agents.
        if (collectedResourceCells.has(cellKey)) {
            return;
        }

        const resourceIndex = world.resources.findIndex((resource) =>
            resource.x === this.x && resource.y === this.y
        );
        if (resourceIndex < 0) {
            return;
        }

        const resource = world.resources[resourceIndex];
        if (!resource) {
            return;
        }
        collectedResourceCells.add(cellKey);
        // Resources are a stack: remove only the first matching item, leaving the rest for later.
        world.resources.splice(resourceIndex, 1);

        if (resource.resourceType === RESOURCE_TYPES.food) {
            this.energy = Math.min(MAX_ENERGY, this.energy + FOOD_ENERGY_GAIN);
            this.experience += FOOD_EXPERIENCE_GAIN;
            // Log food eaten event
            world.eventLog.push({
                type: 'food_eaten',
                x: this.x,
                y: this.y,
                sourceAgentId: 0, // Placeholder
                turn: world.turn,
            });
            if (this.experience % FOODS_PER_MATERIAL_SPAWN === 0) {
                // Every few food experiences produce materials, with bonus output as experience grows.
                const materialCount = MINIMUM_MATERIALS_PER_SPAWN +
                    Math.floor(this.experience / EXPERIENCE_PER_BONUS_MATERIAL);
                for (let i = 0; i < materialCount; i += 1) {
                    world.resources.push({
                        ...randomPosition(world),
                        resourceType: RESOURCE_TYPES.material,
                    });
                }
            }
        } else {
            // Log material pickup event
            world.eventLog.push({
                type: 'material_picked_up',
                x: this.x,
                y: this.y,
                sourceAgentId: 0, // Placeholder
                turn: world.turn,
            });
            this.materials += MATERIALS_PER_RESOURCE;
            if (this.materials >= MATERIALS_PER_MACHINE) {
                // Carry any surplus forward and place the new producer where it was built.
                this.materials -= MATERIALS_PER_MACHINE;
                const machine: Machine = {
                    x: this.x,
                    y: this.y,
                    turnsUntilFood: MACHINE_FOOD_INTERVAL,
                    productionsRemaining: MACHINE_FOOD_PER_PRODUCTION,
                    owner: this,
                };
                const adjacentMachine = world.machines.find((existing) =>
                    Math.abs(existing.x - machine.x) +
                                Math.abs(existing.y - machine.y) <= 1 &&
                    !world.producerOverheats.some((overheat) =>
                        overheat.first === existing ||
                        overheat.second === existing
                    )
                );
                world.machines.push(machine);

                world.eventLog.push({
                    type: 'producer_spawned',
                    x: machine.x,
                    y: machine.y,
                    sourceAgentId: 0, // Placeholder
                    turn: world.turn,
                });

                if (adjacentMachine) {
                    world.producerOverheats.push({
                        first: adjacentMachine,
                        second: machine,
                        turnsRemaining: PRODUCER_OVERHEAT_TURNS,
                    });
                }
            }
        }
    }
}

function initializeWorld(
    maxAgents: number,
    maxResources: number,
    width: number,
    height: number,
): World {
    const validatePositiveInteger = (name: string, value: number): void => {
        if (!Number.isInteger(value) || value < 1) {
            throw new RangeError(`${name} must be a positive integer`);
        }
    };

    validatePositiveInteger('maxAgents', maxAgents);
    validatePositiveInteger('maxResources', maxResources);
    validatePositiveInteger('width', width);
    validatePositiveInteger('height', height);
    if (maxAgents < INITIAL_MIN_AGENTS) {
        throw new RangeError(
            `maxAgents must be at least ${INITIAL_MIN_AGENTS}`,
        );
    }

    const randomInteger = (maxExclusive: number): number =>
        Math.floor(Math.random() * maxExclusive);
    const bounds = { xSize: width, ySize: height };
    // Add one because randomInteger's upper bound is exclusive and maxAgents is inclusive here.
    const agentCount = randomInteger(maxAgents - INITIAL_MIN_AGENTS + 1) +
        INITIAL_MIN_AGENTS;
    const agents = Array.from({ length: agentCount }, () => {
        const position = randomPosition(bounds);
        return new Agent(position.x, position.y);
    });
    const resources: Resource[] = Array.from(
        { length: INITIAL_RESOURCE_COUNT },
        (_, index) => ({
            ...randomPosition(bounds),
            resourceType: index < INITIAL_FOOD_COUNT
                ? RESOURCE_TYPES.food
                : RESOURCE_TYPES.material,
        }),
    );
    const extraResourceCount = randomInteger(maxResources + 1);
    for (let i = 0; i < extraResourceCount; i += 1) {
        resources.push({
            ...randomPosition(bounds),
            resourceType: Math.random() < RANDOM_FOOD_PROBABILITY
                ? RESOURCE_TYPES.food
                : RESOURCE_TYPES.material,
        });
    }

    return {
        agents,
        resources,
        machines: [],
        producerOverheats: [],
        explosions: [],
        foodMessages: [],
        eventLog: [],
        xSize: width,
        ySize: height,
        turn: 0,
    };
}

function createInitialWorld(): World {
    return initializeWorld(
        INITIAL_MAX_AGENTS,
        INITIAL_MAX_EXTRA_RESOURCES,
        INITIAL_WORLD_WIDTH,
        INITIAL_WORLD_HEIGHT,
    );
}

export function updateWorld(world: World): void {
    // A completely occupied grid is terminal; don't advance timers or mutate the world.
    if (isWorldFull(world)) {
        return;
    }

    // Explosion positions are one-turn events; the browser owns their frame animation.
    world.explosions = [];
    world.turn += 1;

    // Tick each overheating pair before production; at zero, remove both producers together.
    const activeOverheats: ProducerOverheat[] = [];
    for (const overheat of world.producerOverheats) {
        overheat.turnsRemaining -= 1;
        if (overheat.turnsRemaining > 0) {
            activeOverheats.push(overheat);
            continue;
        }

        const firstExists = world.machines.includes(overheat.first);
        const secondExists = world.machines.includes(overheat.second);
        if (firstExists && secondExists) {
            world.machines = world.machines.filter((machine) =>
                machine !== overheat.first && machine !== overheat.second
            );
            world.explosions.push({
                type: 'producer_explosion',
                x: (overheat.first.x + overheat.second.x) / 2,
                y: (overheat.first.y + overheat.second.y) / 2,
                turn: world.turn,
            });
        }
    }
    world.producerOverheats = activeOverheats;

    // Producers act before agents, so newly produced food is available this turn.
    for (const machine of world.machines) {
        machine.turnsUntilFood -= 1;
        if (machine.turnsUntilFood > 0) {
            continue;
        }

        for (let i = 0; i < MACHINE_FOOD_PER_PRODUCTION; i += 1) {
            const position = randomPosition(world);
            world.resources.push({
                ...position,
                resourceType: RESOURCE_TYPES.food,
            });
            machine.owner.refreshSearchMemory(
                position.x,
                position.y,
                SIGHT_RANGE,
            );
        }
        // Log one production event per spit-out, anchored at the producer
        world.eventLog.push({
            type: 'food_produced',
            x: machine.x,
            y: machine.y,
            turn: world.turn,
        });
        machine.productionsRemaining -= 1;
        machine.turnsUntilFood = MACHINE_FOOD_INTERVAL;
    }
    world.machines = world.machines.filter((machine) =>
        machine.productionsRemaining > 0
    );

    // Snapshot the turn's agents so newborns do not act or reproduce immediately.
    const agentsAtTurnStart = [...world.agents];
    let livingPopulation = agentsAtTurnStart.reduce(
        (count, agent) => count + Number(agent.energy > 0),
        0,
    );
    const canReproduce = livingPopulation < POPULATION_BREEDING_TARGET;
    const collectedResourceCells = new Set<string>();
    agentsAtTurnStart.forEach((agent) =>
        agent.decide(world, canReproduce, collectedResourceCells)
    );
    // Keep cooperative reports only while their food remains in the world.
    world.foodMessages = world.foodMessages.filter((message) =>
        hasFoodAt(world, message)
    );

    const pairedAgents = new Set<Agent>();
    for (let i = 0; i < agentsAtTurnStart.length; i += 1) {
        const first = agentsAtTurnStart[i];
        if (!first.readyToReproduce || pairedAgents.has(first)) {
            continue;
        }

        let second: Agent | undefined;
        for (let j = i + 1; j < agentsAtTurnStart.length; j += 1) {
            const candidate = agentsAtTurnStart[j];
            if (
                !pairedAgents.has(candidate) &&
                candidate.readyToReproduce &&
                candidate.x === first.x &&
                candidate.y === first.y
            ) {
                second = candidate;
                break;
            }
        }
        if (!second) {
            continue;
        }

        // A parent can breed only once per turn; pairing is recorded after success.
        // Linear population pressure reaches zero breeding chance at the configured target.
        const breedingChance = Math.max(
            0,
            1 - livingPopulation / POPULATION_BREEDING_TARGET,
        );
        if (Math.random() >= breedingChance) {
            continue;
        }

        first.energy -= REPRODUCTION_ENERGY_COST;
        first.experience -= REPRODUCTION_EXPERIENCE_COST;
        second.energy -= REPRODUCTION_ENERGY_COST;
        second.experience -= REPRODUCTION_EXPERIENCE_COST;
        first.hasReachedReproductionReadiness = false;
        second.hasReachedReproductionReadiness = false;
        world.agents.push(new Agent(first.x, first.y));
        livingPopulation += 1;
        // Log the mating so the client can fire its cue (a newborn is "born").
        world.eventLog.push({
            type: 'agent_mate',
            x: first.x,
            y: first.y,
            turn: world.turn,
        });
        pairedAgents.add(first);
        pairedAgents.add(second);
    }
}

export function isWorldFull(world: World): boolean {
    // Count unique occupied cells, not entities: stacked items still share one cell.
    const occupiedCells = new Set<string>();
    for (const agent of world.agents) {
        occupiedCells.add(`${agent.x},${agent.y}`);
    }
    for (const resource of world.resources) {
        occupiedCells.add(`${resource.x},${resource.y}`);
    }
    for (const machine of world.machines) {
        occupiedCells.add(`${machine.x},${machine.y}`);
    }
    return occupiedCells.size >= world.xSize * world.ySize;
}

type RenderState = {
    xSize: number;
    ySize: number;
    maxEnergy: number;
    agentCircleRadiusCellFactor: number;
    turn: number;
    population: number;
    producers: number;
    readyToMate: number;
    food: number;
    breedingAvailable: boolean;
    animationDurationMs: number;
    agents: {
        x: number;
        y: number;
        energy: number;
        hasReachedReproductionReadiness: boolean;
        deadTurns?: number;
    }[];
    resources: Resource[];
    machines: { x: number; y: number }[];
    explosions: Position[];
    finished: boolean;
    gridFull: boolean;
    paused: boolean;
    // Whether the world has been started since the last reset. The world begins
    // paused so the first Play click can also unlock the AudioContext.
    started: boolean;
    // Per-turn event cues delivered to the client for audio playback.
    events: LocalEvent[];
};

function getRenderState(
    world: World,
    events: LocalEvent[] = [],
    paused = false,
    started = false,
): RenderState {
    // Send only data the browser needs; internal search histories stay server-side.
    let population = 0;
    let readyToMate = 0;
    for (const agent of world.agents) {
        if (agent.energy > 0) {
            population += 1;
        }
        if (agent.readyToReproduce) {
            readyToMate += 1;
        }
    }
    const food = world.resources.filter(
        (resource) => resource.resourceType === RESOURCE_TYPES.food,
    ).length;
    const gridFull = isWorldFull(world);
    return {
        xSize: world.xSize,
        ySize: world.ySize,
        maxEnergy: MAX_ENERGY,
        agentCircleRadiusCellFactor: AGENT_CIRCLE_RADIUS_CELL_FACTOR,
        turn: world.turn,
        population,
        producers: world.machines.length,
        readyToMate,
        food,
        breedingAvailable: population < POPULATION_BREEDING_TARGET,
        animationDurationMs: SIMULATION_STEP_DELAY_MS,
        agents: world.agents.map((agent) => ({
            x: agent.x,
            y: agent.y,
            energy: agent.energy,
            hasReachedReproductionReadiness:
                agent.hasReachedReproductionReadiness,
            deadTurns: agent.energy <= 0
                ? Math.min(
                    DEAD_AGENT_MARKER_LIFETIME_TURNS,
                    world.turn - (agent.deadAtTurn ?? world.turn),
                )
                : undefined,
        })),
        resources: world.resources,
        machines: world.machines.map(({ x, y }) => ({ x, y })),
        explosions: world.explosions,
        finished: population === 0 || gridFull,
        gridFull,
        paused,
        started,
        events,
    };
}

function resetWorld(world: World): void {
    // Replace every simulation collection and counter while retaining the shared World object.
    Object.assign(world, createInitialWorld());
}

// Content types for the static assets served under /resources.
const STATIC_CONTENT_TYPES: Record<string, string> = {
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.m4a': 'audio/mp4',
};

// Serve a file from ./resources, guarded against path traversal.
async function serveStaticAsset(pathname: string): Promise<Response> {
    const resourcesDir = new URL('./resources/', import.meta.url);
    const relative = decodeURIComponent(
        pathname.replace(/^\/resources\/+/, ''),
    );
    if (relative.length === 0 || relative.includes('..')) {
        return new Response('Not found', { status: NOT_FOUND_STATUS });
    }
    let fileUrl: URL;
    try {
        fileUrl = new URL(relative, resourcesDir);
    } catch {
        return new Response('Not found', { status: NOT_FOUND_STATUS });
    }
    if (!fileUrl.pathname.startsWith(resourcesDir.pathname)) {
        return new Response('Not found', { status: NOT_FOUND_STATUS });
    }
    let info: Deno.FileInfo;
    try {
        info = await Deno.stat(fileUrl);
    } catch {
        return new Response('Not found', { status: NOT_FOUND_STATUS });
    }
    if (!info.isFile) {
        return new Response('Not found', { status: NOT_FOUND_STATUS });
    }
    const extension = fileUrl.pathname.slice(
        fileUrl.pathname.lastIndexOf('.'),
    );
    const contentType = STATIC_CONTENT_TYPES[extension] ??
        'application/octet-stream';
    const body = await Deno.readFile(fileUrl);
    return new Response(body, {
        headers: {
            'content-type': contentType,
            'cache-control': 'no-cache',
        },
    });
}

async function runWorld(world: World): Promise<void> {
    const clients = new Set<WebSocket>();
    // The world starts paused so the first Play click can unlock the AudioContext
    // (a user gesture). A paused world stops advancing; toggles broadcast the flag
    // so clients stay in sync.
    let paused = true;
    // Whether the world has been started since the last reset; gates the Play button.
    let started = false;
    // eventLog is an accumulating in-memory stream; broadcast only the events
    // generated since the last broadcast so each client hears its cue once.
    let lastBroadcastEventLog: LocalEvent[] = [];
    let lastBroadcastEventIndex = 0;
    const drainNewEvents = (): LocalEvent[] => {
        if (world.eventLog !== lastBroadcastEventLog) {
            // A reset replaced the log; re-align and send nothing this tick.
            lastBroadcastEventLog = world.eventLog;
            lastBroadcastEventIndex = 0;
            return [];
        }
        const fresh = world.eventLog.slice(lastBroadcastEventIndex);
        lastBroadcastEventIndex = world.eventLog.length;
        return fresh;
    };
    const broadcastWorldState = (): void => {
        const state = JSON.stringify(getRenderState(world, drainNewEvents(), paused, started));
        for (const client of clients) {
            if (client.readyState === WebSocket.OPEN) {
                client.send(state);
            }
        }
    };

    // HTTP serves the page; WebSocket carries state updates and reset commands.
    Deno.serve({ port: WEB_SERVER_PORT }, async (request) => {
        const url = new URL(request.url);
        if (url.pathname === '/ws') {
            const { socket, response } = Deno.upgradeWebSocket(request);
            clients.add(socket);
            socket.addEventListener(
                'open',
                () => socket.send(JSON.stringify(getRenderState(world, [], paused, started))),
            );
            socket.addEventListener('message', (event) => {
                if (event.data === PLAY_REQUEST) {
                    // Start the world from its paused state. The client also uses
                    // this click to unlock the AudioContext within the same gesture.
                    started = true;
                    paused = false;
                    broadcastWorldState();
                } else if (event.data === RESET_REQUEST) {
                    resetWorld(world);
                    // Return to the initial paused state so a fresh Play click is
                    // required to start again (and re-unlock audio).
                    started = false;
                    paused = true;
                    broadcastWorldState();
                } else if (event.data === PAUSE_REQUEST) {
                    paused = true;
                    broadcastWorldState();
                } else if (event.data === RESUME_REQUEST) {
                    paused = false;
                    broadcastWorldState();
                }
            });
            socket.addEventListener('close', () => clients.delete(socket));
            socket.addEventListener('error', () => clients.delete(socket));
            return response;
        }
        if (url.pathname === '/') {
            return new Response(
                await Deno.readTextFile(
                    new URL('./micro_world.html', import.meta.url),
                ),
                {
                    headers: { 'content-type': 'text/html; charset=utf-8' },
                },
            );
        }
        // Serve audio assets (future mp3 samples) from ./resources at /resources/*.
        if (url.pathname.startsWith('/resources/')) {
            return serveStaticAsset(url.pathname);
        }
        return new Response('Not found', { status: NOT_FOUND_STATUS });
    });

    console.log(
        `Open http://localhost:${WEB_SERVER_PORT} to view the simulation.`,
    );
    // Keep the server authoritative: advance once per tick, then publish the current state.
    while (true) {
        // While paused the world is frozen; toggles broadcast from the message handler above.
        if (!paused) {
            if (
                world.agents.some((agent) => agent.energy > 0) &&
                !isWorldFull(world)
            ) {
                updateWorld(world);
            }
            broadcastWorldState();
        }
        await new Promise((resolve) =>
            setTimeout(resolve, SIMULATION_STEP_DELAY_MS)
        );
    }
}

if (import.meta.main) {
    const world = createInitialWorld();
    runWorld(world);
}
