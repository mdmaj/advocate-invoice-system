import * as advocateRepository from '../db/repositories/advocateRepository.js'
import type { Advocate } from '@advocatedesk/shared'

export function listAdvocates(): Advocate[] {
  return advocateRepository.listAdvocates()
}

export function getAdvocate(id: number): Advocate {
  const advocate = advocateRepository.getAdvocate(id)
  if (!advocate) throw new Error('Advocate not found.')
  return advocate
}

export function createAdvocate(payload: unknown): Advocate {
  return advocateRepository.createAdvocate(payload)
}

export function updateAdvocate(id: number, payload: unknown): Advocate {
  return advocateRepository.updateAdvocate(id, payload)
}

export function toggleAdvocateStatus(id: number): Advocate {
  return advocateRepository.toggleAdvocateStatus(id)
}

export function advocateExists(id: number): boolean {
  return advocateRepository.advocateExists(id)
}

export function updateAdvocateCompanies(advocateId: number, companyIds: number[]): void {
  advocateRepository.updateAdvocateCompanies(advocateId, companyIds)
}
