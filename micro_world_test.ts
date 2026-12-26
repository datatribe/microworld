import { Agent, isWorldFull, updateWorld, type World } from './micro_world.ts';

function createWorld(agents: Agent[], xSize = 40, ySize = 40): World {
    return {
        agents,
        resources: [],
        machines: [],
        producerOverheats: [],
        explosions: [],
        foodMessages: [],
        eventLog: [],
        xSize,
        ySize,
        turn: 0,
    };
}

function withRandomValue<T>(value: number, run: () => T): T {
    const originalRandom = Math.random;
    Math.random = () => value;
    try {
        return run();
    } finally {
        Math.random = originalRandom;
    }
}

Deno.test('adjacent ready agents meet and stay together after a failed reproduction attempt', () => {
    withRandomValue(0.999999, () => {
        const agents = [new Agent(20, 20), new Agent(21, 20)];
        agents.forEach((agent) => agent.experience = 7);
        const world = createWorld(agents);

        updateWorld(world);

        if (agents[0].x !== agents[1].x || agents[0].y !== agents[1].y) {
            throw new Error('Adjacent ready agents failed to come together');
        }
        if (world.agents.length !== 2) {
            throw new Error(
                `Expected the failed reproduction attempt to leave 2 agents, got ${world.agents.length}`,
            );
        }
    });
});

Deno.test('nearby agents do not make an agent avoid its resource target', () => {
    withRandomValue(0, () => {
        const agent = new Agent(20, 20);
        const nearbyAgent = new Agent(21, 20);
        const world = createWorld([agent, nearbyAgent]);
        world.resources.push({ x: 20, y: 18, resourceType: 'material' });

        agent.decide(world, true);

        if (agent.x !== 20 || agent.y !== 19) {
            throw new Error(
                `Expected agent to move toward material despite nearby agent, got (${agent.x}, ${agent.y})`,
            );
        }
    });
});

Deno.test('agents explore toward the nearest unexplored cell', () => {
    withRandomValue(0, () => {
        const agent = new Agent(20, 20);
        const world = createWorld([agent]);

        agent.decide(world, false);

        if (agent.x !== 20 || agent.y !== 19) {
            throw new Error(
                `Expected agent to move toward a nearest unexplored cell, got (${agent.x}, ${agent.y})`,
            );
        }
    });
});

Deno.test('agents collect only the top resource from a stack', () => {
    withRandomValue(0, () => {
        const agent = new Agent(20, 20);
        const world = createWorld([agent]);
        world.resources = [
            { x: 20, y: 20, resourceType: 'food' },
            { x: 20, y: 20, resourceType: 'material' },
        ];

        agent.decide(world, true);

        if (agent.experience !== 1 || agent.materials !== 0) {
            throw new Error(
                `Expected only the top food to be collected; got ${agent.experience} experience and ${agent.materials} materials`,
            );
        }
        if (
            world.resources.length !== 1 ||
            world.resources[0].resourceType !== 'material'
        ) {
            throw new Error(
                'Expected the lower material to remain in the stack',
            );
        }
    });
});

Deno.test('only one resource can be collected from a stacked cell per turn', () => {
    withRandomValue(0, () => {
        const agents = [new Agent(20, 20), new Agent(20, 20)];
        const world = createWorld(agents);
        world.resources = [
            { x: 20, y: 20, resourceType: 'food' },
            { x: 20, y: 20, resourceType: 'material' },
        ];

        updateWorld(world);

        if (agents[0].experience + agents[1].experience !== 1) {
            throw new Error(
                'More than one resource was collected from the stack',
            );
        }
        if (
            world.resources.length !== 1 ||
            world.resources[0].resourceType !== 'material'
        ) {
            throw new Error(
                'Expected the lower resource to remain until a later turn',
            );
        }
    });
});

Deno.test('reproduction readiness indicator stays set until breeding', () => {
    withRandomValue(0, () => {
        const agent = new Agent(20, 20);
        agent.experience = 7;
        const world = createWorld([agent]);

        updateWorld(world);
        if (!agent.hasReachedReproductionReadiness) {
            throw new Error(
                'Expected readiness indicator after meeting the threshold',
            );
        }

        agent.experience = 0;
        updateWorld(world);
        if (!agent.hasReachedReproductionReadiness) {
            throw new Error('Readiness indicator cleared before breeding');
        }
    });
});

