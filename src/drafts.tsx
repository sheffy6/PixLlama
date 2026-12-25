import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Modal } from './components'
import { api, ApiError, type Studio } from './model'
import type { Session } from './Devices'

const prefix = 'pixllama:draft:1:'
const Scope = createContext('')
type Key = 'preview' | 'playlist' | 'layout' | 'photo' | 'library'

// Only this tab and signed-in device can resume. Never store credentials,
// controller commands or playback/Live state alongside editor drafts.
export function DraftSession({ session, children }: { session: Session; children: ReactNode }) {
  const scope = prefix + (session.role === 'owner' ? 'owner' : session.id) + ':'
  useEffect(() => {
    function clear(all: boolean) {
      try {
        for (const key of Object.keys(sessionStorage))
          if (key.startsWith(prefix) && (all || !key.startsWith(scope))) sessionStorage.removeItem(key)
      } catch {
        // Storage may be unavailable in private browsing.
      }
    }
    clear(false)
    const lock = () => clear(true)
    window.addEventListener('studio-unpaired', lock)
    return () => window.removeEventListener('studio-unpaired', lock)
  }, [scope])
  return (
    <Scope.Provider key={scope} value={scope}>
      {children}
    </Scope.Provider>
  )
}

function read<T>(key: string): T | undefined {
  try {
    const value = sessionStorage.getItem(key)
    return value ? JSON.parse(value) : undefined
  } catch {
    return undefined
  }
}

export function useInterruptedEditor() {
  const scope = useContext(Scope)
  const [editor] = useState(() => {
    if (read(scope + 'playlist')) return 'playlistEditor' as const
    if (read(scope + 'layout')) return 'editor' as const
    if (read(scope + 'library')) return 'library' as const
  })
  return editor
}

export function useTabDraft<T>(name: Key) {
  const key = useContext(Scope) + name
  const [initial] = useState(() => read<T>(key))
  const [failed, setFailed] = useState(false)
  const store = useCallback(
    (value?: T) => {
      try {
        if (value === undefined) sessionStorage.removeItem(key)
        else sessionStorage.setItem(key, JSON.stringify(value))
        setFailed(false)
      } catch {
        // Never offer an older backup as though it included the latest changes.
        try {
          sessionStorage.removeItem(key)
        } catch {
          /* Storage disabled */
        }
        setFailed(value !== undefined)
      }
    },
    [key],
  )
  return { initial, store, failed }
}

export const storageWarning = 'Draft recovery unavailable. Save before reloading this tab.'

export type ProjectEditor = {
  studio: Studio
  sync: (next: Studio) => void
  saved: () => void
  close: () => void
}

// Layout and visibility each replace one shared field. An unrelated write can
// be reconciled by refreshing the revision. Replacing a changed field needs a
// separate decision, even after a page reload or a second conflict.
export function useProjectEditor(
  { studio, sync, saved, close }: ProjectEditor,
  field: 'layout' | 'library',
  recoveredRevision: number | undefined,
  clear: () => void,
) {
  const [base] = useState(studio)
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState(
    recoveredRevision === undefined ? '' : 'Unsaved draft restored.',
  )
  const [decision, setDecision] = useState<'discard' | 'replace' | 'photo'>()
  const revision = recoveredRevision ?? base.revision
  const changed = useMemo(
    () =>
      revision !== base.revision ||
      (studio.revision !== base.revision &&
        JSON.stringify(base[field]) !== JSON.stringify(studio[field])),
    [revision, base, studio, field],
  )
  const label = field === 'library' ? 'library settings' : 'layout'
  async function refresh() {
    setBusy(true)
    try {
      sync(await api<Studio>('studio'))
      setRetry(false)
      setMessage('Studio refreshed. Review your draft and save again.')
    } catch {
      setRetry(true)
      setMessage('Couldn’t refresh the studio. Your edits are still here.')
    } finally {
      setBusy(false)
    }
  }
  async function submit(data: object, confirmed = false) {
    if (busy || retry) return
    if (changed && !confirmed) {
      setDecision('replace')
      return
    }
    setBusy(true)
    setError('')
    try {
      const next = await api<Studio>('studio', { ...data, action: field, revision: studio.revision })
      clear()
      sync(next)
      saved()
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'STALE_REVISION' || e.code === 'STUDIO_BUSY'))
        await refresh()
      else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function exit(dirty: boolean) {
    if (busy) return
    if (dirty) setDecision('discard')
    else {
      clear()
      close()
    }
  }
  function confirmation(data: object, changePhoto?: () => void) {
    if (!decision) return null
    const replacing = decision === 'replace'
    const photo = decision === 'photo'
    const cancel = () => setDecision(undefined)
    return createPortal(
      <Modal
        kind="draft-confirm"
        title={
          replacing
            ? 'Replace saved ' + label + '?'
            : photo
              ? 'Change photo?'
              : 'Discard unsaved changes?'
        }
        close={cancel}
      >
        <p>
          {replacing
            ? 'Another version may have been saved since you started. Replace the shared ' +
              label +
              ' on all devices with your draft?'
            : photo
              ? 'Choosing another photo will clear the points in this draft.'
              : 'You’ll lose your changes to the ' + label + '. The saved version will stay as it is.'}
        </p>
        <div className="row modal-actions end">
          <button className="outline" onClick={cancel}>
            Keep editing
          </button>
          <button
            className="danger"
            onClick={() => {
              cancel()
              if (replacing) void submit(data, true)
              else if (photo) changePhoto?.()
              else {
                clear()
                close()
              }
            }}
          >
            {replacing ? 'Replace saved' : photo ? 'Continue' : 'Discard'}
          </button>
        </div>
      </Modal>,
      document.body,
    )
  }
  return {
    base,
    revision: changed ? revision : studio.revision,
    busy,
    retry,
    refresh,
    exit,
    confirmation,
    submit,
    askPhoto: () => setDecision('photo'),
    message:
      error ||
      (retry
        ? message
        : changed
          ? 'The saved ' + label + ' may have changed. Saving requires confirmation.'
          : message),
  }
}
