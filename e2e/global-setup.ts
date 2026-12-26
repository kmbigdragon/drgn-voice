import { startServer, stopServer } from './server.ts'

export default async function setup() {
  await startServer()
  return stopServer
}
