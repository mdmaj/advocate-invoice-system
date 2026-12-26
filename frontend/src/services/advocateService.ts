import type { Advocate, AdvocatePayload } from '@advocatedesk/shared'
import { getApi } from './api'

export const advocateService = {
  list: (): Promise<Advocate[]> => getApi().advocates.list(),
  get: (id: number): Promise<Advocate> => getApi().advocates.get(id),
  create: (payload: AdvocatePayload): Promise<Advocate> => getApi().advocates.create(payload),
  update: (id: number, payload: AdvocatePayload): Promise<Advocate> => getApi().advocates.update(id, payload),
  toggleStatus: (id: number): Promise<Advocate> => getApi().advocates.toggleStatus(id),
}
