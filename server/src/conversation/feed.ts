export interface UIMessageChunk {
  type: string
  [key: string]: unknown
}

export type FeedEvent =
  | { kind: 'chunk'; runId: string; chunk: UIMessageChunk }
  | { kind: 'status'; runId: string | null; state: 'running' | 'idle'; outcome?: string }

type Listener = (event: FeedEvent) => void

interface ThreadFeed {
  runId: string | null
  buffer: UIMessageChunk[]
  listeners: Set<Listener>
}

const MAX_BUFFERED = 20_000
const feeds = new Map<string, ThreadFeed>()

function feedOf(threadId: string): ThreadFeed {
  let feed = feeds.get(threadId)
  if (!feed) {
    feed = { runId: null, buffer: [], listeners: new Set() }
    feeds.set(threadId, feed)
  }
  return feed
}

function emit(feed: ThreadFeed, event: FeedEvent) {
  for (const listener of feed.listeners) {
    try {
      listener(event)
    } catch {
      // 容错单个 listener
    }
  }
}

function release(threadId: string, feed: ThreadFeed) {
  if (!feed.runId && feed.listeners.size === 0) {
    feeds.delete(threadId)
  }
}

export function subscribeFeed(threadId: string, listener: Listener): () => void {
  const feed = feedOf(threadId)
  feed.listeners.add(listener)

  // 补发当前正在运行中的轮次已累积的 chunk
  if (feed.runId) {
    listener({ kind: 'status', runId: feed.runId, state: 'running' })
    for (const chunk of feed.buffer) {
      listener({ kind: 'chunk', runId: feed.runId, chunk })
    }
  } else {
    listener({ kind: 'status', runId: null, state: 'idle' })
  }

  return () => {
    feed.listeners.delete(listener)
    release(threadId, feed)
  }
}

export function isThreadRunning(threadId: string): boolean {
  return feedOf(threadId).runId !== null
}

export function publishChunk(threadId: string, runId: string, chunk: UIMessageChunk): void {
  const feed = feedOf(threadId)
  if (feed.runId !== runId) {
    feed.runId = runId
    feed.buffer = []
    emit(feed, { kind: 'status', runId, state: 'running' })
  }
  if (feed.buffer.length < MAX_BUFFERED) {
    feed.buffer.push(chunk)
  }
  emit(feed, { kind: 'chunk', runId, chunk })
}

export function finishThreadRun(threadId: string, runId: string, outcome = 'success'): void {
  const feed = feedOf(threadId)
  if (feed.runId === runId) {
    feed.runId = null
    feed.buffer = []
  }
  emit(feed, { kind: 'status', runId, state: 'idle', outcome })
  release(threadId, feed)
}
