import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Controller, type Design, type ShowStatus } from './model'

type Action = 'brightness' | 'power' | 'apply' | 'live' | 'pause' | 'resume'
type Result = { on: boolean; effect?: string; reverse?: boolean; playlist?: Controller['playlist'] }

export function useController(toast: (text: string, failed?: boolean) => void) {
  const [controller, setController] = useState<Controller>()
  const [checking, setChecking] = useState(false)
  const [offline, setOffline] = useState('')
  const [sending, setSending] = useState<Action | null>(null)
  const [live, setLive] = useState(false)
  const active = useRef(false)
  const reading = useRef(false)
  const writing = useRef(false)
  const retry = useRef(false)
  const version = useRef(0)
  const queued = useRef<Design | null>(null)
  const pendingOff = useRef(false)
  const timer = useRef(0)
  const last = useRef(0)
  const device = useRef<Controller | undefined>(undefined)

  function update(data?: Controller) {
    device.current = data
    setController(data)
  }
  const observe = useCallback((data: Controller) => {
    if (writing.current) return
    const prev = device.current
    if (JSON.stringify(prev) === JSON.stringify(data)) return
    version.current++
    update(data)
    setOffline('')
  }, [])

  const stopLive = useCallback(() => {
    active.current = false
    queued.current = null
    clearTimeout(timer.current)
    timer.current = 0
    setLive(false)
  }, [])

  const refresh = useCallback(
    async function readController() {
      if (reading.current || writing.current) {
        retry.current = true
        return
      }
      retry.current = false
      const ticket = version.current
      reading.current = true
      setChecking(true)
      try {
        const data = await api<Controller>('controller')
        if (ticket !== version.current) return
        if (
          !data.on ||
          data.targetId !== device.current?.targetId ||
          data.count !== device.current?.count ||
          (data.playlist && !data.playlist.override)
        )
          stopLive()
        update(data)
        setOffline('')
      } catch (e) {
        if (ticket !== version.current) return
        stopLive()
        setOffline((e as Error).message)
        update()
      } finally {
        setChecking(false)
        reading.current = false
        if (retry.current) void readController()
      }
    },
    [stopLive],
  )

  useEffect(() => {
    const focus = () => {
      if (document.hidden) stopLive()
      else refresh()
    }
    focus()
    document.addEventListener('visibilitychange', focus)
    window.addEventListener('pagehide', stopLive)
    const poll = setInterval(() => {
      if (!document.hidden) refresh()
    }, 15000)
    return () => {
      document.removeEventListener('visibilitychange', focus)
      window.removeEventListener('pagehide', stopLive)
      clearInterval(poll)
      stopLive()
    }
  }, [refresh, stopLive])

  // One request at a time. Keep only the most recent unsent edit while
  // dragging a slider. Never enqueue a write from a render or a status poll.
  function pump() {
    if (!active.current || !queued.current || writing.current || timer.current) return
    const wait = 120 - (performance.now() - last.current)
    if (wait > 0) {
      timer.current = window.setTimeout(() => {
        timer.current = 0
        pump()
      }, wait)
      return
    }
    const next = queued.current
    queued.current = null
    void send('live', next)
  }

  function edit(next: Design) {
    if (!active.current) return
    queued.current = next
    pump()
  }

  async function send(
    action: Action,
    look?: Design,
    on?: boolean,
    options?: {
      percent?: number
      runId?: string
      step?: number
      quick?: boolean
      sceneId?: string
      revision?: number
    },
  ) {
    const current = device.current
    if (!current || writing.current) return
    writing.current = true
    version.current++
    last.current = performance.now()
    setSending(action)
    let failed = false
    try {
      if (action === 'brightness') {
        const { brightness } = await api<{ brightness: number }>('brightness', {
          ...options,
          targetId: current.targetId,
        })
        update({ ...current, brightness })
        return
      }
      if (action === 'pause' || action === 'resume') {
        const data = await api<Controller>('playlist', {
          action,
          id: current.playlist?.id,
          targetId: current.targetId,
        })
        update(data)
        setOffline('')
        return
      }
      const state =
        action === 'power'
          ? await api<Result>('power', { on, targetId: current.targetId })
          : await api<Result>('apply', {
              ...options,
              look,
              count: current.count,
              targetId: current.targetId,
              live: action === 'live',
            })
      update({
        ...current,
        on: state.on,
        effect: state.effect ?? current.effect,
        reverse: state.reverse ?? current.reverse,
        playlist: action === 'power' ? current.playlist : (state.playlist ?? null),
      })
      setOffline('')
      if (action === 'power') toast(state.on ? 'Lights on' : 'Lights off')
      if (action === 'apply') toast((state.effect || 'Design') + ' applied to your lights')
    } catch (e) {
      failed = true
      stopLive()
      toast((action === 'live' ? 'Live edit stopped. ' : '') + (e as Error).message, true)
    } finally {
      writing.current = false
      setSending(null)
      if (pendingOff.current) {
        pendingOff.current = false
        void send('power', undefined, false)
      } else {
        if (failed || options || action === 'power' || retry.current) refresh()
        pump()
      }
    }
  }
  function power() {
    stopLive()
    if (writing.current) {
      pendingOff.current = true
      setSending('power')
    } else void send('power', undefined, !device.current?.on)
  }
  function startLive(look: Design) {
    if (active.current || writing.current || !device.current || document.hidden) return
    active.current = true
    setLive(true)
    toast('Live edit on · Edits go straight to your lights')
    edit(look)
  }
  function togglePlaylist() {
    if (!device.current?.playlist || writing.current) return
    stopLive()
    void send(device.current.playlist.override ? 'resume' : 'pause')
  }
  return {
    controller,
    checking,
    offline,
    sending,
    live,
    refresh,
    observe,
    stopLive,
    startLive,
    edit,
    power,
    togglePlaylist,
    dim: (percent: number, show: ShowStatus) =>
      send('brightness', undefined, undefined, { percent, runId: show.runId, step: show.step }),
    quick: (look: Design, revision: number, sceneId?: string) =>
      send('apply', sceneId ? undefined : look, undefined, { quick: true, revision, sceneId }),
    apply: (look: Design) => send('apply', look),
  }
}
