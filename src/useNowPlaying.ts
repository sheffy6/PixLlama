import { useEffect, useState } from 'react'
import { studioHeaders, unpaired, type Controller } from './model'

// The photo, enlarged photo and LED strip share the latest frame. Painting
// doesn't have to re-render the studio or create a new canvas for each frame.
export class PixelFeed extends EventTarget {
  rgb: Uint8Array | null = null
  brightness = 0
  private frame?: number
  private paint = () => {
    this.frame = undefined
    this.dispatchEvent(new Event('frame'))
  }
  publish(rgb: Uint8Array | null, brightness = 0) {
    this.rgb = rgb
    this.brightness = brightness
    // Several network reads can land between screen refreshes. Paint only
    // the newest one, but clear stale output immediately on power off or loss.
    if (!rgb || !brightness) {
      if (this.frame !== undefined) cancelAnimationFrame(this.frame)
      this.paint()
    } else if (this.frame === undefined) {
      this.frame = requestAnimationFrame(this.paint)
    }
  }
}

type Status = { device?: Controller; message?: string; retrying?: boolean }

export function useNowPlaying(active: string | undefined, observe: (device: Controller) => void) {
  const [feed] = useState(() => new PixelFeed())
  const [status, setStatus] = useState<Status>({})
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!active) return
    let connection: AbortController | undefined
    let retryTimer = 0
    let deadline = 0
    let delay = 1500
    let blocked = false

    function stop() {
      clearTimeout(retryTimer)
      clearTimeout(deadline)
      connection?.abort()
      connection = undefined
      feed.publish(null)
      setStatus({})
    }
    async function connect() {
      // A different client may now own Peek. Only an explicit retry or a
      // new Now Playing session may take it back, even after a tab switch.
      if (blocked) return
      stop()
      if (document.hidden) return
      const request = new AbortController()
      connection = request
      let retry = true
      let message = 'Lost the LED feed.'
      let last = ''
      function arm() {
        clearTimeout(deadline)
        deadline = window.setTimeout(() => request.abort(), 9000)
      }
      arm()
      try {
        const response = await fetch('/api/playing', {
          headers: studioHeaders(),
          signal: request.signal,
          cache: 'no-store',
        })
        if (!response.ok || !response.body) {
          if (response.status === 401) unpaired()
          retry = response.status >= 500
          message = (await response.json()).error || message
          return
        }
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let pending = ''
        while (connection === request) {
          const { done, value } = await reader.read()
          if (done || connection !== request) break
          pending += decoder.decode(value, { stream: true })
          // On a slow phone discard superseded frames rather than replaying
          // an old animation after the connection catches up.
          const end = pending.lastIndexOf('\n')
          if (end < 0) continue
          const line = pending.slice(pending.lastIndexOf('\n', end - 1) + 1, end)
          pending = pending.slice(end + 1)
          const { rgb, error, retry: again, ...data } = JSON.parse(line)
          if (error) {
            if (data.unpaired) unpaired()
            message = error
            retry = again
            break
          }
          const raw = atob(rgb)
          if (raw.length !== data.count * 3) throw new Error()
          const colors = new Uint8Array(raw.length)
          for (let i = 0; i < raw.length; i++) colors[i] = raw.charCodeAt(i)
          const next = JSON.stringify(data)
          if (next !== last) {
            last = next
            setStatus({ device: data })
          }
          // An in-flight power command or a failed status poll can make
          // the toolbar miss an update. Reconcile on the next frame too.
          observe(data)
          feed.publish(colors, data.on ? data.brightness : 0)
          delay = 1500
          arm()
        }
      } catch {
        // Abort, a dropped Wi-Fi connection or a malformed frame.
      } finally {
        if (connection === request) {
          stop()
          blocked = !retry
          setStatus({ message, retrying: retry })
          if (retry) {
            retryTimer = window.setTimeout(connect, delay)
            delay = Math.min(delay * 2, 12000)
          }
        }
      }
    }
    void connect()
    document.addEventListener('visibilitychange', connect)
    const hide = () => {
      if (!blocked) stop()
    }
    window.addEventListener('pagehide', hide)
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted && !connection) void connect()
    }
    window.addEventListener('pageshow', resume)
    return () => {
      document.removeEventListener('visibilitychange', connect)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', resume)
      stop()
    }
  }, [active, attempt, feed, observe])
  return { feed, status, retry: () => setAttempt((a) => a + 1) }
}
