/** No server-initiated stream: Streamable HTTP clients get 405 and use POST only. */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Allow', 'POST')
  throw createError({ statusCode: 405, statusMessage: 'Method Not Allowed' })
})
