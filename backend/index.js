import { WebSocket, WebSocketServer } from 'ws'

const port = Number(process.env.PORT ?? 8080)
const wss = new WebSocketServer({ port })
const clients = new Set()

wss.on('listening', () => {
  console.log(`Signaling server running on ws://localhost:${port}`)
})

wss.on('error', (error) => {
  console.error('Failed to start signaling server:', error)
})

wss.on('connection', (ws) => {
  clients.add(ws)
  console.log(`Client connected. Total clients: ${clients.size}`)

  ws.on('message', (messageBuffer) => {
    const message = messageBuffer.toString()

    clients.forEach((client) => {
      if (client !== ws && client.readyState === WebSocket.OPEN) {
        client.send(message)
      }
    })
  })

  ws.on('close', () => {
    clients.delete(ws)
    console.log(`Client disconnected. Total clients: ${clients.size}`)
  })

  ws.on('error', (error) => {
    console.error('WebSocket error:', error)
    clients.delete(ws)
  })
})
