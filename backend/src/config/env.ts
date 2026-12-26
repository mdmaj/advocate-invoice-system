import 'dotenv/config'

function parsePort(value: string | undefined): number {
  const port = Number(value ?? '4000')
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid PORT value: ${value ?? ''}`)
  }
  return port
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  host: process.env.HOST ?? '127.0.0.1',
  port: parsePort(process.env.PORT),
} as const
