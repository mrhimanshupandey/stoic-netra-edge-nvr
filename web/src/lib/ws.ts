/** WebSocket store: single /ws connection, exponential backoff, topic fanout.
 *  URL via transport.wsUrl — local `ws://host/ws`, remote
 *  `ws://host/s/<site_id>/ws` (gate; cookie-auth, no Bearer possible). */
import { useSyncExternalStore } from 'react'
import { wsUrl } from './transport'

type Payload = unknown
type Handler = (payload: Payload) => void


class WsStore {
  private ws: WebSocket | null = null
  private handlers = new Map<string, Set<Handler>>()
  private statusHandlers = new Set<Handler>()
  private backoff = 1000
  private closed = false
  status: 'connecting' | 'open' | 'closed' = 'closed'
  lastPayload: Record<string, Payload> = {}

  connect() {
    if (this.ws) return
    this.closed = false
    this.setStatus('connecting')
    const ws = new WebSocket(wsUrl('/ws'))
    this.ws = ws

    ws.onopen = () => {
      this.backoff = 1000
      this.setStatus('open')
      ws.send(JSON.stringify({ topic: 'onConnect' }))
    }
    ws.onmessage = (ev) => {
      try {
        const { topic, payload } = JSON.parse(ev.data) as { topic: string; payload: Payload }
        this.lastPayload[topic] = payload
        this.handlers.get(topic)?.forEach((h) => h(payload))
        // wildcard for derived stores
        this.handlers.get('*')?.forEach((h) => h(topic))
      } catch { /* ignore malformed frames */ }
    }
    ws.onclose = () => {
      this.ws = null
      if (this.closed) return
      this.setStatus('closed')
      setTimeout(() => this.connect(), this.backoff)
      this.backoff = Math.min(this.backoff * 2, 30000)
    }
    ws.onerror = () => ws.close()
  }

  disconnect() {
    this.closed = true
    this.ws?.close()
    this.ws = null
  }

  /** Site switch: drop the old site's cached payloads, reconnect at new prefix. */
  reconnect() {
    this.lastPayload = {}
    this.disconnect()
    this.connect()
  }

  private setStatus(s: WsStore['status']) {
    this.status = s
    this.statusHandlers.forEach((h) => h(s))
  }

  subscribeTopic(topic: string, h: Handler): () => void {
    if (!this.handlers.has(topic)) this.handlers.set(topic, new Set())
    this.handlers.get(topic)!.add(h)
    this.connect()
    // replay last known payload for instant UI
    if (topic in this.lastPayload) h(this.lastPayload[topic])
    return () => { this.handlers.get(topic)?.delete(h) }
  }

  subscribeStatus(h: Handler): () => void {
    this.statusHandlers.add(h)
    return () => { this.statusHandlers.delete(h) }
  }
}

export const wsStore = new WsStore()

export function useWsStatus(): WsStore['status'] {
  return useSyncExternalStore(
    (cb) => wsStore.subscribeStatus(cb),
    () => wsStore.status,
  )
}

export function useWsTopic<T>(topic: string, initial: T): T {
  let value = initial
  const snapshot = () => value
  const subscribe = (cb: () => void) =>
    wsStore.subscribeTopic(topic, (p) => { value = p as T; cb() })
  return useSyncExternalStore(subscribe, snapshot, () => initial)
}

export function useFrigateStats<T>(initial: T): T {
  return useWsTopic('stats', initial)
}