Deno.test("breeding clears both agents' readiness indicators", () => {
    withRandomValue(0, () => {
        const agents = [new Agent(20, 20), new Agent(20, 20)];
        agents.forEach((agent) => agent.experience = 7);
        const world = createWorld(agents);

        updateWorld(world);

        if (world.agents.length !== 3) {
            throw new Error(
                `Expected agents to breed, got ${world.agents.length} agents`,
            );
        }
        if (agents.some((agent) => agent.hasReachedReproductionReadiness)) {
            throw new Error(
                "Breeding did not clear the parents' readiness indicators",
            );
        }
    });
});

Deno.test('breeding logs an agent_mate event', () => {
    withRandomValue(0, () => {
        const agents = [new Agent(20, 20), new Agent(20, 20)];
        agents.forEach((agent) => agent.experience = 7);
        const world = createWorld(agents);

        updateWorld(world);

        if (world.agents.length !== 3) {
            throw new Error(
                `Expected agents to breed, got ${world.agents.length} agents`,
            );
        }
        const mate = world.eventLog.find((event) => event.type === 'agent_mate');
        if (!mate) {
            throw new Error('Expected an agent_mate event when agents breed');
        }
        if (mate.x !== 20 || mate.y !== 20) {
            throw new Error(
                `Expected the agent_mate event at (20, 20), got (${mate.x}, ${mate.y})`,
            );
        }
    });
});

Deno.test('agents keep moving without breeding at the population target', () => {
    withRandomValue(0.5, () => {
        const agents = Array.from({ length: 400 }, () => new Agent(20, 20));
        agents.forEach((agent) => agent.experience = 7);
        const world = createWorld(agents);

        updateWorld(world);

        if (world.agents.length !== 400) {
            throw new Error(
                `Expected population to remain at 400, got ${world.agents.length}`,
            );
        }
        if (agents.every((agent) => agent.x === 20 && agent.y === 20)) {
            throw new Error('Agents did not move at the population target');
        }
    });
});

Deno.test('grid is full when indicators occupy every cell', () => {
    const agent = new Agent(0, 0);
    const world = createWorld([agent], 2, 2);
    world.resources = [
        { x: 0, y: 0, resourceType: 'food' },
        { x: 1, y: 0, resourceType: 'material' },
    ];
    world.machines = [
        {
            x: 0,
            y: 1,
            turnsUntilFood: 30,
            productionsRemaining: 1,
            owner: agent,
        },
        {
            x: 1,
            y: 1,
            turnsUntilFood: 30,
            productionsRemaining: 1,
            owner: agent,
        },
    ];

    if (!isWorldFull(world)) {
        throw new Error('Expected indicators to fill all four cells');
    }
});

Deno.test('overlapping indicators do not make a grid full', () => {
    const agent = new Agent(0, 0);
    const world = createWorld([agent], 2, 2);
    world.resources = [
        { x: 0, y: 0, resourceType: 'food' },
        { x: 0, y: 0, resourceType: 'material' },
    ];
    world.machines = [
        {
            x: 0,
            y: 0,
            turnsUntilFood: 30,
            productionsRemaining: 1,
            owner: agent,
        },
    ];

    if (isWorldFull(world)) {
        throw new Error(
            'Expected overlapping indicators in one cell to leave empty cells',
        );
    }
});

Deno.test('adjacent producers overheat and explode together ten turns after construction', () => {
    withRandomValue(0, () => {
        const agents = [new Agent(1, 1), new Agent(2, 1)];
        agents.forEach((agent) => agent.materials = 1);
        agents[0].energy = 0;
        const world = createWorld(agents, 5, 5);
        const producerCount = () => world.machines.length;
        world.resources = [
            { x: 1, y: 1, resourceType: 'material' },
            { x: 2, y: 1, resourceType: 'material' },
        ];

        agents[0].decide(world, false);
        agents[1].decide(world, false);
        if (producerCount() !== 2 || world.producerOverheats.length !== 1) {
            throw new Error(
                'Expected building adjacent producers to start one overheat countdown',
            );
        }

        for (let turn = 0; turn < 9; turn += 1) {
            updateWorld(world);
            if (producerCount() !== 2) {
                throw new Error(
                    `Expected both producers to remain after ${turn + 1} turns`,
                );
            }
        }

        updateWorld(world);

        if (producerCount() !== 0) {
            throw new Error(
                'Expected both producers to be removed on the tenth turn',
            );
        }
        if (
            world.explosions.length !== 1 ||
            world.explosions[0].x !== 1.5 ||
            world.explosions[0].y !== 1
        ) {
            throw new Error(
                'Expected one explosion centered between the producers',
            );
        }
    });
});

