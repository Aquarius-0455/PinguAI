const TIMESTAMP_BITS = 41
const WORKER_ID_BITS = 5
const SEQUENCE_BITS = 12

const MAX_WORKER_ID = (1 << WORKER_ID_BITS) - 1
const MAX_SEQUENCE = (1 << SEQUENCE_BITS) - 1
const MAX_RELATIVE_MS = (1n << BigInt(TIMESTAMP_BITS)) - 1n

const WORKER_ID_SHIFT = BigInt(SEQUENCE_BITS)
const TIMESTAMP_SHIFT = BigInt(SEQUENCE_BITS + WORKER_ID_BITS)

export const DEFAULT_SNOWFLAKE_EPOCH = Date.UTC(2024, 0, 1)

export class ClockBackwardsError extends Error {
  constructor(public readonly driftMs: number) {
    super(`Clock moved backwards by ${driftMs}ms; refusing to generate id`)
    this.name = 'ClockBackwardsError'
  }
}

export interface SnowflakeIdOptions {
  workerId: number
  epoch?: number
  now?: () => number
}

export function createSnowflakeIdGenerator(opts: SnowflakeIdOptions): () => bigint {
  const { workerId, epoch = DEFAULT_SNOWFLAKE_EPOCH, now = Date.now } = opts
  if (!Number.isInteger(workerId) || workerId < 0 || workerId > MAX_WORKER_ID) {
    throw new Error(`Snowflake workerId must be integer in [0, ${MAX_WORKER_ID}], got ${workerId}`)
  }

  let lastMs = -1
  let sequence = 0

  return function nextId(): bigint {
    let ms = now()
    if (ms < lastMs) {
      throw new ClockBackwardsError(lastMs - ms)
    }
    if (ms === lastMs) {
      sequence = (sequence + 1) & MAX_SEQUENCE
      if (sequence === 0) {
        while (ms <= lastMs) {
          ms = now()
        }
      }
    } else {
      sequence = 0
    }
    lastMs = ms

    const relativeMs = BigInt(ms - epoch)
    if (relativeMs < 0n || relativeMs > MAX_RELATIVE_MS) {
      throw new Error(`Snowflake timestamp out of range: ms=${ms}, epoch=${epoch}`)
    }
    return (
      (relativeMs << TIMESTAMP_SHIFT) |
      (BigInt(workerId) << WORKER_ID_SHIFT) |
      BigInt(sequence)
    )
  }
}

export const genSnowflakeId = createSnowflakeIdGenerator({ workerId: 1 })
