import { resolve } from 'node:path'
import { serveData } from './serve-local.mjs'

export function localFiles() {
  function configure(server) {
    const data = resolve(server.config.root, 'data')
    server.middlewares.use((request, response, next) => {
      if (request.url !== '/api/cunxu-data') return next()
      void serveData(request, response, data)
    })
  }
  return { name: 'cunxu-local-files', configureServer: configure, configurePreviewServer: configure }
}