Deno.test('stacked producers overheat and explode together ten turns after construction', () => {
    const agents = [new Agent(1, 1), new Agent(1, 1)];
    agents.forEach((agent) => {
        agent.energy = 0;
        agent.materials = 1;
    });
    const world = createWorld(agents, 5, 5);
    const producerCount = () => world.machines.length;
    world.resources = [
        { x: 1, y: 1, resourceType: 'material' },
        { x: 1, y: 1, resourceType: 'material' },
    ];

    agents.forEach((agent) => agent.decide(world, false));

    if (producerCount() !== 2 || world.producerOverheats.length !== 1) {
        throw new Error(
            'Expected stacked producers to start one overheat countdown',
        );
    }

    for (let turn = 0; turn < 10; turn += 1) {
        updateWorld(world);
    }

    if (producerCount() !== 0 || world.explosions.length !== 1) {
        throw new Error(
            'Expected stacked producers to explode together after ten turns',
        );
    }
    if (world.explosions[0].x !== 1 || world.explosions[0].y !== 1) {
        throw new Error(
            'Expected the stacked-producer explosion to be centered in their cell',
        );
    }
});

Deno.test('an agent records the turn when its energy reaches zero', () => {
    withRandomValue(0, () => {
        const agent = new Agent(2, 2);
        agent.energy = 1;
        agent.movementSinceEnergyCost = 29;
        const world = createWorld([agent], 5, 5);

        updateWorld(world);

        if (agent.energy !== 0 || agent.deadAtTurn !== world.turn) {
            throw new Error(
                'Expected death turn to be recorded when movement drains the last energy',
            );
        }
    });
});

Deno.test('an agent logs a death event when its energy reaches zero', () => {
    withRandomValue(0, () => {
        const agent = new Agent(2, 2);
        agent.energy = 1;
        agent.movementSinceEnergyCost = 29;
        const world = createWorld([agent], 5, 5);

        updateWorld(world);

        const deaths = world.eventLog.filter(
            (event) => event.type === 'agent_dies',
        );
        if (deaths.length !== 1) {
            throw new Error(
                'Expected exactly one agent_dies event when energy is exhausted',
            );
        }
    });
});

Deno.test('an agent logs a producer-spawned event when it builds a producer', () => {
    withRandomValue(0, () => {
        const agent = new Agent(1, 1);
        agent.materials = 1;
        const world = createWorld([agent], 5, 5);
        world.resources = [
            { x: 1, y: 1, resourceType: 'material' },
        ];

        agent.decide(world, false);

        const spawned = world.eventLog.filter(
            (event) => event.type === 'producer_spawned',
        );
        if (spawned.length !== 1 || spawned[0].x !== 1 || spawned[0].y !== 1) {
            throw new Error(
                'Expected one producer_spawned event at the build location',
            );
        }
    });
});

Deno.test('a machine logs a food-produced event for food it emits', () => {
    const agent = new Agent(3, 3);
    const world = createWorld([agent], 5, 5);
    world.machines.push({
        x: 1,
        y: 1,
        turnsUntilFood: 0,
        productionsRemaining: 1,
        owner: agent,
    });
    world.resources = [];

    updateWorld(world);

    const produced = world.eventLog.filter(
        (event) => event.type === 'food_produced',
    );
    if (produced.length !== 1) {
        throw new Error(
            'Expected one food_produced event when a machine emits food',
        );
    }
});

Deno.test('a full grid does not advance the simulation', () => {
    const agents = [new Agent(0, 0)];
    const world = createWorld(agents, 2, 2);
    world.resources = [
        { x: 1, y: 0, resourceType: 'food' },
        { x: 0, y: 1, resourceType: 'material' },
        { x: 1, y: 1, resourceType: 'food' },
    ];

    updateWorld(world);

    if (world.turn !== 0) {
        throw new Error(
            `Expected full grid to remain at turn 0, got ${world.turn}`,
        );
    }
});
