import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Block } from './model'

export function reordered(blocks: Block[], from: number, to: number) {
  const next = blocks.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

type Gesture = {
  button: HTMLButtonElement
  id: number
  from: number
  to: number
  startX: number
  startScroll: number
  x: number
  frame: number
  moved: boolean
}

type Drag = { from: number; to: number; left: number; width: number; shift: number; offset: number }

export function useGroupDrag(
  blocks: Block[],
  selected: number,
  compact: boolean | undefined,
  move: (from: number, to: number) => void,
  preview: (blocks: Block[] | null) => void,
) {
  const rail = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const ignoreClick = useRef(false)
  const [drag, setDrag] = useState<Drag | null>(null)

  function end() {
    const g = gesture.current
    if (!g) return
    gesture.current = null
    cancelAnimationFrame(g.frame)
    if (g.button.hasPointerCapture(g.id)) g.button.releasePointerCapture(g.id)
    if (g.moved) {
      setDrag(null)
      preview(null)
    }
  }
  function abort() {
    const g = gesture.current
    if (g?.moved && rail.current) rail.current.scrollLeft = g.startScroll
    end()
  }

  useLayoutEffect(() => {
    const track = rail.current
    if (!track) return
    const current = track.children[selected] as HTMLElement
    const right = current.offsetLeft + current.offsetWidth
    if (right > track.scrollLeft + track.clientWidth) track.scrollLeft = right - track.clientWidth
    else if (current.offsetLeft < track.scrollLeft) track.scrollLeft = current.offsetLeft
  }, [selected, blocks, compact])

  useLayoutEffect(() => {
    const track = rail.current
    if (!track) return
    const resize = () => {
      track.toggleAttribute('data-scrollable', track.scrollWidth > track.clientWidth)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(track)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') abort()
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', abort)
    window.addEventListener('resize', abort)
    document.addEventListener('visibilitychange', abort)
    return () => {
      observer.disconnect()
      window.removeEventListener('keydown', escape)
      window.removeEventListener('blur', abort)
      window.removeEventListener('resize', abort)
      document.removeEventListener('visibilitychange', abort)
      abort()
    }
  }, [blocks, compact, preview])

  // Use untransformed layout positions. The other groups can animate into
  // their new slots without changing the hit test under the pointer.
  function position(g: Gesture) {
    const track = rail.current!
    const bounds = track.getBoundingClientRect()
    const width = g.button.offsetWidth
    const gap = parseFloat(getComputedStyle(track).columnGap)
    const x = g.button.offsetLeft + g.x - g.startX + track.scrollLeft - g.startScroll
    const left = Math.max(track.scrollLeft, Math.min(x, track.scrollLeft + track.clientWidth - width))
    let nearest = g.from
    let slot = g.button.offsetLeft
    for (let i = 0; i < blocks.length; i++) {
      const el = track.children[i] as HTMLElement
      const candidate = el.offsetLeft + (i > g.from ? el.offsetWidth - width : 0)
      if (Math.abs(x - candidate) < Math.abs(x - slot)) {
        nearest = i
        slot = candidate
      }
    }
    if (g.to !== nearest) {
      g.to = nearest
      preview(nearest === g.from ? null : reordered(blocks, g.from, nearest))
    }
    setDrag({
      from: g.from,
      to: nearest,
      offset: left - g.button.offsetLeft,
      width,
      left: slot,
      shift: width + gap,
    })

    // Continue moving along a long pattern even when the pointer is still.
    cancelAnimationFrame(g.frame)
    const edge = 36
    const distance = Math.min(0, g.x - bounds.left - edge) + Math.max(0, g.x - bounds.right + edge)
    const speed = Math.max(-12, Math.min(12, distance / 3))
    if (speed)
      g.frame = requestAnimationFrame(() => {
        if (gesture.current !== g) return
        const before = track.scrollLeft
        track.scrollLeft += speed
        if (track.scrollLeft !== before) position(g)
      })
  }

  function start(e: PointerEvent<HTMLButtonElement>, from: number) {
    if (!e.isPrimary || e.button !== 0 || gesture.current) return
    ignoreClick.current = false
    const track = rail.current!
    if (blocks.length < 2) return
    if (
      e.pointerType === 'touch' &&
      track.hasAttribute('data-scrollable') &&
      !(e.target as Element).closest('.group-grip')
    )
      return
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current = {
      button: e.currentTarget,
      id: e.pointerId,
      from,
      to: from,
      startX: e.clientX,
      x: e.clientX,
      startScroll: track.scrollLeft,
      moved: false,
      frame: 0,
    }
  }
  function update(e: PointerEvent<HTMLButtonElement>, drop: boolean) {
    const g = gesture.current
    if (!g || e.pointerId !== g.id) return
    if (!g.moved && Math.abs(e.clientX - g.startX) < 5) {
      if (drop) end()
      return
    }
    g.moved = ignoreClick.current = true
    const bounds = rail.current!.getBoundingClientRect()
    if (e.clientY < bounds.top - 55 || e.clientY > bounds.bottom + 55) {
      abort()
      return
    }
    g.x = e.clientX
    position(g)
    if (drop) {
      end()
      if (g.to !== g.from) move(g.from, g.to)
    }
  }
  function cancel(e: PointerEvent<HTMLButtonElement>) {
    if (e.pointerId === gesture.current?.id) abort()
  }
  function transform(i: number) {
    if (!drag) return
    if (i === drag.from) return 'translate(' + drag.offset + 'px, -3px)'
    if (i > drag.from && i <= drag.to) return 'translateX(-' + drag.shift + 'px)'
    if (i < drag.from && i >= drag.to) return 'translateX(' + drag.shift + 'px)'
  }

  return { rail, drag, start, update, cancel, transform, ignoreClick }
}
