import { env } from '../config/env.js'

export interface HealthStatus {
  status: 'ok'
  service: 'advocatedesk-backend'
  environment: string
  timestamp: string
  uptimeSeconds: number
}

export function getHealthStatus(): HealthStatus {
  return {
    status: 'ok',
    service: 'advocatedesk-backend',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  }
}
