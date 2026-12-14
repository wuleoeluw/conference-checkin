import { listSessions } from '../utils/domain'

export default defineEventHandler(() => {
  return {
    data: listSessions()
  }
})
