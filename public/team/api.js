import { api } from '/shared/core.js'

let expired = () => {}
export const onExpired = (fn) => (expired = fn)

// Every team call goes through here so an ended session lands on the
// login screen instead of an error.
export async function teamApi(url, body) {
  try {
    return await api(url, body)
  } catch (error) {
    if (error.status === 401) expired()
    throw error
  }
}
