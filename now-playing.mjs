import WebSocket from 'ws'

// WLED has just one Peek subscriber. Share it across all paired browsers.
// The only device message sent by this module is the Peek subscription.
export function createPeek({ controller, read, describe, observe }) {
  let current
  let lastCheckFailed = false

  // A WebSocket-capable controller can still send a matrix or a partial strip.
  // Settings observes the existing subscription and never takes over WLED Peek.
  function status(count) {
    if (!current) return lastCheckFailed ? 'unavailable' : 'idle'
    return current.ledCount === count ? 'live' : 'connecting'
  }

  // Peek's RGB frames arrive before WLED broadcasts its state update.
  // Use the device's HTTP confirmations as well, without letting a slow
  // status poll roll back a newer socket update or write.
  function beginRequest() {
    const session = current
    if (!session) return
    const revision = session.revision
    return (reply, write) => {
      if (current !== session || revision !== session.revision) return
      const state = write ? reply : reply?.state
      if (!Array.isArray(state?.seg) || typeof state.on !== 'boolean') return
      session.device.state = state
      if (write) session.revision++
      else {
        if (reply.info?.leds) session.device.info = reply.info
        if (reply.effects) session.device.effects = reply.effects
      }
    }
  }

  function stop(session, error, retry = true) {
    if (session !== current) return
    if (error) lastCheckFailed = true
    current = null
    clearTimeout(session.timeout)
    session.socket?.close()
    for (const client of session.clients) client.end(JSON.stringify({ error, retry }) + '\n')
    session.clients.clear()
  }

  function watch(session) {
    clearTimeout(session.timeout)
    session.timeout = setTimeout(
      () => stop(session, 'LED feed stopped. Another WLED Peek viewer may be connected.', false),
      4500,
    )
  }

  async function connect(session) {
    try {
      const initial = await read()
      if (current !== session) return
      const device = (session.device = { ...initial, ...session.device })
      if (device.info?.ws === -1)
        return stop(session, 'This WLED build does not support WebSocket previews.', false)
      const url = new URL(controller + '/ws')
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const socket = new WebSocket(url, {
        family: url.hostname.endsWith('.local') ? 4 : undefined,
        perMessageDeflate: false,
        handshakeTimeout: 4000,
        maxPayload: 128 * 1024,
      })
      session.socket = socket
      const disconnected = () => stop(session, 'Lost the connection to WLED.')
      socket.on('error', disconnected)
      socket.on('close', disconnected)
      socket.on('open', () => {
        if (current !== session) return
        socket.send('{"lv":true}')
        watch(session)
      })
      socket.on('message', (data, binary) => {
        if (current !== session) return
        try {
          if (!binary) {
            const message = JSON.parse(data.toString())
            if (message.error) return stop(session, 'WLED could not start the LED feed.')
            if (message.state?.seg || message.info?.leds) session.revision++
            if (message.state?.seg) device.state = message.state
            if (message.info?.leds) device.info = message.info
            if (message.state?.seg)
              void observe({ ...device }).catch(() =>
                stop(session, 'Could not refresh playlist status.'),
              )
            return
          }
          if (data[0] !== 76 || data[1] !== 1)
            return stop(session, 'Now playing only supports 1D LED strips (not 2D matrices).', false)
          const count = device.info.leds.count
          if (!Number.isInteger(count) || count < 1 || data.length !== 2 + 3 * count)
            return stop(
              session,
              'WLED isn’t sending one color per LED. Check your strip length and Peek settings.',
              false,
            )
          session.ledCount = count
          lastCheckFailed = false
          // No raw device data (MAC, Wi-Fi, etc.) is forwarded. The controller
          // has already applied segment ordering and mixed any white channel.
          const line =
            JSON.stringify({
              ...describe(device, session.clock),
              rgb: data.subarray(2).toString('base64'),
            }) + '\n'
          watch(session)
          // Off and static strips still produce continuous frames. Keep a
          // heartbeat for those, and forward every actual change immediately.
          const now = performance.now()
          if (line === session.last && now - session.sent < 1500) return
          session.last = line
          session.sent = now
          for (const client of session.clients) {
            if (!client.destroyed && !client.writableNeedDrain) client.write(line)
          }
        } catch {
          stop(session, 'Unexpected WLED output. Check the controller.', false)
        }
      })
    } catch {
      stop(session, 'Can’t reach WLED.')
    }
  }

  function subscribe(res) {
    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders()
    const session = (current ??= { clients: new Set(), device: {}, revision: 0, clock: {} })
    session.last = null
    session.clients.add(res)
    res.once('close', () => {
      session.clients.delete(res)
      if (!session.clients.size) stop(session)
    })
    if (session.clients.size === 1) void connect(session)
  }
  return {
    status,
    subscribe,
    beginRequest,
    close() {
      if (current) stop(current, 'Controller changed. Reconnect to view the new output.', false)
    },
  }
}
