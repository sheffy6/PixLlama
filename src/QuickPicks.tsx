import { useState } from 'react'
import { Heart, Play } from 'lucide-react'
import { Lights } from './Lights'
import { Modal } from './components'
import { type Look, type Design, type Studio } from './model'
import type { ShowPlayer } from './useShowPlayer'
import type { useController } from './useController'

type Pick = { kind: 'Playlist' | 'Scene' | 'Effect'; id: string; name: string; look: Design }
const keyOf = (item: Pick) => item.kind + '-' + item.id
const storageKey = 'pixllama-pins'

export function QuickPicks({
  entries,
  studio,
  favorite,
  heart,
  player,
  quick,
  controller,
  edit,
  close,
  editing,
  paused,
}: {
  entries: { name: string; look: Look }[]
  studio: Studio
  favorite: number[]
  heart: (id: number) => void
  player: ShowPlayer
  quick: ReturnType<typeof useController>['quick']
  controller: ReturnType<typeof useController>['controller']
  edit: () => void
  close: () => void
  editing: boolean
  paused: boolean
}) {
  const suggestions: Pick[] = entries.map(({ name, look }) => ({
    name,
    look,
    id: String(look.fx),
    kind: 'Effect',
  }))
  const [pins, setPins] = useState<string[]>(() => JSON.parse(localStorage.getItem(storageKey) || '[]'))
  const playlists: Pick[] = (studio.playlists || []).map(({ id, name, cues }) => ({
    kind: 'Playlist',
    id,
    name,
    look: cues[0].look,
  }))
  const scenes: Pick[] = studio.scenes.map(({ id, name, look }) => ({ kind: 'Scene', id, name, look }))
  const all = [...playlists, ...scenes, ...suggestions]
  function pinned(item: Pick) {
    return item.kind === 'Effect' ? favorite.includes(Number(item.id)) : pins.includes(keyOf(item))
  }
  function toggle(item: Pick) {
    if (item.kind === 'Effect') return heart(Number(item.id))
    const key = keyOf(item)
    const next = pins.includes(key) ? pins.filter((i) => i !== key) : [...pins, key]
    localStorage.setItem(storageKey, JSON.stringify(next))
    setPins(next)
  }
  function play(item: Pick) {
    if (item.kind === 'Playlist') return player.command(item.id)
    if (item.kind === 'Scene') return quick(item.look, studio.revision, item.id)
    // A quick effect keeps the current level when the lights are already on.
    const bri = controller?.on
      ? Math.max(1, Math.round((controller.brightness * 100) / 255))
      : item.look.bri
    return quick({ ...item.look, bri }, studio.revision)
  }
  const favorites = all.filter(pinned)
  const choices = favorites.length
    ? favorites
    : [...playlists.slice(0, 2), ...scenes, ...suggestions].slice(0, 4)
  const blocked = !controller
    ? 'Connect WLED to play your picks.'
    : player.status.id
      ? 'Stop the playlist to play a different pick.'
      : ''
  return (
    <section className="quick-picks" aria-labelledby="picks-title">
      <div className="row between">
        <h2 id="picks-title">{favorites.length ? 'Favorites' : 'Quick picks'}</h2>
        <button className="outline" onClick={edit}>
          <Heart />
          {favorites.length ? 'Edit favorites' : 'Choose favorites'}
        </button>
      </div>
      <p>
        {blocked ||
          (controller?.on ? 'Play directly on your lights.' : 'Choose a pick to turn on the lights.')}
      </p>
      <div className="pick-grid">
        {choices.map((item) => (
          <button
            key={keyOf(item)}
            disabled={!!blocked || player.busy}
            aria-label={'Play ' + item.kind.toLowerCase() + ' ' + item.name + ' on lights'}
            onClick={() => play(item)}
          >
            <Lights look={item.look} paused={paused || !!blocked} />
            <span className="row between">
              <span>
                <small>{item.kind}</small>
                <strong>{item.name}</strong>
              </span>
              <Play fill="currentColor" />
            </span>
          </button>
        ))}
      </div>
      {editing && (
        <Modal title="Choose favorites" close={close} kind="pin-picker">
          <p>Keep these on Home in this browser. Changes save as you tap.</p>
          {(
            [
              ['Playlists', playlists],
              ['My scenes', scenes],
              ['Effects', suggestions],
            ] as const
          ).map(
            ([title, items]) =>
              items.length > 0 && (
                <section key={title}>
                  <h3>{title}</h3>
                  {items.map((item) => (
                    <button key={keyOf(item)} aria-pressed={pinned(item)} onClick={() => toggle(item)}>
                      <Heart fill={pinned(item) ? 'currentColor' : 'none'} />
                      {item.name}
                    </button>
                  ))}
                </section>
              ),
          )}
        </Modal>
      )}
    </section>
  )
}
