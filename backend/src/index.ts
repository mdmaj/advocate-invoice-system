import { createApp } from './app.js'
import { env } from './config/env.js'

const app = createApp()

const server = app.listen(env.port, env.host, () => {
  console.log(
    `[advocatedesk-backend] ${env.nodeEnv} server listening on http://${env.host}:${env.port}`,
  )
})

function shutdown(signal: string): void {
  console.log(`[advocatedesk-backend] received ${signal}, shutting down`)
  server.close((error) => {
    if (error) {
      console.error('[advocatedesk-backend] error during shutdown', error)
      process.exitCode = 1
    }
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
