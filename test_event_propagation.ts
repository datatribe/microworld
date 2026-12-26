import { Agent, type World } from './micro_world.ts';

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

// The event log is the in-memory stream external hooks (e.g. audio cues) read,
// so consuming food must publish a food_eaten event for listeners to react to.
Deno.test('consuming food logs a food_eaten event to the world event log', () => {
    withRandomValue(0, () => {
        const agent = new Agent(20, 20);
        const world = createWorld([agent]);
        world.resources = [{ x: 20, y: 20, resourceType: 'food' }];

        agent.decide(world, false);

        const foodEaten = world.eventLog.filter((event) =>
            event.type === 'food_eaten'
        );
        if (foodEaten.length !== 1) {
            throw new Error(
                `Expected exactly one food_eaten event after consuming food, got ${foodEaten.length}`,
            );
        }
        const event = foodEaten[0];
        if (event.x !== 20 || event.y !== 20 || event.turn !== world.turn) {
            throw new Error(
                'Expected the food_eaten event to carry the consuming position and turn',
            );
        }
    });
});

Deno.test('consuming no food logs no food_eaten events', () => {
    withRandomValue(0, () => {
        const agent = new Agent(20, 20);
        const world = createWorld([agent]);

        agent.decide(world, false);

        if (world.eventLog.some((event) => event.type === 'food_eaten')) {
            throw new Error(
                'Expected no food_eaten events when nothing was consumed',
            );
        }
    });
});
