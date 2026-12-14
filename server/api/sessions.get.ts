import { getSessions } from '../utils/persistence'

export default defineEventHandler(async () => {
  return {
    data: await getSessions()
  }
})
