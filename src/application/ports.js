// Ports: what the application needs from the outside world. Adapters implement them;
// the application depends only on these shapes (JSDoc), never on browser APIs.

/**
 * @typedef {object} StoragePort  JSON key–value store (localStorage in the browser).
 * @property {(key: string) => any} get     parsed value or null; never throws
 * @property {(key: string, value: any) => void} set
 * @property {(key: string) => void} remove
 */

/**
 * @typedef {object} SchedulerPort
 * @property {(ms: number) => Promise<void>} wait
 */

/**
 * @typedef {object} TablePresenter  How the table screen shows the game.
 * @property {() => void} render
 * @property {(events: object[], state: object) => void} events   sounds for domain events
 * @property {(name: string, data?: object) => number} effect      plays an effect; returns ms to wait
 */

/**
 * @typedef {object} Narrator  Turns domain events into the table's message lines.
 * @property {(event: object, state: object) => {msg?: string, explain?: string} | null} narrate
 * @property {(reason: {code: string, suit: string}) => string} illegal
 */

/**
 * @typedef {object} MoveLogPort  Records every action (for the future coach and replays).
 * @property {(entry: {at: number, level: number, round: number, action: object}) => void} record
 */

/**
 * @typedef {object} CoachPort  AI coach (P3). Stub in P0.
 * @property {boolean} available
 * @property {(request: object) => Promise<object|null>} ask
 */

/** @typedef {() => number} RandPort  returns [0, 1) */
/** @typedef {() => number} ClockPort  ms since epoch */

export {};
